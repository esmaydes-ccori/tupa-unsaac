"""Reportes y exportación (INTEGRACIÓN)."""
import csv
import io

from openpyxl import load_workbook
from pypdf import PdfReader

from tramites.models import Auditoria, UnidadOrganizativa

from .ayuda import GRATUITO, Base, dni


class Reportes(Base):
    def setUp(self):
        self.documento = dni()
        a = self.registrado(voucher='A1234', dni=self.documento)
        self.registrado(codigo=GRATUITO)
        self.estado(a['id'], 'PAGADO', 'CAJA_DEMO')

    def test_resumen(self):
        res = self.client.get('/api/reportes', **self.auth()).json()
        self.assertEqual(res['totales'], {'total': 2, 'cerrados': 0, 'pagos': 1, 'ingresos': 12.6})
        self.assertEqual(res['tiempos']['pago']['muestra'], 1)
        self.assertEqual({e['estado'] for e in res['porEstado']}, {'PAGADO', 'SOLICITADO'})
        self.assertFalse(res['demostracion'])

    def test_filtros(self):
        h = self.auth()
        self.assertEqual(self.client.get('/api/reportes', {'estado': 'PAGADO'}, **h).json()['totales']['total'], 1)
        self.assertEqual(self.client.get('/api/reportes', {'desde': '2099-01-01'}, **h).json()['totales']['total'], 0)
        self.assertEqual(self.client.get('/api/reportes', {'desde': '2026-12-31', 'hasta': '2026-01-01'}, **h).status_code, 400)
        self.assertEqual(self.client.get('/api/reportes', {'estado': 'X'}, **h).status_code, 400)
        self.assertEqual(self.client.get('/api/reportes', {'officeId': '999999'}, **h).status_code, 400)
        oficina = UnidadOrganizativa.objects.first()
        self.assertEqual(self.client.get('/api/reportes', {'officeId': oficina.id}, **h).json()['filtros']['oficina'], oficina.nombre)

    def test_pdf_sin_datos_personales(self):
        res = self.client.get('/api/reportes/exportar/pdf', **self.auth('TESOR_DEMO'))
        self.assertEqual(res['Content-Type'], 'application/pdf')
        self.assertIn('attachment; filename="Reporte_TUPA_', res['Content-Disposition'])
        texto = ''.join(p.extract_text() for p in PdfReader(io.BytesIO(res.content)).pages)
        self.assertIn('Reporte de trámites TUPA', texto)
        self.assertIn('Página 1 de', texto)
        self.assertNotIn(self.documento, texto)
        self.assertEqual(Auditoria.objects.filter(accion='EXPORTAR').get().identificador, 'PDF')

    def test_pdf_vacio(self):
        res = self.client.get('/api/reportes/exportar/pdf', {'desde': '2099-01-01'}, **self.auth())
        self.assertIn('No hay expedientes', PdfReader(io.BytesIO(res.content)).pages[0].extract_text())

    def test_excel_con_tres_hojas(self):
        res = self.client.get('/api/reportes/exportar/xlsx', **self.auth())
        libro = load_workbook(io.BytesIO(res.content))
        self.assertEqual(libro.sheetnames, ['Resumen', 'Por trámite', 'Expedientes'])
        filas = list(libro['Expedientes'].values)
        self.assertEqual(len(filas), 3)
        monto = next(f[6] for f in filas[1:] if f[1] == self.documento)
        self.assertEqual(monto, 12.6)

    def test_csv(self):
        res = self.client.get('/api/reportes/exportar/csv', **self.auth())
        texto = res.content.decode('utf-8-sig')
        filas = list(csv.reader(io.StringIO(texto)))
        self.assertEqual(filas[0][0], 'ID Tramite')
        self.assertEqual(len(filas), 3)

    def test_formato_desconocido(self):
        self.assertEqual(self.client.get('/api/reportes/exportar/doc', **self.auth()).status_code, 404)
