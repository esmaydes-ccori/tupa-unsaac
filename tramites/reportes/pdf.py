"""Reporte en PDF con ReportLab: un resumen sin datos personales."""
import io

from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from reportlab.graphics.shapes import Drawing, Rect, String
from xml.sax.saxutils import escape

from .formato import AVISO, AVISO_DEMO, TITULO, describir_filtros, describir_tiempos, dias, entero, soles

VINO = colors.HexColor('#7B1828')
GRIS = colors.HexColor('#5B5B5B')
FONDO = colors.HexColor('#F7F1F2')
MARGEN = 16 * mm

ESTILOS = {
    'titulo': ParagraphStyle('titulo', fontName='Helvetica-Bold', fontSize=18, leading=22, textColor=VINO),
    'nota': ParagraphStyle('nota', fontName='Helvetica', fontSize=9, leading=12, textColor=GRIS),
    'demo': ParagraphStyle('demo', fontName='Helvetica-Bold', fontSize=9, leading=12, textColor=colors.HexColor('#B45309')),
    'filtro': ParagraphStyle('filtro', fontName='Helvetica', fontSize=10, leading=14),
    'seccion': ParagraphStyle('seccion', fontName='Helvetica-Bold', fontSize=12, leading=16, textColor=VINO, spaceBefore=12, spaceAfter=5),
    'celda': ParagraphStyle('celda', fontName='Helvetica', fontSize=8.5, leading=10.5),
    'cabecera': ParagraphStyle('cabecera', fontName='Helvetica-Bold', fontSize=8.5, leading=10.5, textColor=colors.white),
    'cifra_nombre': ParagraphStyle('cn', fontName='Helvetica', fontSize=8.5, leading=11, textColor=GRIS),
    'cifra': ParagraphStyle('c', fontName='Helvetica-Bold', fontSize=13, leading=16, textColor=VINO),
}


def _p(texto, estilo='celda', derecha=False):
    s = ESTILOS[estilo]
    if derecha:
        s = ParagraphStyle(f'{s.name}-d', parent=s, alignment=2)
    return Paragraph(escape(str(texto)), s)


def _tabla(ancho, columnas, filas):
    """columnas: [(titulo, fraccion_del_ancho, derecha)]. Repite la cabecera en cada página."""
    datos = [[_p(t, 'cabecera', d) for t, _, d in columnas]]
    datos += [[_p(v, 'celda', columnas[i][2]) for i, v in enumerate(fila)] for fila in filas]
    tabla = Table(datos, colWidths=[f * ancho for _, f, _ in columnas], repeatRows=1)
    estilo = [('BACKGROUND', (0, 0), (-1, 0), VINO), ('VALIGN', (0, 0), (-1, -1), 'TOP'),
              ('TOPPADDING', (0, 0), (-1, -1), 4), ('BOTTOMPADDING', (0, 0), (-1, -1), 4)]
    estilo += [('BACKGROUND', (0, i), (-1, i), FONDO) for i in range(2, len(datos), 2)]
    tabla.setStyle(TableStyle(estilo))
    return tabla


def _barras(ancho, por_estado, total):
    mayor = max(e['total'] for e in por_estado)
    alto_fila = 17
    dibujo = Drawing(ancho, alto_fila * len(por_estado))
    for i, e in enumerate(por_estado):
        y = alto_fila * (len(por_estado) - i - 1) + 3
        dibujo.add(String(0, y + 1, e['estado'], fontName='Helvetica', fontSize=9))
        dibujo.add(Rect(130, y, max(2, e['total'] / mayor * (ancho - 230)), 10, fillColor=VINO, strokeColor=None))
        dibujo.add(String(ancho, y + 1, f"{entero(e['total'])} ({e['total'] / total * 100:.1f} %)", fontName='Helvetica', fontSize=9,
                          textAnchor='end'))
    return dibujo


def _pie(canvas, doc, total_paginas):
    canvas.saveState()
    canvas.setFont('Helvetica', 8)
    canvas.setFillColor(GRIS)
    canvas.drawString(MARGEN, 12 * mm, AVISO)
    canvas.drawRightString(A4[0] - MARGEN, 12 * mm, f'Página {doc.page} de {total_paginas}')
    canvas.restoreState()


def _contenido(reporte, ancho):
    generado = timezone.localtime().strftime('%d/%m/%Y %H:%M')
    partes = [_p(TITULO, 'titulo'), _p(f'Generado el {generado}', 'nota')]
    if reporte['demostracion']:
        partes += [Spacer(1, 3), _p(AVISO_DEMO, 'demo')]
    partes.append(Spacer(1, 8))
    for nombre, valor in describir_filtros(reporte['filtros']):
        partes.append(Paragraph(f'<b>{escape(nombre)}:</b> {escape(valor)}', ESTILOS['filtro']))

    t = reporte['totales']
    cifras = [('Expedientes', entero(t['total'])), ('Cerrados', entero(t['cerrados'])), ('Pagos validados', entero(t['pagos'])),
              ('Ingresos validados', soles(t['ingresos']))]
    cajas = Table([[[_p(n, 'cifra_nombre'), _p(v, 'cifra')] for n, v in cifras]], colWidths=[ancho / 4] * 4)
    cajas.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), FONDO), ('LINEAFTER', (0, 0), (-2, -1), 6, colors.white),
                               ('TOPPADDING', (0, 0), (-1, -1), 6), ('BOTTOMPADDING', (0, 0), (-1, -1), 8)]))
    partes += [Spacer(1, 10), cajas, Spacer(1, 3),
               _p('Ingresos: monto de los expedientes con pago validado, sin los anulados ni la comisión bancaria.', 'nota')]

    if not t['total']:
        partes += [Spacer(1, 12), _p('No hay expedientes con estos filtros.', 'filtro')]
        return partes

    partes += [KeepTogether([_p('Expedientes por estado', 'seccion'), _barras(ancho, reporte['porEstado'], t['total'])])]
    partes += [_p('Tiempos promedio', 'seccion'),
               _tabla(ancho, [('Tramo', .34, False), ('Promedio', .15, True), ('Muestra', .13, True), ('Nota', .38, False)],
                      [[x['nombre'], x['valor'], entero(x['muestra']), x['nota']] for x in describir_tiempos(reporte['tiempos'])])]
    partes += [_p('Por oficina', 'seccion'),
               _tabla(ancho, [('Oficina', .4, False), ('Expedientes', .15, True), ('Cerrados', .13, True), ('Pagos', .12, True),
                              ('Ingresos', .2, True)],
                      [[o['oficina'], entero(o['total']), entero(o['cerrados']), entero(o['pagos']), soles(o['ingresos'])]
                       for o in reporte['porOficina']])]
    partes += [_p('Por trámite', 'seccion'),
               _tabla(ancho, [('Trámite', .41, False), ('Exped.', .1, True), ('Cerrados', .11, True), ('Ingresos', .16, True),
                              ('Hasta el pago', .11, True), ('Hasta el cierre', .11, True)],
                      [[x['tramite'], entero(x['total']), entero(x['cerrados']), soles(x['ingresos']), dias(x['pago']), dias(x['cierre'])]
                       for x in reporte['porTramite']])]
    return partes


def crear(reporte):
    def construir(total_paginas):
        salida = io.BytesIO()
        doc = SimpleDocTemplate(salida, pagesize=A4, leftMargin=MARGEN, rightMargin=MARGEN, topMargin=MARGEN, bottomMargin=22 * mm,
                                title=TITULO)
        pie = lambda c, d: _pie(c, d, total_paginas)  # noqa: E731
        doc.build(_contenido(reporte, doc.width), onFirstPage=pie, onLaterPages=pie)
        return salida.getvalue(), doc.page

    # Primera pasada para contar las páginas; la segunda escribe "Página x de y".
    _, paginas = construir(0)
    contenido, _ = construir(paginas)
    return contenido
