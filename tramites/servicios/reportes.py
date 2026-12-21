"""Reporte de trámites: totales, tiempos de atención y desglose por estado,
oficina y trámite. Se calcula sobre los expedientes que cumplen los filtros."""
from collections import defaultdict

from django.db.models import Min, Q
from django.utils import timezone

from ..dominio.estados import ESTADOS
from ..models import CatalogoTramite, Historial, UnidadOrganizativa
from ..reportes import csv as reporte_csv
from ..reportes import excel, pdf
from ..utils.errores import ErrorApp
from ..utils.validacion import texto, validar_fecha
from . import auditoria, solicitudes

DIA = 86400


def validar_filtros(consulta):
    desde = validar_fecha(consulta.get('desde'), 'Desde')
    hasta = validar_fecha(consulta.get('hasta'), 'Hasta')
    if desde and hasta and desde > hasta:
        raise ErrorApp(400, 'La fecha "Desde" no puede ser posterior a "Hasta".')
    estado = texto(consulta.get('estado'))
    if estado and estado not in ESTADOS.todos():
        raise ErrorApp(400, 'El estado no es válido.')
    office_id = texto(consulta.get('officeId'))
    oficina = 'Todas'
    if office_id == '0':
        oficina = 'Sin asignar'
    elif office_id:
        encontrada = UnidadOrganizativa.objects.filter(id=int(office_id)).first() if office_id.isdigit() else None
        if not encontrada:
            raise ErrorApp(400, 'La oficina no es válida.')
        oficina = encontrada.nombre
    return {'desde': desde, 'hasta': hasta, 'estado': estado, 'officeId': office_id, 'oficina': oficina}


def _consulta(filtros):
    return solicitudes.filtrar(solicitudes.con_datos(), estado=filtros['estado'], office_id=filtros['officeId'],
                               desde=filtros['desde'], hasta=filtros['hasta'])


def _promedio(segundos):
    return {'dias': round(sum(segundos) / len(segundos) / DIA, 2) if segundos else None, 'muestra': len(segundos)}


def _resumir(filas):
    """Tiempos en días. Si el pago es anterior al registro, el expediente se
    ingresó al sistema después de atenderse: no mide una espera y se excluye.
    Un expediente anulado no cuenta como ingreso."""
    pagados = [f for f in filas if f['pago'] and f['estado'] != ESTADOS.ANULADO]
    validos = [(f['pago'] - f['registro']).total_seconds() for f in filas if f['pago'] and f['pago'] >= f['registro']]
    cierres = [(f['cierre'] - f['registro']).total_seconds() for f in filas if f['cierre']]
    return {
        'total': len(filas), 'cerrados': sum(f['estado'] == ESTADOS.CERRADO for f in filas), 'pagos': len(pagados),
        'ingresos': round(sum(float(f['monto']) for f in pagados), 2),
        'pago': {**_promedio(validos), 'excluidos': sum(1 for f in filas if f['pago'] and f['pago'] < f['registro'])},
        'cierre': _promedio(cierres),
    }


def _conteos(r):
    return {'total': r['total'], 'cerrados': r['cerrados'], 'pagos': r['pagos'], 'ingresos': r['ingresos']}


def generar(consulta):
    filtros = validar_filtros(consulta)
    base = _consulta(filtros).annotate(cierre=Min('historial__fecha', filter=Q(historial__estado=ESTADOS.CERRADO)))
    filas = [{'id': s.id, 'estado': s.estado, 'registro': s.fecha_registro, 'pago': s.fecha_pago, 'monto': s.monto_total,
              'unidad': s.unidad_id, 'codigo': s.codigo_tramite, 'cierre': s.cierre} for s in base]

    general = _resumir(filas)
    por_estado = defaultdict(int)
    por_oficina, por_tramite = defaultdict(list), defaultdict(list)
    for f in filas:
        por_estado[f['estado']] += 1
        por_oficina[f['unidad']].append(f)
        por_tramite[f['codigo']].append(f)
    oficinas = dict(UnidadOrganizativa.objects.values_list('id', 'nombre'))
    nombres = dict(CatalogoTramite.objects.filter(codigo__in=[c for c in por_tramite if c]).values_list('codigo', 'denominacion'))

    # Cada observación se mide hasta el movimiento siguiente del mismo expediente.
    esperas, anterior = [], None
    for h in Historial.objects.filter(solicitud_id__in=[f['id'] for f in filas]).order_by('solicitud_id', 'id'):
        if anterior and anterior.solicitud_id == h.solicitud_id and anterior.estado == ESTADOS.OBSERVADO:
            esperas.append((h.fecha - anterior.fecha).total_seconds())
        anterior = h

    oficina_filas = [{'oficina': oficinas.get(u, 'Sin asignar') if u else 'Sin asignar', **_conteos(_resumir(lista))}
                     for u, lista in por_oficina.items()]
    tramite_filas = []
    for codigo, lista in por_tramite.items():
        r = _resumir(lista)
        tramite_filas.append({'codigo': codigo or '', 'tramite': nombres.get(codigo, 'Sin detalle'), **_conteos(r),
                              'pago': {'dias': r['pago']['dias'], 'muestra': r['pago']['muestra']}, 'cierre': r['cierre']})
    return {
        'demostracion': auditoria.es_demostracion(),
        'filtros': filtros,
        'totales': _conteos(general),
        'tiempos': {
            'pago': general['pago'],
            'cierre': {**general['cierre'], 'sinFecha': general['cerrados'] - general['cierre']['muestra']},
            'subsanacion': _promedio(esperas),
        },
        'porEstado': sorted(({'estado': e, 'total': n} for e, n in por_estado.items()), key=lambda x: -x['total']),
        'porOficina': sorted(oficina_filas, key=lambda x: -x['total']),
        'porTramite': sorted(tramite_filas, key=lambda x: (-x['total'], x['tramite'])),
    }


def _expedientes(filtros):
    filas, _ = solicitudes.listar(None, None, estado=filtros['estado'], office_id=filtros['officeId'],
                                  desde=filtros['desde'], hasta=filtros['hasta'])
    return filas


# El PDF es un resumen sin datos personales; Excel y CSV incluyen el detalle.
FORMATOS = {
    'pdf': ('application/pdf', lambda r: pdf.crear(r)),
    'xlsx': ('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', lambda r: excel.crear(r, _expedientes(r['filtros']))),
    'csv': ('text/csv; charset=utf-8', lambda r: reporte_csv.crear(_expedientes(r['filtros']))),
}


def exportar(formato, consulta, usuario):
    if formato not in FORMATOS:
        raise ErrorApp(404, 'Formato no disponible. Usa pdf, xlsx o csv.')
    mime, crear = FORMATOS[formato]
    reporte = generar(consulta)
    contenido = crear(reporte)
    f = reporte['filtros']
    auditoria.registrar(usuario['clogin'], 'EXPORTAR', 'REPORTE', formato.upper(),
                        f"Desde: {f['desde'] or 'inicio'}. Hasta: {f['hasta'] or 'hoy'}. Oficina: {f['oficina']}. "
                        f"Estado: {f['estado'] or 'todos'}. Expedientes: {reporte['totales']['total']}.")
    return contenido, mime, f"Reporte_TUPA_{timezone.localdate().isoformat()}.{formato}"
