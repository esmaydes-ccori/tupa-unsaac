"""Autómata de estados y matriz de permisos (pruebas UNITARIAS)."""
from django.test import SimpleTestCase

from tramites.dominio.estados import ESTADOS, ESTADOS_FINALES, TRANSICIONES, estado_tras_subsanar, transiciones_desde
from tramites.dominio.permisos import PERMISOS, normalizar_perfil, permisos_de, puede_asignar_estado, tiene_permiso

E = ESTADOS


class Automata(SimpleTestCase):
    def test_los_estados_finales_no_tienen_salida(self):
        for estado in ESTADOS_FINALES:
            self.assertEqual(transiciones_desde(estado, 10), [])

    def test_todos_los_destinos_son_estados_conocidos(self):
        for destinos in TRANSICIONES.values():
            self.assertTrue(set(destinos) <= set(E.todos()))

    def test_un_tramite_gratuito_no_pasa_por_pagado(self):
        self.assertNotIn(E.PAGADO, transiciones_desde(E.SOLICITADO, 0))
        self.assertIn(E.CERRADO, transiciones_desde(E.EN_PROCESO, 0))

    def test_un_tramite_con_costo_no_se_cierra_sin_pago(self):
        self.assertNotIn(E.CERRADO, transiciones_desde(E.EN_PROCESO, 12.6))
        self.assertIn(E.PAGADO, transiciones_desde(E.EN_PROCESO, 12.6))
        self.assertIn(E.CERRADO, transiciones_desde(E.PAGADO, 12.6))

    def test_observado_solo_vuelve_a_revision_o_se_anula(self):
        self.assertEqual(transiciones_desde(E.OBSERVADO, 5), [E.EN_PROCESO, E.ANULADO])

    def test_al_subsanar_se_conserva_el_pago_validado(self):
        self.assertEqual(estado_tras_subsanar(False), E.EN_PROCESO)
        self.assertEqual(estado_tras_subsanar(True, True), E.PAGADO)
        self.assertEqual(estado_tras_subsanar(True, False), E.PAGADO_SIN_ADJUNTO)


class Permisos(SimpleTestCase):
    def test_normaliza_tildes_y_mayusculas(self):
        self.assertEqual(normalizar_perfil(' Coordinador de Tesorería '), 'COORDINADOR DE TESORERIA')

    def test_solo_el_administrador_hace_mantenimiento(self):
        self.assertEqual(PERMISOS['MANTENIMIENTO'], ('ADMINISTRADOR',))
        self.assertFalse(tiene_permiso('OPERADOR UTD', 'MANTENIMIENTO'))

    def test_oti_solo_consulta_la_bandeja(self):
        self.assertEqual(permisos_de('OPERADOR DE OTI'), ['VER_BANDEJA'])

    def test_caja_solo_valida_pagos(self):
        self.assertTrue(puede_asignar_estado('USUARIO DE RECAUDACION', E.PAGADO))
        self.assertFalse(puede_asignar_estado('USUARIO DE RECAUDACION', E.CERRADO))
        self.assertFalse(puede_asignar_estado('OPERADOR UTD', E.PAGADO))

    def test_un_perfil_desconocido_no_tiene_permisos(self):
        self.assertEqual(permisos_de('INVITADO'), [])
