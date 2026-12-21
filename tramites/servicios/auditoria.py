from django.utils import timezone

from ..models import Auditoria


def registrar(login, accion, entidad, identificador, detalle=None):
    """Se llama dentro de la misma transacción del cambio que registra."""
    Auditoria.objects.create(login=login, accion=accion, entidad=entidad, identificador=str(identificador)[:50],
                             detalle=detalle or None, fecha=timezone.now())


def es_demostracion():
    """La base se llenó con "python manage.py crear_demo"."""
    return Auditoria.objects.filter(entidad='DEMO').exists()
