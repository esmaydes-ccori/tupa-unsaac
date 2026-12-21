"""Plazo para pagar: empieza el siguiente día hábil y dura tres días hábiles."""
from datetime import date, datetime, timedelta

DIAS_PARA_PAGAR = 3


def es_habil(fecha, feriados):
    return fecha.weekday() < 5 and fecha not in feriados


def siguiente_habil(desde, feriados):
    fecha = desde.date() if isinstance(desde, datetime) else desde
    while True:
        fecha += timedelta(days=1)
        if es_habil(fecha, feriados):
            return fecha


def calcular_vigencia(registro, feriados):
    """Devuelve (inicio, fin) como fechas y horas sin zona (hora de Perú)."""
    inicio = siguiente_habil(registro, feriados)
    fin = inicio
    for _ in range(1, DIAS_PARA_PAGAR):
        fin = siguiente_habil(fin, feriados)
    return datetime.combine(inicio, datetime.min.time()), datetime.combine(fin, datetime.max.time().replace(microsecond=0))


def feriados_desde(modelo, desde=None):
    consulta = modelo.objects.all()
    if desde:
        consulta = consulta.filter(fecha__gte=desde)
    return set(consulta.values_list('fecha', flat=True))


__all__ = ['calcular_vigencia', 'es_habil', 'siguiente_habil', 'feriados_desde', 'date']
