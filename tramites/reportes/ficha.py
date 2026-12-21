"""Ficha en PDF de un trámite del catálogo, para imprimir o compartir."""
import io

from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from xml.sax.saxutils import escape

from .pdf import ESTILOS, FONDO, GRIS, MARGEN, VINO
from reportlab.lib.styles import ParagraphStyle

TEXTO = ParagraphStyle('ficha-texto', fontName='Helvetica', fontSize=10, leading=14)
DATO = ParagraphStyle('ficha-dato', fontName='Helvetica-Bold', fontSize=10, leading=13)
ETIQUETA = ParagraphStyle('ficha-etq', fontName='Helvetica', fontSize=8, leading=10, textColor=GRIS)


def _e(texto):
    return escape(str(texto or ''))


def generar(tramite):
    buffer = io.BytesIO()
    ancho = A4[0] - 2 * MARGEN
    doc = SimpleDocTemplate(buffer, pagesize=A4, leftMargin=MARGEN, rightMargin=MARGEN, topMargin=MARGEN, bottomMargin=MARGEN,
                            title=f"Ficha {tramite['codigo']}", author='TUPA-WEB UNSAAC')
    monto = tramite['monto']
    plazo = tramite.get('plazoDias')
    datos = [
        ('CÓDIGO', tramite['codigo']),
        ('CATEGORÍA', tramite.get('categoriaNombre', '')),
        ('COSTO', 'Gratuito' if not monto else f'S/ {monto:,.2f}'),
        ('PLAZO DE ATENCIÓN', f"{plazo} día{'s' if plazo != 1 else ''} hábil{'es' if plazo != 1 else ''}" if plazo else 'No indicado'),
        ('OFICINA RESPONSABLE', tramite['office']),
        ('CÓDIGO BANCARIO', tramite.get('codigoBanco') or '—'),
    ]
    celdas = [[Paragraph(_e(e), ETIQUETA), Paragraph(_e(v), DATO)] for e, v in datos]
    resumen = Table(celdas, colWidths=[ancho * 0.3, ancho * 0.7])
    resumen.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), FONDO), ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                                 ('LINEBELOW', (0, 0), (-1, -2), 0.4, colors.white),
                                 ('TOPPADDING', (0, 0), (-1, -1), 5), ('BOTTOMPADDING', (0, 0), (-1, -1), 5)]))
    requisitos = Table([[Paragraph(f'{i}.', TEXTO), Paragraph(_e(r), TEXTO)] for i, r in enumerate(tramite['requisites'], 1)],
                       colWidths=[8 * mm, ancho - 8 * mm])
    requisitos.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'TOP'), ('LEFTPADDING', (0, 0), (-1, -1), 0)]))
    ahora = timezone.localtime().strftime('%d/%m/%Y %H:%M')
    partes = [
        Paragraph('Universidad Nacional de San Antonio Abad del Cusco · TUPA', ESTILOS['nota']),
        Spacer(1, 3),
        Paragraph(_e(tramite['denominacion']), ESTILOS['titulo']),
        Spacer(1, 10), resumen,
        Paragraph('Descripción', ESTILOS['seccion']), Paragraph(_e(tramite['descripcion']), TEXTO),
        Paragraph('Requisitos', ESTILOS['seccion']), requisitos,
        Paragraph('Cómo iniciarlo', ESTILOS['seccion']),
        Paragraph('1. Reúna los requisitos en PDF, JPG o PNG. 2. Pague la tasa en el Banco de la Nación o en la caja de la UNSAAC '
                  'con el código bancario. 3. Registre el trámite en TUPA-WEB y guarde su código. 4. Registre el voucher y '
                  'siga el trámite con su código y su DNI.', TEXTO),
        Spacer(1, 14),
        Paragraph(f'Ficha generada por TUPA-WEB el {ahora}. Proyecto académico: verifique los datos con el TUPA oficial de la UNSAAC.',
                  ESTILOS['nota']),
    ]
    doc.build(partes)
    return buffer.getvalue()
