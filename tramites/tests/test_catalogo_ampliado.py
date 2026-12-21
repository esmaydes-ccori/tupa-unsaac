"""Categorías, plazos y ficha en PDF del catálogo (UNIDAD e INTEGRACIÓN)."""
from django.test import SimpleTestCase

from tramites.dominio.clasificacion import NOMBRES, categoria, plazo_dias

from .ayuda import CON_COSTO, Base


class Clasificacion(SimpleTestCase):
    def test_categorias(self):
        casos = {
            'Constancia de Estudios': 'constancias',
            'Constancia de No Ser Deudor a la Escuela de Posgrado': 'constancias',
            'Calificación de Expediente para Optar el Grado Académico de Bachiller': 'grados',
            'Matrícula Especial que no conlleva a la obtención de Título Profesional (*)': 'matricula',
            'Matrícula de Alumno con Traslado Externo': 'traslados',
            'Ads. Proceso de Admisión para estudios de Pregrado. CEPRU-UNSAAC': 'admision',
            'Subsidio por Enfermedad de Estudiante': 'personal',
            'Carné Universitario': 'servicios',
        }
        for nombre, esperada in casos.items():
            self.assertEqual(categoria(nombre), esperada, nombre)

    def test_plazo(self):
        self.assertEqual(plazo_dias('Procedimiento... Plazo de atención: 1 día hábil.'), 1)
        self.assertEqual(plazo_dias('Plazo de atención: 30 días hábiles. Notas'), 30)
        self.assertEqual(plazo_dias('el plazo de atención es de diez (10) días hábiles, sin embargo'), 10)
        self.assertEqual(plazo_dias('Plazo de atención: cinco días hábiles'), 5)
        self.assertIsNone(plazo_dias('Sin datos de plazo.'))


class CatalogoAmpliado(Base):
    def test_cada_tramite_trae_categoria_y_plazo(self):
        catalogo = self.client.get('/api/catalogo').json()['catalog']
        for t in catalogo:
            self.assertIn(t['categoria'], NOMBRES)
            self.assertEqual(t['categoriaNombre'], NOMBRES[t['categoria']])
            self.assertIsInstance(t['plazoDias'], int, t['codigo'])

    def test_ficha_pdf(self):
        res = self.client.get(f'/api/catalogo/{CON_COSTO}/ficha.pdf')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res['Content-Type'], 'application/pdf')
        self.assertTrue(res.content.startswith(b'%PDF'))
        self.assertEqual(self.client.get('/api/catalogo/NOEXISTE/ficha.pdf').status_code, 404)
