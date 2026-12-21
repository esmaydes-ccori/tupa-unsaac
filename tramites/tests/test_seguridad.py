"""Cabeceras, rutas y límites de peticiones (INTEGRACIÓN)."""
from django.conf import settings
from django.core.cache import cache

from .ayuda import Base


class Seguridad(Base):
    def setUp(self):
        cache.clear()

    def test_cabeceras_de_seguridad(self):
        res = self.client.get('/api/salud')
        self.assertEqual(res.json(), {'estado': 'ok'})
        self.assertIn("frame-ancestors 'none'", res['Content-Security-Policy'])
        self.assertEqual(res['X-Content-Type-Options'], 'nosniff')
        self.assertEqual(res['X-Frame-Options'], 'DENY')

    def test_la_pagina_y_sus_rutas(self):
        self.assertEqual(self.client.get('/cualquier/ruta').status_code, 200)
        res = self.client.get('/api/no-existe')
        self.assertEqual((res.status_code, res.json()['error']), (404, 'Recurso no encontrado.'))
        self.assertEqual(self.client.get('/uploads/archivo.pdf').status_code, 404)
        self.assertEqual(self.client.delete('/api/catalogo').status_code, 404)

    def test_bloquea_tras_diez_intentos_fallidos(self):
        for _ in range(10):
            self.client.post('/api/auth/login', {'clogin': 'ADMIN', 'password': 'mala'}, content_type='application/json')
        res = self.client.post('/api/auth/login', {'clogin': 'ADMIN', 'password': 'mala'}, content_type='application/json')
        self.assertEqual(res.status_code, 429)
        self.assertIn('Espera 15 minutos', res.json()['error'])

    def test_los_inicios_correctos_no_cuentan(self):
        for _ in range(12):
            self.token()

    def test_json_mal_formado(self):
        res = self.client.post('/api/auth/login', '{malo', content_type='application/json')
        self.assertEqual(res.status_code, 400)

    def test_demostracion(self):
        self.assertEqual(self.client.get('/api/demostracion').json(), {'demostracion': False, 'maxArchivoMb': settings.MAX_UPLOAD_MB})
