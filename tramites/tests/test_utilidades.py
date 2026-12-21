"""Validaciones, plazos, códigos y correo (pruebas UNITARIAS)."""
from datetime import date, datetime
from unittest import mock

from django.test import SimpleTestCase

from tramites.reportes.csv import seguro
from tramites.servicios.solicitudes import codigo_publico, validar_nombre
from tramites.utils.correo import EnviadorBrevo, separar_remitente
from tramites.utils.errores import ErrorApp
from tramites.utils.validacion import validar_fecha, validar_monto
from tramites.utils.vigencia import calcular_vigencia


class Vigencia(SimpleTestCase):
    def test_tres_dias_habiles_desde_el_dia_siguiente(self):
        inicio, fin = calcular_vigencia(datetime(2026, 12, 4, 10), set())  # viernes
        self.assertEqual(inicio.date(), date(2026, 12, 7))
        self.assertEqual(fin, datetime(2026, 12, 9, 23, 59, 59))

    def test_salta_feriados(self):
        inicio, fin = calcular_vigencia(datetime(2026, 12, 7, 10), {date(2026, 12, 8), date(2026, 12, 9)})
        self.assertEqual(inicio.date(), date(2026, 12, 10))
        self.assertEqual(fin.date(), date(2026, 12, 14))


class Validaciones(SimpleTestCase):
    def test_monto(self):
        self.assertEqual(str(validar_monto('15.5')), '15.50')
        for malo in ('-1', '1.234', 'abc', '1000000', ''):
            with self.assertRaises(ErrorApp):
                validar_monto(malo)

    def test_fecha_que_existe(self):
        self.assertEqual(validar_fecha('2026-02-28', 'F'), '2026-02-28')
        self.assertIsNone(validar_fecha('', 'F'))
        with self.assertRaises(ErrorApp):
            validar_fecha('2026-02-30', 'F')

    def test_nombres_con_tildes_y_apostrofos(self):
        self.assertEqual(validar_nombre("María D'Ángelo", 'N'), "María D'Ángelo")
        for malo in ('<script>', 'Ana1', '-Ana'):
            with self.assertRaises(ErrorApp):
                validar_nombre(malo, 'N')


class Codigos(SimpleTestCase):
    def test_codigo_publico_de_seis_caracteres_sin_repetir(self):
        codigos = {codigo_publico(i) for i in range(1, 5000)}
        self.assertEqual(len(codigos), 4999)
        self.assertTrue(all(len(c) == 6 for c in codigos))


class Csv(SimpleTestCase):
    def test_neutraliza_formulas(self):
        self.assertEqual(seguro('=HYPERLINK("x")'), '\'=HYPERLINK("x")')
        self.assertEqual(seguro('Ana'), 'Ana')


class Correo(SimpleTestCase):
    def test_separa_el_remitente(self):
        self.assertEqual(separar_remitente('"TUPA, Cusco" <a@example.com>'), {'name': 'TUPA, Cusco', 'email': 'a@example.com'})
        self.assertEqual(separar_remitente('a@example.com'), {'email': 'a@example.com'})

    def test_brevo_envia_con_la_clave_en_la_cabecera(self):
        enviador = EnviadorBrevo({'brevo_api_key': 'clave', 'remitente': 'TUPA <t@example.com>'})
        with mock.patch('tramites.utils.correo.requests.post') as post:
            post.return_value.ok = True
            enviador.enviar('ana@example.com', 'Asunto', 'Texto ñandú')
        _, opciones = post.call_args
        self.assertEqual(opciones['headers']['api-key'], 'clave')
        self.assertEqual(opciones['json']['to'], [{'email': 'ana@example.com'}])

    def test_un_rechazo_de_brevo_se_informa(self):
        enviador = EnviadorBrevo({'brevo_api_key': 'clave', 'remitente': 't@example.com'})
        with mock.patch('tramites.utils.correo.requests.post') as post:
            post.return_value.ok, post.return_value.status_code = False, 401
            post.return_value.json.return_value = {'message': 'Key not found'}
            with self.assertRaisesMessage(RuntimeError, 'Brevo respondió 401: Key not found'):
                enviador.enviar('a@example.com', 'A', 'T')
