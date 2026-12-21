"""Datos ficticios de demostración (INTEGRACIÓN)."""
from datetime import datetime
from io import StringIO

from django.core.management import call_command

from tramites.demo import generar
from tramites.models import Archivo, SolicitudTramite
from tramites.utils.archivos import carpeta

from .ayuda import Base


class Demo(Base):
    def test_es_reproducible_y_no_usa_datos_reales(self):
        tramites = [{'codigo': 'X1', 'denominacion': 'Uno', 'monto': 10.0}, {'codigo': 'X2', 'denominacion': 'Dos', 'monto': 0.0}]
        ahora = datetime(2026, 12, 15, 10)
        a, b = generar(tramites, set(), ahora, cantidad=40), generar(tramites, set(), ahora, cantidad=40)
        self.assertEqual([e['estado'] for e in a], [e['estado'] for e in b])
        self.assertTrue(all(e['persona']['dni'].startswith('990') for e in a))
        self.assertTrue(all(h['fecha'] <= ahora for e in a for h in e['historial']))

    def test_carga_una_sola_vez(self):
        salida = StringIO()
        call_command('crear_demo', stdout=salida)
        self.assertIn('320 expedientes', salida.getvalue())
        self.assertEqual(SolicitudTramite.objects.count(), 320)
        self.assertTrue(self.client.get('/api/demostracion').json()['demostracion'])
        self.assertTrue((carpeta() / Archivo.objects.first().archivo).is_file())
        call_command('crear_demo', stdout=salida)
        self.assertEqual(SolicitudTramite.objects.count(), 320)
