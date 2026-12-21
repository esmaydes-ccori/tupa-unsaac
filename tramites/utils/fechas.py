"""Fechas en hora de Perú, con el formato que espera la página: AAAA-MM-DD HH:MM:SS."""
from django.utils import timezone


def texto(fecha):
    if fecha is None:
        return None
    if timezone.is_aware(fecha):
        fecha = timezone.localtime(fecha)
    return fecha.strftime('%Y-%m-%d %H:%M:%S')


def ahora():
    return timezone.now()
