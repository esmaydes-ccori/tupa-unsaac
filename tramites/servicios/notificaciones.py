"""Avisos por correo: se encolan en la misma transacción del cambio y se
envían después, con reintentos."""
import logging
import threading
import time
from datetime import timedelta

from django.conf import settings
from django.db import close_old_connections, transaction
from django.db.models import Q
from django.utils import timezone

from ..dominio.estados import ESTADOS
from ..models import Notificacion, SolicitudTramite
from ..utils import correo as enviadores
from ..utils.errores import ErrorApp
from ..utils.fechas import texto as fecha_texto

log = logging.getLogger('tramites')

MAX_INTENTOS = 5
MAX_REGISTROS_POR_HORA = 5

TEXTOS = {
    ESTADOS.SOLICITADO: 'Recibimos tu solicitud. Conserva el código: lo necesitarás, junto con tu DNI, para hacer seguimiento.',
    ESTADOS.EN_PROCESO: 'Tu expediente está en revisión.',
    ESTADOS.OBSERVADO: 'Tu expediente tiene una observación. Corrígela desde la opción "Trazabilidad / Rastro" para que continúe el trámite.',
    ESTADOS.PAGADO: 'Tu pago fue validado.',
    ESTADOS.PAGADO_SIN_ADJUNTO: 'Tu pago fue validado.',
    ESTADOS.CERRADO: 'Tu trámite ha concluido.',
    ESTADOS.ANULADO: 'Tu expediente fue anulado.',
}


def correo_configurado():
    return bool(settings.CORREO['brevo_api_key'] or settings.CORREO['host'])


def redactar(codigo, tramite, estado, detalle=''):
    """No incluye nombre ni DNI: el correo lo escribe quien registra y podría no ser del titular."""
    datos = [f'Expediente: {codigo}', f'Trámite: {tramite}', f'Estado: {estado}'] + ([f'Detalle: {detalle}'] if detalle else [])
    url = settings.CORREO['url_publica']
    partes = ['Hola:', TEXTOS[estado], '\n'.join(datos), url and f'Consulta tu expediente en: {url}',
              'Este es un mensaje automático; no lo respondas.']
    return f'[TUPA UNSAAC] Expediente {codigo}: {estado}', '\n\n'.join(p for p in partes if p)


def encolar(id_interno, estado, detalle=''):
    """Deja el aviso en la cola, dentro de la transacción del cambio."""
    s = SolicitudTramite.objects.select_related('solicitante').get(id=id_interno)
    destino = s.correo_contacto or s.solicitante.correo
    if not destino:
        return
    tramite = '; '.join(d.descripcion or '' for d in s.detalles.order_by('id'))
    ahora = timezone.now()
    motivo = None if correo_configurado() else 'El servidor de correo no estaba configurado.'
    # Evita que alguien inunde un correo ajeno registrando solicitudes en serie.
    if estado == ESTADOS.SOLICITADO and Notificacion.objects.filter(
            destinatario=destino, estado_tramite=ESTADOS.SOLICITADO, fecha__gt=ahora - timedelta(hours=1)).count() >= MAX_REGISTROS_POR_HORA:
        motivo = 'Demasiados registros en una hora para este correo.'
    asunto, mensaje = redactar(s.codigo, tramite, estado, detalle)
    Notificacion.objects.create(solicitud=s, destinatario=destino, estado_tramite=estado, asunto=asunto[:200], mensaje=mensaje,
                                estado='OMITIDA' if motivo else 'PENDIENTE', error=motivo, fecha=ahora, proximo_intento=ahora)
    if not motivo:
        transaction.on_commit(disparar)


def tomar_pendientes(id_aviso=None, limite=20):
    """Aparta avisos para enviarlos. SKIP LOCKED evita que dos procesos tomen
    el mismo. Los que quedaron a medias (ENVIANDO) se recuperan a los 10 minutos."""
    ahora = timezone.now()
    with transaction.atomic():
        consulta = Notificacion.objects.select_for_update(skip_locked=True).filter(
            Q(estado='PENDIENTE', proximo_intento__lte=ahora) | Q(estado='ENVIANDO', proximo_intento__lte=ahora - timedelta(minutes=10)))
        if id_aviso:
            consulta = consulta.filter(id=id_aviso)
        avisos = list(consulta.order_by('id')[:limite])
        for aviso in avisos:
            aviso.estado, aviso.proximo_intento, aviso.intentos = 'ENVIANDO', ahora, aviso.intentos + 1
            aviso.save(update_fields=['estado', 'proximo_intento', 'intentos'])
    return avisos


def procesar_pendientes(id_aviso=None):
    """Envía los avisos pendientes. Si uno falla, se reintenta a los 2, 4, 8 y
    16 minutos; tras 5 intentos queda como FALLIDA para que el administrador decida."""
    if not correo_configurado():
        return 0
    avisos = tomar_pendientes(id_aviso)
    if not avisos:
        return 0
    enviador = None
    try:
        enviador = enviadores.crear(settings.CORREO)
        for aviso in avisos:
            try:
                enviador.enviar(aviso.destinatario, aviso.asunto, aviso.mensaje)
                Notificacion.objects.filter(id=aviso.id).update(estado='ENVIADA', fecha_envio=timezone.now(), error=None)
            except Exception as exc:  # noqa: BLE001 - cualquier fallo del proveedor se registra
                _marcar_error(aviso, exc)
    except Exception as exc:  # noqa: BLE001 - no se pudo conectar con el servidor de correo
        for aviso in avisos:
            _marcar_error(aviso, exc)
    finally:
        if enviador:
            enviador.cerrar()
    return len(avisos)


def _marcar_error(aviso, exc):
    espera = 2 ** aviso.intentos if aviso.intentos < MAX_INTENTOS else 0
    Notificacion.objects.filter(id=aviso.id).update(
        estado='PENDIENTE' if espera else 'FALLIDA', error=str(exc)[:300],
        proximo_intento=timezone.now() + timedelta(minutes=espera))


def _en_segundo_plano(funcion):
    def correr():
        try:
            funcion()
        except Exception:  # noqa: BLE001
            log.exception('Error enviando notificaciones')
        finally:
            close_old_connections()
    threading.Thread(target=correr, daemon=True).start()


def hilos_disponibles():
    """uWSGI (el servidor de Alwaysdata) no ejecuta hilos propios salvo con enable-threads."""
    try:
        import uwsgi  # noqa: PLC0415 - solo existe dentro de uWSGI
    except ImportError:
        return True
    return bool(uwsgi.opt.get('enable-threads') or uwsgi.opt.get('threads'))


def disparar():
    """Tras guardar un cambio, envía su aviso sin hacer esperar a quien lo pidió.
    Si el servidor no admite hilos, lo envía en la misma petición."""
    if not correo_configurado() or settings.PRUEBAS:
        return
    if hilos_disponibles():
        _en_segundo_plano(procesar_pendientes)
    else:
        try:
            procesar_pendientes()
        except Exception:  # noqa: BLE001 - el cambio ya se guardó; el aviso queda para reintentar
            log.exception('Error enviando notificaciones')


_iniciado = threading.Event()


def iniciar_envios(intervalo=60):
    """Revisa la cola periódicamente para los reintentos. Se llama una vez por proceso."""
    if not correo_configurado() or settings.PRUEBAS or _iniciado.is_set() or not hilos_disponibles():
        return
    _iniciado.set()

    def ciclo():
        while True:
            time.sleep(intervalo)
            try:
                procesar_pendientes()
            except Exception:  # noqa: BLE001
                log.exception('Error enviando notificaciones')
            finally:
                close_old_connections()
    threading.Thread(target=ciclo, daemon=True).start()


def reenviar(id_aviso):
    if not correo_configurado():
        raise ErrorApp(409, 'El servidor de correo no está configurado.')
    try:
        numero = int(id_aviso)
    except (TypeError, ValueError):
        numero = 0
    cambiados = Notificacion.objects.filter(id=numero, estado__in=('FALLIDA', 'OMITIDA', 'PENDIENTE')).update(
        estado='PENDIENTE', intentos=0, proximo_intento=timezone.now())
    if not cambiados:
        raise ErrorApp(404, 'La notificación no existe o ya fue enviada.')
    procesar_pendientes(numero)
    aviso = Notificacion.objects.get(id=numero)
    return {'id': aviso.id, 'estado': aviso.estado, 'error': aviso.error}


def listar(pagina, por_pagina):
    total = Notificacion.objects.count()
    inicio = (pagina - 1) * por_pagina
    filas = Notificacion.objects.select_related('solicitud').order_by('-id')[inicio:inicio + por_pagina]
    return [{'id': n.id, 'expediente': n.solicitud.codigo if n.solicitud else '—', 'correo': n.destinatario, 'estadoTramite': n.estado_tramite,
             'estado': n.estado, 'intentos': n.intentos, 'error': n.error, 'fecha': fecha_texto(n.fecha)} for n in filas], total
