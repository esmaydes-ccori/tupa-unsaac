"""Cuentas del solicitante (entregable 1: RF-01 a RF-05, HU-01, HU-02 y HU-20).

El estudiante se registra con su correo institucional, inicia sesión, ve sus
trámites y recupera su contraseña por correo. La sesión vence tras
SESION_INACTIVIDAD_MIN minutos sin uso, igual que la del personal."""
import hashlib
import re
import secrets
from datetime import timedelta

import bcrypt
import jwt
from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from ..api import huella_clave, vencimiento
from ..models import CuentaSolicitante, Notificacion, SolicitudTramite
from ..utils.errores import ErrorApp
from ..utils.validacion import es_correo, texto
from . import notificaciones

MAX_RECUPERACIONES_POR_HORA = 3
ESTADO_AVISO_RECUPERACION = 'RECUPERAR CONTRASEÑA'
MENSAJE_CREDENCIALES = 'Correo o contraseña incorrectos.'


# ------------------------------------------------------------- validaciones

def normalizar_correo(valor):
    correo = texto(valor).lower()
    dominio = settings.DOMINIO_CORREO_SOLICITANTE
    if not correo or len(correo) > 100 or not es_correo(correo):
        raise ErrorApp(400, 'Escribe un correo electrónico válido.')
    if dominio and not correo.endswith('@' + dominio):
        raise ErrorApp(400, f'Usa tu correo institucional (@{dominio}).')
    return correo


def validar_clave(valor):
    clave = valor if isinstance(valor, str) else ''
    if len(clave) < 8:
        raise ErrorApp(400, 'La contraseña debe tener al menos 8 caracteres.')
    if len(clave.encode()) > 72:
        raise ErrorApp(400, 'La contraseña es demasiado larga (máximo 72 caracteres).')
    if clave.isdigit() or clave.isalpha():
        raise ErrorApp(400, 'La contraseña debe combinar letras y números.')
    return clave


def cifrar(clave):
    return bcrypt.hashpw(clave.encode(), bcrypt.gensalt(10)).decode()


def clave_correcta(clave, guardada):
    try:
        return bcrypt.checkpw(clave.encode(), guardada.encode())
    except ValueError:
        return False


def _datos_personales(datos, parcial=False):
    """Reutiliza las mismas reglas del formulario de solicitud."""
    from .solicitudes import validar_dni, validar_nombre  # noqa: PLC0415 - evita importación circular
    limpio = {}
    if not parcial or 'dni' in datos:
        limpio['dni'] = validar_dni(datos.get('dni'))
    if not parcial or 'nombres' in datos:
        limpio['nombres'] = validar_nombre(datos.get('nombres'), 'Nombres')
    if not parcial or 'apellidoPaterno' in datos:
        limpio['apellido_paterno'] = validar_nombre(datos.get('apellidoPaterno'), 'Apellido paterno')
    if not parcial or 'apellidoMaterno' in datos:
        limpio['apellido_materno'] = validar_nombre(datos.get('apellidoMaterno'), 'Apellido materno', False) or None
    if not parcial or 'codigoAlumno' in datos:
        codigo = texto(datos.get('codigoAlumno'))
        if codigo and not re.fullmatch(r'[A-Za-z0-9-]{1,15}', codigo):
            raise ErrorApp(400, 'El código de estudiante no es válido.')
        limpio['codigo_alumno'] = codigo or None
    if not parcial or 'telefono' in datos:
        telefono = texto(datos.get('telefono'))
        if telefono and not re.fullmatch(r'\+?[\d ]{6,15}', telefono):
            raise ErrorApp(400, 'El teléfono no es válido.')
        limpio['telefono'] = telefono or None
    return limpio


def perfil(cuenta):
    return {'correo': cuenta.correo, 'dni': cuenta.dni, 'nombres': cuenta.nombres,
            'apellidoPaterno': cuenta.apellido_paterno, 'apellidoMaterno': cuenta.apellido_materno or '',
            'codigoAlumno': cuenta.codigo_alumno or '', 'telefono': cuenta.telefono or ''}


# ------------------------------------------------------------- sesión

def emitir_token(cuenta, inicio=None):
    inicio, vence = vencimiento(inicio)
    datos = {'tipo': 'solicitante', 'cid': cuenta.id, 'huella': huella_clave(cuenta.contrasenia), 'ini': inicio, 'exp': vence}
    return jwt.encode(datos, settings.SECRET_KEY, algorithm='HS256')


def _token_renovado(id_cuenta, inicio):
    cuenta = CuentaSolicitante.objects.filter(id=id_cuenta, activo=True).first()
    return emitir_token(cuenta, inicio) if cuenta else None


def cuenta_de(request, obligatoria=True):
    """Cuenta del token del solicitante. Un token del personal no sirve aquí."""
    esquema, _, token = request.headers.get('Authorization', '').partition(' ')
    if esquema != 'Bearer' or not token:
        if obligatoria:
            raise ErrorApp(401, 'Inicia sesión con tu cuenta para continuar.')
        return None
    try:
        datos = jwt.decode(token, settings.SECRET_KEY, algorithms=['HS256'], options={'require': ['exp', 'ini']})
    except jwt.PyJWTError as exc:
        raise ErrorApp(401, 'Tu sesión expiró. Vuelve a iniciar sesión.') from exc
    if datos.get('tipo') != 'solicitante':
        raise ErrorApp(401, 'Inicia sesión con tu cuenta de solicitante.')
    cuenta = CuentaSolicitante.objects.filter(id=datos.get('cid'), activo=True).first()
    if not cuenta or huella_clave(cuenta.contrasenia) != datos.get('huella'):
        raise ErrorApp(401, 'Tu sesión ya no es válida. Vuelve a iniciar sesión.')
    request.renovar_token = lambda: _token_renovado(cuenta.id, datos['ini'])
    return cuenta


# ------------------------------------------------------------- operaciones

def registrar(datos):
    correo = normalizar_correo(datos.get('correo'))
    clave = validar_clave(datos.get('password'))
    personales = _datos_personales(datos)
    try:
        with transaction.atomic():
            cuenta = CuentaSolicitante.objects.create(correo=correo, contrasenia=cifrar(clave),
                                                      fecha_registro=timezone.now(), ultimo_acceso=timezone.now(), **personales)
    except IntegrityError as exc:
        raise ErrorApp(409, 'Ya existe una cuenta con ese correo. Inicia sesión o recupera tu contraseña.') from exc
    return {'token': emitir_token(cuenta), 'cuenta': perfil(cuenta)}


def iniciar_sesion(datos):
    correo, clave = texto(datos.get('correo')).lower(), datos.get('password')
    if not correo or not isinstance(clave, str) or not clave:
        raise ErrorApp(400, 'Correo y contraseña son obligatorios.')
    cuenta = CuentaSolicitante.objects.filter(correo=correo).first()
    if not cuenta or not clave_correcta(clave, cuenta.contrasenia):
        raise ErrorApp(401, MENSAJE_CREDENCIALES)
    if not cuenta.activo:
        raise ErrorApp(401, 'La cuenta está desactivada. Comunícate con la Unidad de Trámite Documentario.')
    cuenta.ultimo_acceso = timezone.now()
    cuenta.save(update_fields=['ultimo_acceso'])
    return {'token': emitir_token(cuenta), 'cuenta': perfil(cuenta)}


def actualizar_perfil(cuenta, datos):
    """El correo no se cambia: identifica la cuenta."""
    for campo, valor in _datos_personales(datos, parcial=True).items():
        setattr(cuenta, campo, valor)
    cuenta.save()
    return perfil(cuenta)


def cambiar_clave(cuenta, datos):
    if not clave_correcta(datos.get('actual') if isinstance(datos.get('actual'), str) else '', cuenta.contrasenia):
        raise ErrorApp(400, 'La contraseña actual no es correcta.')
    cuenta.contrasenia = cifrar(validar_clave(datos.get('nueva')))
    cuenta.token_recuperacion = cuenta.token_vence = None
    cuenta.save(update_fields=['contrasenia', 'token_recuperacion', 'token_vence'])
    # Las demás sesiones abiertas dejan de valer; esta recibe un token nuevo.
    return {'token': emitir_token(cuenta)}


def _hash_token(token):
    return hashlib.sha256(token.encode()).hexdigest()


def solicitar_recuperacion(datos, base_url=''):
    """Siempre responde lo mismo, exista o no la cuenta, para no revelar qué correos están registrados."""
    correo = texto(datos.get('correo')).lower()
    cuenta = CuentaSolicitante.objects.filter(correo=correo, activo=True).first() if correo else None
    if cuenta:
        ahora = timezone.now()
        recientes = Notificacion.objects.filter(destinatario=correo, estado_tramite=ESTADO_AVISO_RECUPERACION,
                                                fecha__gt=ahora - timedelta(hours=1)).count()
        if recientes < MAX_RECUPERACIONES_POR_HORA:
            token = secrets.token_urlsafe(32)
            cuenta.token_recuperacion = _hash_token(token)
            cuenta.token_vence = ahora + timedelta(minutes=settings.RECUPERACION_MINUTOS)
            with transaction.atomic():
                cuenta.save(update_fields=['token_recuperacion', 'token_vence'])
                _encolar_recuperacion(cuenta, token, base_url)
    return {'mensaje': 'Si el correo tiene una cuenta, te enviamos un enlace para crear una nueva contraseña. '
                       'Revisa tu bandeja de entrada y la carpeta de spam.'}


def _encolar_recuperacion(cuenta, token, base_url):
    url = (settings.CORREO['url_publica'] or base_url).rstrip('/')
    enlace = f'{url}/#restablecer={token}'
    minutos = settings.RECUPERACION_MINUTOS
    mensaje = '\n\n'.join([
        f'Hola, {cuenta.nombres}:',
        'Pediste crear una nueva contraseña para tu cuenta del TUPA UNSAAC.',
        f'Abre este enlace (vale {minutos} minutos y se usa una sola vez):\n{enlace}',
        'Si no lo pediste, ignora este mensaje: tu contraseña sigue igual.',
        'Este es un mensaje automático; no lo respondas.'])
    ahora = timezone.now()
    configurado = notificaciones.correo_configurado()
    Notificacion.objects.create(solicitud=None, destinatario=cuenta.correo, estado_tramite=ESTADO_AVISO_RECUPERACION,
                                asunto='[TUPA UNSAAC] Crea una nueva contraseña', mensaje=mensaje,
                                estado='PENDIENTE' if configurado else 'OMITIDA',
                                error=None if configurado else 'El servidor de correo no estaba configurado.',
                                fecha=ahora, proximo_intento=ahora)
    if configurado:
        transaction.on_commit(notificaciones.disparar)
    elif not settings.PRODUCCION and not settings.PRUEBAS:
        # En la computadora de desarrollo no hay correo: el enlace se ve en la consola.
        notificaciones.log.warning('Enlace de recuperación para %s: %s', cuenta.correo, enlace)


def restablecer(datos):
    token = texto(datos.get('token'))
    clave = validar_clave(datos.get('password'))
    cuenta = (CuentaSolicitante.objects.filter(token_recuperacion=_hash_token(token), activo=True).first()
              if token else None)
    if not cuenta or not cuenta.token_vence or cuenta.token_vence < timezone.now():
        raise ErrorApp(400, 'El enlace no es válido o ya venció. Pide uno nuevo.')
    cuenta.contrasenia = cifrar(clave)
    cuenta.token_recuperacion = cuenta.token_vence = None
    cuenta.save(update_fields=['contrasenia', 'token_recuperacion', 'token_vence'])
    return {'mensaje': 'Tu contraseña se actualizó. Ya puedes iniciar sesión.'}


def mis_tramites(cuenta):
    from .solicitudes import historial_publico, obtener, vista_publica  # noqa: PLC0415
    ids = SolicitudTramite.objects.filter(cuenta=cuenta).order_by('-id').values_list('id', flat=True)[:100]
    tramites = []
    for id_interno in ids:
        solicitud = obtener(id=id_interno)
        tramites.append({**vista_publica(solicitud), 'history': historial_publico(id_interno)})
    return {'tramites': tramites}
