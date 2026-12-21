"""Portal público: catálogo, registro, pago, seguimiento y subsanación (INTEGRACIÓN)."""
from decimal import Decimal

from tramites.models import Archivo, Historial, SolicitudTramite

from .ayuda import CON_COSTO, GRATUITO, PDF, Base, dni, pdf


class Catalogo(Base):
    def test_lista_el_catalogo_oficial(self):
        catalogo = self.client.get('/api/catalogo').json()['catalog']
        self.assertEqual(len(catalogo), 115)
        tramite = next(t for t in catalogo if t['codigo'] == CON_COSTO)
        self.assertEqual(tramite['monto'], 12.6)
        self.assertTrue(tramite['requisites'])
        self.assertNotEqual(tramite['office'], 'OFICINA POR ASIGNAR')

    def test_detalle_y_codigo_inexistente(self):
        self.assertEqual(self.client.get(f'/api/catalogo/{CON_COSTO}').json()['codigo'], CON_COSTO)
        res = self.client.get('/api/catalogo/NOEXISTE')
        self.assertEqual(res.status_code, 404)
        self.assertIn('NOEXISTE', res.json()['error'])

    def test_unidades(self):
        self.assertTrue(self.client.get('/api/unidades').json()['unidades'])


class Registro(Base):
    def test_registra_y_devuelve_solo_datos_publicos(self):
        res = self.registrado(voucher='E1234')
        self.assertEqual(res['status'], 'SOLICITADO')
        self.assertEqual(len(res['id']), 6)
        self.assertTrue(res['pagoRegistrado'])
        self.assertEqual(set(res), {'id', 'numeroTramite', 'status', 'fechaRegistro', 'procedureCode', 'procedureName', 'monto', 'office',
                                    'pagoRegistrado'})
        s = SolicitudTramite.objects.get(codigo=res['id'])
        self.assertEqual(s.detalles.get().monto, Decimal('12.60'))
        self.assertEqual(s.archivos.count(), 1)
        self.assertEqual(s.historial.get().estado, 'SOLICITADO')
        self.assertIsNotNone(s.fin_vigencia)

    def test_numero_correlativo_por_anio(self):
        a, b = self.registrado(), self.registrado()
        self.assertEqual(b['numeroTramite'], a['numeroTramite'] + 1)

    def test_datos_invalidos(self):
        casos = [({'dni': '123'}, 'DNI'), ({'nombres': ''}, 'Nombres'), ({'nombres': '<b>x</b>'}, 'letras'),
                 ({'correo': 'no-es-correo'}, 'correo'), ({'telefono': 'abc'}, 'teléfono'), ({'voucher': 'x'}, 'voucher'),
                 ({'procedureCode': ''}, 'trámite'), ({'tipoSolicitante': '9'}, 'solicitante')]
        for datos, texto in casos:
            with self.subTest(datos=datos):
                res = self.registrar(**datos)
                self.assertEqual(res.status_code, 400)
                self.assertIn(texto, res.json()['error'])
        self.assertEqual(SolicitudTramite.objects.count(), 0)

    def test_tramite_inexistente(self):
        self.assertEqual(self.registrar(codigo='NOEXISTE').status_code, 404)

    def test_rechaza_archivos_falsos_o_de_otro_tipo(self):
        res = self.registrar(archivos=[pdf('virus.pdf', b'MZ no soy un pdf')])
        self.assertEqual(res.status_code, 400)
        self.assertIn('no es un PDF', res.json()['error'])
        self.assertEqual(self.registrar(archivos=[pdf('a.exe', PDF, 'application/octet-stream')]).status_code, 400)
        self.assertEqual(Archivo.objects.count(), 0)

    def test_maximo_cinco_archivos(self):
        res = self.registrar(archivos=[pdf(f'{i}.pdf') for i in range(6)])
        self.assertEqual(res.status_code, 400)
        self.assertIn('número máximo', res.json()['error'])

    def test_un_voucher_no_se_usa_dos_veces(self):
        self.registrado(voucher='V5555')
        res = self.registrar(voucher='V5555')
        self.assertEqual(res.status_code, 409)

    def test_conserva_el_contacto_de_cada_solicitud(self):
        documento = dni()
        primero = self.registrado(dni=documento, correo='uno@example.com')
        self.registrado(dni=documento, correo='otro@example.com')
        self.assertEqual(SolicitudTramite.objects.get(codigo=primero['id']).correo_contacto, 'uno@example.com')


class Seguimiento(Base):
    def test_exige_codigo_y_dni(self):
        documento = dni()
        r = self.registrado(dni=documento)
        res = self.client.get('/api/solicitudes/rastreo', {'codigo': r['id'], 'dni': documento}).json()
        self.assertEqual(res['status'], 'SOLICITADO')
        self.assertEqual(res['history'][0]['status'], 'SOLICITADO')
        self.assertNotIn('dni', res)
        otro = self.client.get('/api/solicitudes/rastreo', {'codigo': r['id'], 'dni': '12345678'})
        self.assertEqual(otro.status_code, 404)
        self.assertEqual(self.client.get('/api/solicitudes/rastreo', {'codigo': '', 'dni': documento}).status_code, 400)


class Pago(Base):
    def test_registra_el_voucher_una_sola_vez(self):
        documento = dni()
        r = self.registrado(dni=documento)
        url = f"/api/solicitudes/{r['id']}/pago"
        res = self.client.post(url, {'dni': documento, 'voucher': 'P7777', 'files': [pdf()]})
        self.assertEqual(res.status_code, 201)
        self.assertTrue(res.json()['pagoRegistrado'])
        self.assertEqual(self.client.post(url, {'dni': documento, 'voucher': 'P8888'}).status_code, 409)

    def test_un_tramite_gratuito_no_requiere_pago(self):
        documento = dni()
        r = self.registrado(codigo=GRATUITO, dni=documento)
        res = self.client.post(f"/api/solicitudes/{r['id']}/pago", {'dni': documento, 'voucher': 'P1111'})
        self.assertEqual(res.status_code, 409)


class Subsanacion(Base):
    def test_vuelve_a_revision_con_el_nuevo_archivo(self):
        documento = dni()
        r = self.registrado(dni=documento)
        self.assertEqual(self.estado(r['id'], 'EN PROCESO', 'UTD_DEMO').status_code, 200)
        url = f"/api/solicitudes/{r['id']}/subsanacion"
        self.assertEqual(self.client.post(url, {'dni': documento, 'comentario': 'x'}).status_code, 409)
        self.estado(r['id'], 'OBSERVADO', 'UTD_DEMO', observacion='Falta la firma')
        self.assertEqual(self.client.post(url, {'dni': documento}).status_code, 400)
        res = self.client.post(url, {'dni': documento, 'comentario': 'Adjunto la solicitud firmada', 'files': [pdf()]})
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()['status'], 'EN PROCESO')
        ultimo = Historial.objects.filter(solicitud__codigo=r['id']).order_by('-id').first()
        self.assertIn('Adjunto la solicitud firmada', ultimo.descripcion)
        self.assertEqual(Archivo.objects.filter(solicitud__codigo=r['id']).count(), 2)
