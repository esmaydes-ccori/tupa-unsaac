"""Series para el Panel General: semanas, días, recaudación y tendencias.

Todo se calcula en la zona horaria del sistema (America/Lima) para que un
expediente registrado a las 11 p. m. cuente en su día y no en el siguiente.
"""
from collections import Counter, defaultdict
from datetime import timedelta
from decimal import Decimal

from django.db.models import Sum
from django.utils import timezone

from ..dominio.estados import ESTADOS
from ..models import Historial, SolicitudTramite, SolicitudTramiteDetalle

SEMANAS = 12
DIAS_TENDENCIA = 14
MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic']


def _dia(fecha):
    return timezone.localtime(fecha).date()


def _variacion(actual, previo):
    if not previo:
        return None
    return round((actual - previo) / previo * 100, 1)


def resumen():
    hoy = timezone.localdate()
    inicio_semanas = hoy - timedelta(days=hoy.weekday()) - timedelta(weeks=SEMANAS - 1)  # lunes
    dias_tendencia = [hoy - timedelta(days=i) for i in range(DIAS_TENDENCIA - 1, -1, -1)]

    expedientes = list(SolicitudTramite.objects.values_list('id', 'fecha_registro', 'fecha_pago', 'estado'))
    montos = dict(SolicitudTramiteDetalle.objects.values('solicitud_id').annotate(t=Sum('monto')).values_list('solicitud_id', 't'))
    cambios = list(Historial.objects.filter(estado__in=[ESTADOS.CERRADO, ESTADOS.OBSERVADO])
                   .values_list('solicitud_id', 'estado', 'fecha'))

    registro = {i: _dia(f) for i, f, _, _ in expedientes}
    ingresados = Counter(registro.values())
    pagos = Counter()
    recaudado_dia = defaultdict(Decimal)
    for i, _, pago, estado in expedientes:
        if pago and estado != ESTADOS.ANULADO:
            d = _dia(pago)
            pagos[d] += 1
            recaudado_dia[d] += montos.get(i) or Decimal('0')
    # Fecha de cierre: el primer CERRADO del historial de cada expediente.
    cierre = {}
    observados = Counter()
    for sid, estado, fecha in cambios:
        if estado == ESTADOS.CERRADO:
            if sid not in cierre or fecha < cierre[sid]:
                cierre[sid] = fecha
        else:
            observados[_dia(fecha)] += 1
    cerrados = Counter(_dia(f) for f in cierre.values())

    semanas = []
    for n in range(SEMANAS):
        ini = inicio_semanas + timedelta(weeks=n)
        dias = [ini + timedelta(days=k) for k in range(7)]
        semanas.append({
            'inicio': ini.isoformat(),
            'etiqueta': f'{ini.day} {MESES[ini.month - 1]}',
            'ingresados': sum(ingresados[d] for d in dias),
            'cerrados': sum(cerrados[d] for d in dias),
            'recaudado': float(sum(recaudado_dia[d] for d in dias)),
        })

    actividad = [{'fecha': (inicio_semanas + timedelta(days=k)).isoformat(),
                  'total': ingresados[inicio_semanas + timedelta(days=k)]}
                 for k in range((hoy - inicio_semanas).days + 1)]

    def ventana(contador, desde, hasta):
        return sum(v for d, v in contador.items() if desde <= d <= hasta)

    ult30 = (hoy - timedelta(days=29), hoy)
    prev30 = (hoy - timedelta(days=59), hoy - timedelta(days=30))
    recaudado_30 = sum(v for d, v in recaudado_dia.items() if ult30[0] <= d <= ult30[1])
    recaudado_prev = sum(v for d, v in recaudado_dia.items() if prev30[0] <= d <= prev30[1])

    duraciones = [(cierre[i] - f).total_seconds() / 86400 for i, f, _, _ in expedientes if i in cierre and cierre[i] >= f]
    validos = [e for e in expedientes if e[3] != ESTADOS.ANULADO]

    return {
        'semanas': semanas,
        'actividad': actividad,
        'tendencias': {
            'dias': [d.isoformat() for d in dias_tendencia],
            'ingresados': [ingresados[d] for d in dias_tendencia],
            'pagos': [pagos[d] for d in dias_tendencia],
            'cerrados': [cerrados[d] for d in dias_tendencia],
            'observados': [observados[d] for d in dias_tendencia],
        },
        'recaudado': {
            'total': float(sum(recaudado_dia.values())),
            'ultimos30': float(recaudado_30),
            'variacion': _variacion(float(recaudado_30), float(recaudado_prev)),
        },
        'ingresados7': {
            'actual': ventana(ingresados, hoy - timedelta(days=6), hoy),
            'variacion': _variacion(ventana(ingresados, hoy - timedelta(days=6), hoy),
                                    ventana(ingresados, hoy - timedelta(days=13), hoy - timedelta(days=7))),
        },
        'tasaResolucion': round(sum(1 for e in validos if e[3] == ESTADOS.CERRADO) / len(validos) * 100, 1) if validos else 0,
        'diasPromedioCierre': round(sum(duraciones) / len(duraciones), 1) if duraciones else None,
    }
