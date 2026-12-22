"""Utilidades comunes a las vistas de la API: JSON, errores, sesión y límites."""
import functools
import hashlib
import json
import logging
import time
from datetime import timedelta

import jwt
from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import RequestDataTooBig, TooManyFieldsSent, TooManyFilesSent
from django.http import HttpResponse, JsonResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt

from .dominio.permisos import tiene_permiso
from .models import Login
from .utils.errores import ErrorApp

log = logging.getLogger('tramites')


def respuesta(datos, status=200):
    return JsonResponse(datos, status=status, safe=False, json_dumps_params={'ensure_ascii': False})


def error(status, mensaje):
    return respuesta({'error': mensaje}, status)


def cuerpo_json(request):
    if not request.body:
        return {}
    try:
        datos = json.loads(request.body)
    except (ValueError, UnicodeDecodeError) as exc:
        raise ErrorApp(400, 'El cuerpo de la petición no es un JSON válido.') from exc
    return datos if isinstance(datos, dict) else {}


def api(metodos):
    """Convierte una función en vista de la API: valida el método, transforma
    los errores previstos en JSON y nunca muestra detalles internos."""
    def decorador(vista):
        @csrf_exempt
        @functools.wraps(vista)
        def envoltura(request, *args, **kwargs):
            if request.method not in metodos:
                return error(404, 'Recurso no encontrado.')
            try:
                resultado = vista(request, *args, **kwargs)
            except ErrorApp as exc:
                return error(exc.status, exc.mensaje)
            except (TooManyFilesSent, TooManyFieldsSent):
                return error(400, 'Se excedió el número máximo de archivos permitidos.')
            except RequestDataTooBig:
                return error(400, 'La petición es demasiado grande.')
            except Exception:
                log.exception('Error no previsto en %s %s', request.method, request.path)
                return error(500, 'Error interno del servidor.')
            if resultado is None:
                resultado = HttpResponse(status=204)
            renovar = getattr(request, 'renovar_token', None)
            renovado = renovar() if renovar else None
            if renovado:
                resultado['X-Token-Renovado'] = renovado
            return resultado
        return envoltura
    return decorador


def _token_personal_renovado(login, inicio):
    """Se emite al final, con la cuenta tal como quedó: si la petición cambió la
    contraseña o desactivó la cuenta, no se renueva una sesión que ya no vale."""
    cuenta = Login.objects.filter(login=login).first()
    if not cuenta or not cuenta_vigente(cuenta):
        return None
    return emitir_token(cuenta, inicio=inicio)


def vencimiento(inicio=None):
    """(inicio, vence) de un token: 30 minutos sin uso, como máximo JWT_HORAS desde el ingreso."""
    ahora = timezone.now()
    inicio = inicio or int(ahora.timestamp())
    limite_absoluto = inicio + settings.JWT_HORAS * 3600
    return inicio, min(int((ahora + timedelta(minutes=settings.SESION_INACTIVIDAD_MIN)).timestamp()), limite_absoluto)


# --------------------------------------------------------------- sesión

def huella_clave(hash_clave):
    """Cambia cuando cambia la contraseña, sin revelarla: invalida los tokens anteriores."""
    return hashlib.sha256(str(hash_clave).encode()).hexdigest()[:16]


def cuenta_vigente(cuenta, ahora=None):
    ahora = ahora or timezone.now()
    if cuenta.fecha_inicio and ahora < cuenta.fecha_inicio:
        return False
    if cuenta.fecha_fin and ahora > cuenta.fecha_fin:
        return False
    return True


def emitir_token(cuenta, inicio=None):
    """Token de sesión. Vence tras SESION_INACTIVIDAD_MIN minutos sin uso; cada
    petición autenticada lo renueva, sin pasar de JWT_HORAS desde el ingreso."""
    inicio, vence = vencimiento(inicio)
    datos = {
        'clogin': cuenta.login,
        'cidtusuario': cuenta.usuario_id,
        'huella': huella_clave(cuenta.contrasenia),
        'ini': inicio,
        'exp': vence,
    }
    return jwt.encode(datos, settings.SECRET_KEY, algorithm='HS256')


def usuario_de(request):
    """Verifica el token y consulta la cuenta en cada petición: si se desactivó,
    o cambió su perfil o su contraseña, el efecto es inmediato."""
    esquema, _, token = request.headers.get('Authorization', '').partition(' ')
    if esquema != 'Bearer' or not token:
        raise ErrorApp(401, 'Se requiere autenticación. Inicia sesión en el panel administrativo.')
    try:
        datos = jwt.decode(token, settings.SECRET_KEY, algorithms=['HS256'], options={'require': ['exp', 'ini']})
    except jwt.PyJWTError as exc:
        raise ErrorApp(401, 'Sesión inválida o expirada. Vuelve a iniciar sesión.') from exc
    if datos.get('tipo') == 'solicitante':  # el token de un estudiante nunca abre el panel
        raise ErrorApp(401, 'Se requiere autenticación. Inicia sesión en el panel administrativo.')
    cuenta = Login.objects.select_related('perfil').filter(login=datos.get('clogin')).first()
    if not cuenta or not cuenta_vigente(cuenta) or huella_clave(cuenta.contrasenia) != datos.get('huella'):
        raise ErrorApp(401, 'Tu sesión ya no es válida. Vuelve a iniciar sesión.')
    # La respuesta lleva un token renovado (ver api()): la sesión sigue mientras se use.
    request.renovar_token = lambda: _token_personal_renovado(cuenta.login, datos['ini'])
    return {'clogin': cuenta.login, 'cidtusuario': cuenta.usuario_id, 'perfil': cuenta.perfil.descripcion}


def exigir(request, permiso=None):
    usuario = usuario_de(request)
    if permiso and not tiene_permiso(usuario['perfil'], permiso):
        raise ErrorApp(403, f"Tu perfil ({usuario['perfil']}) no tiene permiso para realizar esta acción.")
    return usuario


# --------------------------------------------------------------- límites

QUINCE_MINUTOS = 15 * 60


def ip_cliente(request):
    """Con TRUST_PROXY = n, toma la IP que agregó el n-ésimo proxy de confianza."""
    if settings.TRUST_PROXY:
        cadena = [p.strip() for p in request.META.get('HTTP_X_FORWARDED_FOR', '').split(',') if p.strip()]
        if cadena:
            return cadena[-min(settings.TRUST_PROXY, len(cadena))]
    return request.META.get('REMOTE_ADDR', '')


def limite(nombre, maximo, mensaje, solo_fallidos=False, omitir_en_pruebas=False):
    """Ventana fija de 15 minutos por IP. Con solo_fallidos, solo cuentan las
    respuestas con error: un uso normal nunca llega al límite."""
    def decorador(vista):
        @functools.wraps(vista)
        def envoltura(request, *args, **kwargs):
            if omitir_en_pruebas and settings.PRUEBAS:
                return vista(request, *args, **kwargs)
            tope = maximo() if callable(maximo) else maximo
            ventana = int(time.time() // QUINCE_MINUTOS)
            clave = f'limite:{nombre}:{ip_cliente(request)}:{ventana}'
            if cache.get(clave, 0) >= tope:
                res = error(429, mensaje)
                res['Retry-After'] = str(QUINCE_MINUTOS - int(time.time()) % QUINCE_MINUTOS)
                return res
            res = vista(request, *args, **kwargs)
            if not solo_fallidos or res.status_code >= 400:
                cache.add(clave, 0, QUINCE_MINUTOS)
                try:
                    cache.incr(clave)
                except ValueError:
                    cache.set(clave, 1, QUINCE_MINUTOS)
            return res
        return envoltura
    return decorador
