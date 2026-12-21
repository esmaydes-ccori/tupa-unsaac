"""Punto de entrada WSGI (Gunicorn, Alwaysdata)."""
import os

from django.core.wsgi import get_wsgi_application

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'tupa.settings')
application = get_wsgi_application()

# Revisa la cola de correos para los reintentos (solo si hay correo configurado).
from tramites.servicios.notificaciones import iniciar_envios  # noqa: E402

iniciar_envios()
