import io
from datetime import datetime

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

from .formato import AVISO, AVISO_DEMO, TITULO, describir_filtros, describir_tiempos, nombre_completo

VINO = '7B1828'
SOLES = '"S/" #,##0.00'
ARRIBA = Alignment(vertical='top', wrap_text=True)


def _cabecera(hoja, fila, textos):
    """Las cabeceras que empiezan con # son de columnas numéricas: van a la derecha."""
    for col, t in enumerate(textos, 1):
        celda = hoja.cell(fila, col, t.lstrip('#'))
        celda.font = Font(bold=True, color='FFFFFF')
        celda.fill = PatternFill('solid', fgColor=VINO)
        celda.alignment = Alignment(horizontal='right' if t.startswith('#') else 'left', vertical='center', wrap_text=True)


def _fila(hoja, fila, valores):
    for col, valor in enumerate(valores, 1):
        formato = None
        if isinstance(valor, tuple):
            valor, formato = valor
        celda = hoja.cell(fila, col, valor)
        celda.alignment = ARRIBA
        if formato:
            celda.number_format = formato


def _seccion(hoja, fila, texto):
    hoja.cell(fila, 1, texto).font = Font(bold=True, size=13, color=VINO)


def _anchos(hoja, anchos):
    for i, ancho in enumerate(anchos):
        hoja.column_dimensions[chr(65 + i)].width = ancho


def _n(v):
    return (v, '#,##0')


def _dinero(v):
    return (float(v), SOLES)


def _decimal(v):
    return ('Sin datos', None) if v is None else (v, '0.00')


def _fecha(texto):
    """La fecha se escribe tal como se ve en el sistema (hora de Perú)."""
    return (datetime.strptime(texto, '%Y-%m-%d %H:%M:%S'), 'dd/mm/yyyy hh:mm') if texto else None


def crear(reporte, expedientes):
    libro = Workbook()
    hoja = libro.active
    hoja.title = 'Resumen'
    _anchos(hoja, [42, 24, 14, 14, 18])
    hoja['A1'] = TITULO
    hoja['A1'].font = Font(bold=True, size=16, color=VINO)
    hoja['A2'] = AVISO
    hoja['A2'].font = Font(color='666666')
    f = 3
    if reporte['demostracion']:
        hoja.cell(f, 1, AVISO_DEMO).font = Font(bold=True, color='B45309')
        f += 1
    f += 1
    for nombre, valor in describir_filtros(reporte['filtros']):
        hoja.cell(f, 1, nombre).font = Font(bold=True)
        hoja.cell(f, 2, valor)
        f += 1
    t = reporte['totales']
    f += 1
    _seccion(hoja, f, 'Totales')
    for nombre, valor in (('Expedientes', _n(t['total'])), ('Cerrados', _n(t['cerrados'])), ('Pagos validados', _n(t['pagos'])),
                          ('Ingresos validados (sin anulados)', _dinero(t['ingresos']))):
        f += 1
        _fila(hoja, f, [nombre, valor])
    f += 2
    _seccion(hoja, f, 'Tiempos promedio')
    f += 1
    _cabecera(hoja, f, ['Tramo', '#Días', '#Muestra', 'Nota'])
    for tramo in describir_tiempos(reporte['tiempos']):
        f += 1
        _fila(hoja, f, [tramo['nombre'], _decimal(tramo['dias']), _n(tramo['muestra']), tramo['nota'] or None])
    f += 2
    _seccion(hoja, f, 'Por estado')
    f += 1
    _cabecera(hoja, f, ['Estado', '#Expedientes'])
    for e in reporte['porEstado']:
        f += 1
        _fila(hoja, f, [e['estado'], _n(e['total'])])
    f += 2
    _seccion(hoja, f, 'Por oficina')
    f += 1
    _cabecera(hoja, f, ['Oficina', '#Expedientes', '#Cerrados', '#Pagos', '#Ingresos'])
    for o in reporte['porOficina']:
        f += 1
        _fila(hoja, f, [o['oficina'], _n(o['total']), _n(o['cerrados']), _n(o['pagos']), _dinero(o['ingresos'])])

    hoja = libro.create_sheet('Por trámite')
    _anchos(hoja, [18, 60, 13, 11, 11, 18, 14, 14])
    _cabecera(hoja, 1, ['Código', 'Trámite', '#Expedientes', '#Cerrados', '#Pagos', '#Ingresos', '#Días hasta el pago', '#Días hasta el cierre'])
    hoja.freeze_panes = 'A2'
    for i, tr in enumerate(reporte['porTramite'], 2):
        _fila(hoja, i, [tr['codigo'], tr['tramite'], _n(tr['total']), _n(tr['cerrados']), _n(tr['pagos']), _dinero(tr['ingresos']),
                        _decimal(tr['pago']['dias']), _decimal(tr['cierre']['dias'])])

    hoja = libro.create_sheet('Expedientes')
    _anchos(hoja, [12, 11, 14, 34, 60, 30, 14, 14, 22, 18, 18, 15])
    _cabecera(hoja, 1, ['Código', 'DNI', 'Código alumno', 'Solicitante', 'Trámite', 'Oficina', '#Monto', 'Voucher', 'Estado', '#Registro',
                        '#Pago', 'Recibo'])
    hoja.freeze_panes = 'A2'
    for i, r in enumerate(expedientes, 2):
        _fila(hoja, i, [r['id'], r['dni'], r['codigoAlumno'] or None, nombre_completo(r), r['procedureName'], r['office'],
                        _dinero(r['monto']), r['voucher'] or None, r['status'], _fecha(r['fechaRegistro']), _fecha(r['fechaPago']),
                        r['numeroRecibo']])

    salida = io.BytesIO()
    libro.save(salida)
    return salida.getvalue()
