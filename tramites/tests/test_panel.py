"""Panel: sesión, permisos, bandeja y cambios de estado (INTEGRACIÓN)."""
from datetime import timedelta

from django.utils import timezone

from tramites.models import Login, SolicitudTramite
from tramites.servicios.mantenimiento import cifrar

from .ayuda import CLAVE, GRATUITO, Base, dni


class Sesion(Base):
    def test_inicia_sesion_con_permisos_del_perfil(self):
        res = self.client.post('/api/auth/login', {'clogin': 'CAJA_DEMO', 'password': CLAVE}, content_type='application/json').json()
        self.assertEqual(res['user']['perfil'], 'USUARIO DE RECAUDACION')
        self.assertIn('CAMBIAR_ESTADO', res['user']['permisos'])
        self.assertNotIn('MANTENIMIENTO', res['user']['permisos'])
        me = self.client.get('/api/auth/me', HTTP_AUTHORIZATION=f"Bearer {res['token']}").json()
        self.assertEqual(me['user']['clogin'], 'CAJA_DEMO')

    def test_credenciales_incorrectas_o_incompletas(self):
        login = lambda d: self.client.post('/api/auth/login', d, content_type='application/json')  # noqa: E731
        self.assertEqual(login({'clogin': 'ADMIN', 'password': 'mala'}).status_code, 401)
        self.assertEqual(login({'clogin': 'NADIE', 'password': 'x'}).status_code, 401)
        self.assertEqual(login({'clogin': {'$ne': 1}, 'password': 'x'}).status_code, 400)
        self.assertEqual(login({}).status_code, 400)

    def test_cuenta_vencida(self):
        Login.objects.filter(login='OTI_DEMO').update(fecha_fin=timezone.now() - timedelta(days=1))
        res = self.client.post('/api/auth/login', {'clogin': 'OTI_DEMO', 'password': CLAVE}, content_type='application/json')
        self.assertEqual(res.status_code, 401)
        self.assertIn('expirado', res.json()['error'])

    def test_cambiar_la_clave_invalida_las_sesiones_abiertas(self):
        cabecera = self.auth('UTD_DEMO')
        self.assertEqual(self.client.get('/api/auth/me', **cabecera).status_code, 200)
        Login.objects.filter(login='UTD_DEMO').update(contrasenia=cifrar('OtraClave9'))
        self.assertEqual(self.client.get('/api/auth/me', **cabecera).status_code, 401)

    def test_token_falso(self):
        self.assertEqual(self.client.get('/api/auth/me', HTTP_AUTHORIZATION='Bearer abc.def.ghi').status_code, 401)
        self.assertEqual(self.client.get('/api/solicitudes').status_code, 401)


class Permisos(Base):
    def test_cada_perfil_ve_solo_lo_suyo(self):
        self.assertEqual(self.client.get('/api/solicitudes', **self.auth('OTI_DEMO')).status_code, 200)
        self.assertEqual(self.client.get('/api/reportes', **self.auth('UTD_DEMO')).status_code, 403)
        self.assertEqual(self.client.get('/api/mantenimiento/tramites', **self.auth('TESOR_DEMO')).status_code, 403)
        self.assertEqual(self.client.get('/api/dashboard/stats', **self.auth('OTI_DEMO')).status_code, 403)

    def test_el_perfil_limita_los_estados(self):
        r = self.registrado(voucher='Q1234')
        res = self.estado(r['id'], 'PAGADO', 'UTD_DEMO')
        self.assertEqual(res.status_code, 403)
        res = self.estado(r['id'], 'EN PROCESO', 'OTI_DEMO')
        self.assertEqual(res.status_code, 403)


class Bandeja(Base):
    def test_filtra_busca_y_pagina(self):
        documento = dni()
        r = self.registrado(dni=documento, nombres='Wilber')
        self.registrado(codigo=GRATUITO)
        h = self.auth('UTD_DEMO')
        todos = self.client.get('/api/solicitudes', {'porPagina': 1}, **h).json()
        self.assertEqual((todos['total'], todos['paginas'], len(todos['resultados'])), (2, 2, 1))
        for busqueda in (r['id'], documento, 'wilber', 'carné'):
            with self.subTest(busqueda=busqueda):
                res = self.client.get('/api/solicitudes', {'search': busqueda}, **h).json()
                self.assertEqual([x['id'] for x in res['resultados']], [r['id']])
        self.assertEqual(self.client.get('/api/solicitudes', {'estado': 'CERRADO'}, **h).json()['total'], 0)
        oficina = self.client.get('/api/solicitudes', {'search': r['id']}, **h).json()['resultados'][0]
        self.assertEqual(oficina['transiciones'], ['EN PROCESO', 'ANULADO'])
        self.assertEqual(oficina['dni'], documento)

    def test_historial_y_adjuntos_requieren_sesion(self):
        r = self.registrado()
        fila = self.client.get('/api/solicitudes', {'search': r['id']}, **self.auth()).json()['resultados'][0]
        archivo = fila['files'][0]['archivo']
        url = f"/api/solicitudes/{r['id']}/archivos/{archivo}"
        self.assertEqual(self.client.get(url).status_code, 401)
        self.assertEqual(self.client.get(url, **self.auth('OTI_DEMO')).status_code, 403)
        descarga = self.client.get(url, **self.auth('UTD_DEMO'))
        self.assertEqual(descarga.status_code, 200)
        self.assertTrue(descarga.content.startswith(b'%PDF'))
        self.assertEqual(self.client.get(f"/api/solicitudes/{r['id']}/archivos/otro.pdf", **self.auth()).status_code, 404)
        historial = self.client.get(f"/api/solicitudes/{r['id']}/historial", **self.auth()).json()['historial']
        self.assertEqual(historial[0]['usuario'], 'Solicitante')


class CambioDeEstado(Base):
    def test_ciclo_completo_con_pago(self):
        r = self.registrado(voucher='C1234')
        self.assertEqual(self.estado(r['id'], 'EN PROCESO', 'UTD_DEMO').json()['status'], 'EN PROCESO')
        self.assertEqual(self.estado(r['id'], 'CERRADO', 'UTD_DEMO').status_code, 409)
        pagado = self.estado(r['id'], 'PAGADO', 'CAJA_DEMO').json()
        self.assertEqual(pagado['status'], 'PAGADO')
        self.assertRegex(pagado['numeroRecibo'], r'^\d{4}-0000001$')
        cerrado = self.estado(r['id'], 'CERRADO', 'UTD_DEMO').json()
        self.assertEqual((cerrado['status'], cerrado['transiciones']), ('CERRADO', []))
        historial = self.client.get(f"/api/solicitudes/{r['id']}/historial", **self.auth()).json()['historial']
        self.assertEqual([h['usuario'] for h in historial], ['UTD_DEMO', 'CAJA_DEMO', 'UTD_DEMO', 'Solicitante'])

    def test_recibos_correlativos(self):
        recibos = []
        for i in range(2):
            r = self.registrado(voucher=f'R{i}234')
            recibos.append(self.estado(r['id'], 'PAGADO', 'CAJA_DEMO').json()['numeroRecibo'])
        self.assertEqual([x[5:] for x in recibos], ['0000001', '0000002'])

    def test_pago_sin_voucher_o_sin_adjuntos(self):
        r = self.registrado()
        self.assertEqual(self.estado(r['id'], 'PAGADO', 'CAJA_DEMO').status_code, 409)
        s = self.registrado(voucher='S1234', archivos=[])
        self.assertEqual(self.estado(s['id'], 'PAGADO', 'CAJA_DEMO').json()['status'], 'PAGADO SIN ADJUNTO')

    def test_observar_y_anular_exigen_motivo(self):
        r = self.registrado()
        self.estado(r['id'], 'EN PROCESO', 'UTD_DEMO')
        res = self.estado(r['id'], 'OBSERVADO', 'UTD_DEMO')
        self.assertEqual(res.status_code, 400)
        self.assertIn('motivo', res.json()['error'])
        self.assertEqual(self.estado(r['id'], 'OBSERVADO', 'UTD_DEMO', observacion='x' * 501).status_code, 400)
        self.assertEqual(self.estado(r['id'], 'ANULADO', 'UTD_DEMO', observacion='Duplicado').json()['status'], 'ANULADO')

    def test_tramite_gratuito_se_cierra_sin_pago(self):
        r = self.registrado(codigo=GRATUITO)
        self.estado(r['id'], 'EN PROCESO', 'UTD_DEMO')
        self.assertEqual(self.estado(r['id'], 'CERRADO', 'UTD_DEMO').json()['status'], 'CERRADO')

    def test_rechaza_si_otro_operador_ya_lo_cambio(self):
        r = self.registrado()
        self.estado(r['id'], 'EN PROCESO', 'UTD_DEMO')
        res = self.estado(r['id'], 'ANULADO', 'ADMIN', observacion='x', estadoEsperado='SOLICITADO')
        self.assertEqual(res.status_code, 409)
        self.assertIn('Otra persona', res.json()['error'])

    def test_levantar_la_observacion_conserva_el_pago(self):
        r = self.registrado(voucher='L1234')
        self.estado(r['id'], 'PAGADO', 'CAJA_DEMO')
        self.estado(r['id'], 'OBSERVADO', 'UTD_DEMO', observacion='Revisar firma')
        res = self.estado(r['id'], 'EN PROCESO', 'UTD_DEMO').json()
        self.assertEqual(res['status'], 'PAGADO')

    def test_estado_invalido_o_expediente_inexistente(self):
        self.assertEqual(self.estado('NOEXISTE', 'EN PROCESO').status_code, 404)
        self.assertEqual(self.estado('NOEXISTE', 'VOLADO').status_code, 400)


class Estadisticas(Base):
    def test_totales_por_estado_y_oficina(self):
        r = self.registrado()
        self.registrado(codigo=GRATUITO)
        self.estado(r['id'], 'EN PROCESO', 'UTD_DEMO')
        res = self.client.get('/api/dashboard/stats', **self.auth()).json()
        self.assertEqual((res['total'], res['solicitado'], res['enProceso']), (2, 1, 1))
        self.assertEqual(sum(o['total'] for o in res['porOficina']), 2)
        self.assertEqual(SolicitudTramite.objects.count(), 2)

    def test_series_del_panel(self):
        r = self.registrado(voucher='S1234')
        self.estado(r['id'], 'EN PROCESO', 'UTD_DEMO')
        res = self.client.get('/api/dashboard/stats', **self.auth()).json()
        self.assertEqual(len(res['semanas']), 12)
        self.assertEqual(res['semanas'][-1]['ingresados'], 1)  # se registró hoy
        self.assertEqual(sum(d['total'] for d in res['actividad']), 1)
        self.assertEqual(res['actividad'][-1]['total'], 1)
        self.assertEqual(len(res['tendencias']['ingresados']), 14)
        self.assertEqual(res['tendencias']['ingresados'][-1], 1)
        self.assertEqual(res['topTramites'][0]['total'], 1)
        self.assertEqual(res['tasaResolucion'], 0)
        self.assertIsNone(res['diasPromedioCierre'])
        self.assertEqual(res['recaudado']['total'], 0)  # el pago aún no está validado
