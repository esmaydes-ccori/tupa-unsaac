"""Configuración de la plataforma TUPA UNSAAC.

Todos los datos sensibles (contraseñas, claves) se leen de variables de
entorno o del archivo .env, que nunca se sube al repositorio.
"""
import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / '.env')

PRUEBAS = os.environ.get('DJANGO_PRUEBAS') == '1'
PRODUCCION = os.environ.get('ENTORNO', 'desarrollo') == 'produccion'


def entero(nombre, defecto):
    try:
        return int(os.environ.get(nombre) or defecto)
    except ValueError as error:
        raise ImproperlyConfigured(f'{nombre} debe ser un número entero.') from error


SECRET_KEY = os.environ.get('SECRET_KEY', '')
if not SECRET_KEY:
    if PRODUCCION:
        raise ImproperlyConfigured('Falta la variable de entorno obligatoria: SECRET_KEY')
    SECRET_KEY = 'clave-solo-para-desarrollo-local-no-usar-en-produccion'
elif PRODUCCION and (len(SECRET_KEY) < 32 or 'cambia' in SECRET_KEY.lower()):
    raise ImproperlyConfigured('SECRET_KEY debe ser propia, aleatoria y de 32 caracteres o más en producción.')

DEBUG = not PRODUCCION and os.environ.get('DEBUG', '0') == '1'
ALLOWED_HOSTS = [h.strip() for h in os.environ.get('ALLOWED_HOSTS', '*').split(',') if h.strip()]
CSRF_TRUSTED_ORIGINS = [o.strip() for o in os.environ.get('CSRF_TRUSTED_ORIGINS', '').split(',') if o.strip()]

INSTALLED_APPS = [
    'django.contrib.contenttypes',
    'tramites',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'tramites.seguridad.CabecerasSeguridad',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'tupa.urls'
WSGI_APPLICATION = 'tupa.wsgi.application'

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.postgresql',
        'HOST': os.environ.get('DB_HOST', '127.0.0.1'),
        'PORT': entero('DB_PORT', 5432),
        'NAME': os.environ.get('DB_NAME', 'tupa_unsaac'),
        'USER': os.environ.get('DB_USER', 'postgres'),
        'PASSWORD': os.environ.get('DB_PASSWORD', ''),
        'CONN_MAX_AGE': 60,
        'OPTIONS': {'connect_timeout': 10},
    }
}
# Los servicios en la nube (Neon, Render) entregan una sola dirección de conexión:
# postgresql://usuario:clave@servidor/base?sslmode=require
if os.environ.get('DATABASE_URL'):
    from urllib.parse import parse_qs, unquote, urlparse
    url = urlparse(os.environ['DATABASE_URL'])
    DATABASES['default'].update({
        'HOST': url.hostname, 'PORT': url.port or 5432, 'NAME': url.path.lstrip('/'),
        'USER': unquote(url.username or ''), 'PASSWORD': unquote(url.password or ''),
    })
    DATABASES['default']['OPTIONS'].update({k: v[0] for k, v in parse_qs(url.query).items() if k in ('sslmode', 'channel_binding')})
DEFAULT_AUTO_FIELD = 'django.db.models.AutoField'

# Fechas, plazos y reportes en hora de Perú, aunque el servidor esté en UTC.
LANGUAGE_CODE = 'es-pe'
TIME_ZONE = 'America/Lima'
USE_I18N = False
USE_TZ = True

# La página (public/) se sirve desde la raíz del sitio.
PUBLIC_DIR = BASE_DIR / 'public'
WHITENOISE_ROOT = PUBLIC_DIR
WHITENOISE_INDEX_FILE = True
# En desarrollo, los cambios de public/ se ven sin reiniciar el servidor.
WHITENOISE_AUTOREFRESH = not PRODUCCION
STATIC_URL = '/static/'

# Detrás de un proxy (Alwaysdata, Railway) indica cuántos hay, para que los
# límites de intentos usen la IP real del visitante. En local se queda en 0.
TRUST_PROXY = entero('TRUST_PROXY', 0)
if TRUST_PROXY:
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')

SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = 'no-referrer'
X_FRAME_OPTIONS = 'DENY'

# La sesión del panel se cierra tras SESION_INACTIVIDAD_MIN minutos sin uso
# (RNF-03) y, aunque se use sin pausa, dura como máximo JWT_HORAS horas.
SESION_INACTIVIDAD_MIN = entero('SESION_INACTIVIDAD_MIN', 30)
JWT_HORAS = entero('JWT_HORAS', 8)

UPLOAD_DIR = Path(os.environ.get('UPLOAD_DIR') or 'uploads')
if not UPLOAD_DIR.is_absolute():
    UPLOAD_DIR = BASE_DIR / UPLOAD_DIR
if PRUEBAS:
    # Las pruebas nunca escriben en la carpeta real de adjuntos.
    import tempfile
    UPLOAD_DIR = Path(tempfile.mkdtemp(prefix='tupa-pruebas-'))
MAX_UPLOAD_MB = entero('MAX_UPLOAD_MB', 15)
# Los adjuntos se escriben en disco a medida que llegan, sin cargarlos en memoria.
FILE_UPLOAD_MAX_MEMORY_SIZE = 0
DATA_UPLOAD_MAX_NUMBER_FILES = 5
LIMITE_REGISTROS = entero('LIMITE_REGISTROS', 60)

# Cuentas del solicitante (entregable 1, RF-01 a RF-05). Con la cuenta obligatoria,
# iniciar un trámite exige iniciar sesión; el catálogo y el seguimiento siguen libres.
# En las pruebas antiguas el registro es sin cuenta; las pruebas de cuentas lo activan.
SOLICITUD_REQUIERE_CUENTA = os.environ.get('SOLICITUD_REQUIERE_CUENTA', '0' if PRUEBAS else '1') == '1'
DOMINIO_CORREO_SOLICITANTE = os.environ.get('DOMINIO_CORREO_SOLICITANTE', 'unsaac.edu.pe').strip().lower()
RECUPERACION_MINUTOS = entero('RECUPERACION_MINUTOS', 30)

# En las pruebas no se envía correo real, aunque .env tenga uno configurado.
CORREO = {
    'brevo_api_key': '' if PRUEBAS else os.environ.get('BREVO_API_KEY', ''),
    'host': '' if PRUEBAS else os.environ.get('SMTP_HOST', ''),
    'puerto': entero('SMTP_PORT', 587),
    'usuario': os.environ.get('SMTP_USER', ''),
    'clave': os.environ.get('SMTP_PASSWORD', ''),
    'remitente': os.environ.get('MAIL_FROM') or os.environ.get('SMTP_FROM') or os.environ.get('SMTP_USER') or 'no-responder@localhost',
    # Render define RENDER_EXTERNAL_URL por su cuenta; APP_URL tiene prioridad.
    'url_publica': os.environ.get('APP_URL') or os.environ.get('RENDER_EXTERNAL_URL', ''),
}

CACHES = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}}

LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'handlers': {'consola': {'class': 'logging.StreamHandler'}},
    'loggers': {
        'tramites': {'handlers': ['consola'], 'level': 'INFO'},
        'django.request': {'handlers': ['consola'], 'level': 'ERROR'},
    },
}
