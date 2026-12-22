"""Vistas de la API. Mantienen las mismas rutas y respuestas JSON que usa la página."""
import bcrypt
from django.conf import settings
from django.db import connection
from django.http import FileResponse, HttpResponse
from django.utils import timezone

from .api import api, cuenta_vigente, cuerpo_json, emitir_token, error, exigir, limite, respuesta, usuario_de
from .dominio.permisos import permisos_de
from .models import Login
from .servicios import auditoria, catalogo, cuentas, mantenimiento, notificaciones, reportes, solicitudes
from .utils.archivos import carpeta
from .utils.errores import ErrorApp


def pagina(request):
    """Aplicación de una página: cualquier ruta que no sea de la API devuelve index.html."""
    return FileResponse(open(settings.PUBLIC_DIR / 'index.html', 'rb'), content_type='text/html; charset=utf-8')


def no_encontrado(request, ruta=''):
    return error(404, 'Recurso no encontrado.')

# ------------------------------------------------------------- generales


@api(['GET'])
def salud(request):
    """Lo usa el servidor de despliegue para saber si la aplicación responde."""
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
    except Exception:  # noqa: BLE001
        return respuesta({'estado': 'sin conexión a la base de datos'}, 503)
    return respuesta({'estado': 'ok'})


@api(['GET'])
def demostracion(request):
    """La página lo consulta para advertir que los datos son ficticios."""
    return respuesta({'demostracion': auditoria.es_demostracion(), 'maxArchivoMb': settings.MAX_UPLOAD_MB})

# ------------------------------------------------------------- sesión


@limite('login', 10, 'Demasiados intentos fallidos. Espera 15 minutos.', solo_fallidos=True)
@api(['POST'])
def login(request):
    datos = cuerpo_json(request)
    usuario, clave = datos.get('clogin'), datos.get('password')
    if not isinstance(usuario, str) or not isinstance(clave, str) or not usuario or not clave:
        raise ErrorApp(400, 'Usuario y contraseña son obligatorios.')
    cuenta = Login.objects.select_related('perfil', 'usuario').filter(login=usuario).first()
    if not cuenta:
        raise ErrorApp(401, 'Usuario o contraseña incorrectos.')
    if cuenta.fecha_inicio and timezone.now() < cuenta.fecha_inicio:
        raise ErrorApp(401, 'La cuenta aún no está habilitada.')
    if not cuenta_vigente(cuenta):
        raise ErrorApp(401, 'La cuenta ha expirado.')
    try:
        valida = bcrypt.checkpw(clave.encode(), (cuenta.contrasenia or '').encode())
    except ValueError:
        valida = False
    if not valida:
        raise ErrorApp(401, 'Usuario o contraseña incorrectos.')
    u = cuenta.usuario
    return respuesta({'token': emitir_token(cuenta), 'user': {
        'clogin': cuenta.login,
        'nombres': ' '.join(x for x in (u.nombres, u.paterno, u.materno) if x),
        'correo': u.correo,
        'perfil': cuenta.perfil.descripcion,
        'permisos': permisos_de(cuenta.perfil.descripcion),
    }})


@api(['GET'])
def yo(request):
    return respuesta({'user': usuario_de(request)})

# ------------------------------------------------------------- catálogo


@api(['GET'])
def catalogo_lista(request):
    return respuesta({'catalog': catalogo.listar()})


@api(['GET'])
def catalogo_detalle(request, codigo):
    return respuesta(catalogo.obtener_o_404(codigo))


@api(['GET'])
def catalogo_ficha(request, codigo):
    from .reportes import ficha
    tramite = catalogo.obtener_o_404(codigo)
    res = HttpResponse(ficha.generar(tramite), content_type='application/pdf')
    res['Content-Disposition'] = f'inline; filename="ficha-{tramite["codigo"]}.pdf"'
    return res


@api(['GET'])
def unidades(request):
    return respuesta({'unidades': catalogo.listar_unidades()})

# ------------------------------------------------------------- expedientes


@limite('registro', lambda: settings.LIMITE_REGISTROS, 'Se registraron demasiados trámites desde esta red. Espera 15 minutos.',
        omitir_en_pruebas=True)
@api(['POST'])
def registrar_solicitud(request):
    return respuesta(solicitudes.crear(request.POST, request), 201)


@api(['GET'])
def bandeja(request):
    usuario = exigir(request, 'VER_BANDEJA')
    return respuesta(solicitudes.listar_bandeja(request.GET, usuario))


def solicitudes_raiz(request):
    """POST registra (público); GET lista la bandeja (panel)."""
    return registrar_solicitud(request) if request.method == 'POST' else bandeja(request)


@limite('consulta', 30, 'Demasiadas consultas sin resultado. Espera 15 minutos.', solo_fallidos=True)
@api(['GET'])
def rastreo(request):
    return respuesta(solicitudes.rastrear(request.GET.get('codigo'), request.GET.get('dni')))


@limite('consulta', 30, 'Demasiadas consultas sin resultado. Espera 15 minutos.', solo_fallidos=True)
@api(['POST'])
def pago(request, codigo):
    return respuesta(solicitudes.registrar_pago(codigo, request.POST, request), 201)


@limite('consulta', 30, 'Demasiadas consultas sin resultado. Espera 15 minutos.', solo_fallidos=True)
@api(['POST'])
def subsanacion(request, codigo):
    return respuesta(solicitudes.subsanar(codigo, request.POST, request), 201)


@api(['GET'])
def historial(request, codigo):
    exigir(request, 'VER_BANDEJA')
    return respuesta({'historial': solicitudes.historial_interno(codigo)})


@api(['PATCH'])
def cambiar_estado(request, codigo):
    usuario = exigir(request, 'CAMBIAR_ESTADO')
    return respuesta(solicitudes.cambiar_estado(codigo, cuerpo_json(request), usuario))


@api(['GET'])
def descargar_archivo(request, codigo, archivo):
    """Los adjuntos no son públicos: se descargan con sesión."""
    exigir(request, 'VER_ARCHIVOS')
    registro = solicitudes.obtener_archivo(codigo, archivo)
    if registro.contenido is not None:
        res = HttpResponse(bytes(registro.contenido), content_type=registro.mime)
    else:
        # Adjuntos antiguos que se guardaron en disco.
        ruta = carpeta() / registro.archivo
        if not ruta.is_file():
            raise ErrorApp(404, 'El archivo ya no está disponible en el servidor.')
        res = FileResponse(open(ruta, 'rb'), content_type=registro.mime)
    res['Cache-Control'] = 'private, no-store'
    return res

# ------------------------------------------------------------- panel


@api(['GET'])
def estadisticas(request):
    exigir(request, 'VER_ESTADISTICAS')
    return respuesta(solicitudes.estadisticas())


@api(['GET'])
def reporte(request):
    exigir(request, 'EXPORTAR_REPORTES')
    return respuesta(reportes.generar(request.GET))


@api(['GET'])
def exportar(request, formato):
    usuario = exigir(request, 'EXPORTAR_REPORTES')
    contenido, mime, nombre = reportes.exportar(formato, request.GET, usuario)
    res = HttpResponse(contenido, content_type=mime)
    res['Content-Disposition'] = f'attachment; filename="{nombre}"'
    res['Cache-Control'] = 'private, no-store'
    return res

# ------------------------------------------------------------- mantenimiento (solo administrador)


def _pagina(request):
    try:
        return max(1, int(float(request.GET.get('pagina') or 1)))
    except ValueError:
        return 1


def _paginado(listar, request, **extra):
    pagina, por_pagina = _pagina(request), 20
    filas, total = listar(pagina, por_pagina)
    return respuesta({'registros': filas, 'total': total, 'pagina': pagina, 'paginas': max(1, -(-total // por_pagina)), **extra})


@api(['GET', 'POST'])
def m_tramites(request):
    usuario = exigir(request, 'MANTENIMIENTO')
    if request.method == 'POST':
        return respuesta(mantenimiento.crear_tramite(cuerpo_json(request), usuario), 201)
    return respuesta({'tramites': mantenimiento.listar_tramites()})


@api(['PUT', 'DELETE'])
def m_tramite(request, codigo):
    usuario = exigir(request, 'MANTENIMIENTO')
    if request.method == 'DELETE':
        return mantenimiento.eliminar_tramite(codigo, usuario)
    return respuesta(mantenimiento.actualizar_tramite(codigo, cuerpo_json(request), usuario))


@api(['POST'])
def m_tramite_monto(request, codigo):
    usuario = exigir(request, 'MANTENIMIENTO')
    return respuesta(mantenimiento.cambiar_monto(codigo, cuerpo_json(request), usuario), 201)


@api(['GET', 'POST'])
def m_oficinas(request):
    usuario = exigir(request, 'MANTENIMIENTO')
    if request.method == 'POST':
        return respuesta(mantenimiento.crear_oficina(cuerpo_json(request), usuario), 201)
    return respuesta({'oficinas': mantenimiento.listar_oficinas()})


@api(['PUT', 'DELETE'])
def m_oficina(request, id_oficina):
    usuario = exigir(request, 'MANTENIMIENTO')
    if request.method == 'DELETE':
        return mantenimiento.eliminar_oficina(id_oficina, usuario)
    return respuesta(mantenimiento.actualizar_oficina(id_oficina, cuerpo_json(request), usuario))


@api(['GET', 'POST'])
def m_usuarios(request):
    usuario = exigir(request, 'MANTENIMIENTO')
    if request.method == 'POST':
        return respuesta(mantenimiento.crear_usuario(cuerpo_json(request), usuario), 201)
    return respuesta({'usuarios': mantenimiento.listar_usuarios(), 'perfiles': mantenimiento.listar_perfiles()})


@api(['PUT'])
def m_usuario(request, usuario):
    autor = exigir(request, 'MANTENIMIENTO')
    return respuesta(mantenimiento.actualizar_usuario(usuario, cuerpo_json(request), autor))


@api(['POST'])
def m_usuario_desactivar(request, usuario):
    autor = exigir(request, 'MANTENIMIENTO')
    return respuesta(mantenimiento.desactivar_usuario(usuario, autor))


@api(['PUT'])
def m_usuario_clave(request, usuario):
    autor = exigir(request, 'MANTENIMIENTO')
    return mantenimiento.cambiar_clave(usuario, cuerpo_json(request), autor)


@api(['GET'])
def m_auditoria(request):
    exigir(request, 'MANTENIMIENTO')
    return _paginado(mantenimiento.listar_auditoria, request)


@api(['GET'])
def m_notificaciones(request):
    exigir(request, 'MANTENIMIENTO')
    return _paginado(notificaciones.listar, request, configurado=notificaciones.correo_configurado())


@api(['POST'])
def m_notificacion_reenviar(request, id_aviso):
    exigir(request, 'MANTENIMIENTO')
    return respuesta(notificaciones.reenviar(id_aviso))


# ------------------------------------------------------------- cuenta del solicitante


@api(['GET'])
def configuracion_cuentas(request):
    return respuesta({'requiereCuenta': settings.SOLICITUD_REQUIERE_CUENTA, 'dominio': settings.DOMINIO_CORREO_SOLICITANTE})


@limite('cuenta-registro', 10, 'Se crearon demasiadas cuentas desde esta red. Espera 15 minutos.')
@api(['POST'])
def cuenta_registro(request):
    return respuesta(cuentas.registrar(cuerpo_json(request)), 201)


@limite('cuenta-login', 10, 'Demasiados intentos fallidos. Espera 15 minutos.', solo_fallidos=True)
@api(['POST'])
def cuenta_login(request):
    return respuesta(cuentas.iniciar_sesion(cuerpo_json(request)))


@api(['GET', 'PUT'])
def cuenta_yo(request):
    cuenta = cuentas.cuenta_de(request)
    if request.method == 'PUT':
        return respuesta(cuentas.actualizar_perfil(cuenta, cuerpo_json(request)))
    return respuesta(cuentas.perfil(cuenta))


@limite('cuenta-clave', 10, 'Demasiados intentos. Espera 15 minutos.', solo_fallidos=True)
@api(['POST'])
def cuenta_clave(request):
    cuenta = cuentas.cuenta_de(request)
    resultado = cuentas.cambiar_clave(cuenta, cuerpo_json(request))
    request.renovar_token = None  # ya viene un token nuevo en el cuerpo
    return respuesta(resultado)


@limite('cuenta-recuperar', 5, 'Pediste demasiados enlaces. Espera 15 minutos.')
@api(['POST'])
def cuenta_recuperar(request):
    return respuesta(cuentas.solicitar_recuperacion(cuerpo_json(request), request.build_absolute_uri('/')))


@limite('cuenta-restablecer', 10, 'Demasiados intentos. Espera 15 minutos.', solo_fallidos=True)
@api(['POST'])
def cuenta_restablecer(request):
    return respuesta(cuentas.restablecer(cuerpo_json(request)))


@api(['GET'])
def cuenta_tramites(request):
    return respuesta(cuentas.mis_tramites(cuentas.cuenta_de(request)))
