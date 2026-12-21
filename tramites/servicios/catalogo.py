from collections import defaultdict

from ..dominio.clasificacion import NOMBRES, categoria, plazo_dias
from ..models import CatalogoTramite, MontoTramite, RequisitoTramite, UnidadOrganizativa, UnidadTramite
from ..utils.errores import ErrorApp

REQUISITOS_POR_DEFECTO = ['Solicitud dirigida a la autoridad competente.', 'Copia simple del DNI.',
                          'Recibo de pago del derecho administrativo.']


def monto_vigente(codigo):
    return MontoTramite.objects.filter(tramite_id=codigo, fecha_fin__isnull=True).order_by('-fecha_inicio', '-id').first()


def listar():
    """Catálogo público: solo trámites visibles y con monto fijo."""
    tramites = list(CatalogoTramite.objects.filter(tiene_monto_fijo=True, activo=True).order_by('denominacion'))
    codigos = [t.codigo for t in tramites]

    montos = {}
    for m in MontoTramite.objects.filter(tramite_id__in=codigos, fecha_fin__isnull=True).order_by('fecha_inicio', 'id'):
        montos[m.tramite_id] = m.monto
    requisitos = defaultdict(list)
    for r in RequisitoTramite.objects.filter(tramite_id__in=codigos).order_by('id'):
        if r.descripcion:
            requisitos[r.tramite_id].append(r.descripcion)
    oficinas = {}
    for u in UnidadTramite.objects.filter(tramite_id__in=codigos).select_related('unidad').order_by('unidad_id'):
        oficinas.setdefault(u.tramite_id, u.unidad)

    return [{
        'codigo': t.codigo,
        'denominacion': t.denominacion,
        'descripcion': t.descripcion or '',
        'codigoBanco': t.codigo_banco or 'BN-000',
        'tieneMontoFijo': bool(t.tiene_monto_fijo),
        'monto': float(montos[t.codigo]) if t.codigo in montos else 0,
        'officeId': oficinas[t.codigo].id if t.codigo in oficinas else None,
        'office': oficinas[t.codigo].nombre if t.codigo in oficinas else 'OFICINA POR ASIGNAR',
        'requisites': requisitos.get(t.codigo) or REQUISITOS_POR_DEFECTO,
        'categoria': categoria(t.denominacion),
        'categoriaNombre': NOMBRES[categoria(t.denominacion)],
        'plazoDias': plazo_dias(t.descripcion),
    } for t in tramites]


def obtener(codigo):
    return next((t for t in listar() if t['codigo'] == codigo), None)


def obtener_o_404(codigo):
    item = obtener(codigo)
    if not item:
        raise ErrorApp(404, f'No se encontró el trámite con código "{codigo}".')
    return item


def listar_unidades():
    return [{'id': u.id, 'nombre': u.nombre} for u in UnidadOrganizativa.objects.order_by('nombre')]
