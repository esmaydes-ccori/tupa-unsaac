"""Sesión del panel: vence tras 30 minutos sin uso y se renueva al usarla (RNF-03)."""
import time

import jwt
from django.conf import settings

from .ayuda import Base


class SesionPorInactividad(Base):
    def datos(self, token):
        return jwt.decode(token, settings.SECRET_KEY, algorithms=['HS256'])

    def test_el_token_dura_30_minutos(self):
        datos = self.datos(self.token())
        self.assertAlmostEqual(datos['exp'] - datos['ini'], 30 * 60, delta=5)

    def test_cada_uso_renueva_la_sesion(self):
        token = self.token()
        ini = self.datos(token)['ini']
        res = self.client.get('/api/dashboard/stats', HTTP_AUTHORIZATION=f'Bearer {token}')
        self.assertEqual(res.status_code, 200)
        nuevo = self.datos(res['X-Token-Renovado'])
        self.assertEqual(nuevo['ini'], ini)
        self.assertGreaterEqual(nuevo['exp'], time.time() + 29 * 60)
        self.assertEqual(self.client.get('/api/dashboard/stats', HTTP_AUTHORIZATION=f"Bearer {res['X-Token-Renovado']}").status_code, 200)

    def test_tras_30_minutos_sin_uso_la_sesion_vence(self):
        datos = self.datos(self.token())
        datos.update(exp=int(time.time()) - 1)
        vencido = jwt.encode(datos, settings.SECRET_KEY, algorithm='HS256')
        res = self.client.get('/api/dashboard/stats', HTTP_AUTHORIZATION=f'Bearer {vencido}')
        self.assertEqual(res.status_code, 401)
        self.assertNotIn('X-Token-Renovado', res)

    def test_la_renovacion_no_pasa_del_limite_de_horas(self):
        datos = self.datos(self.token())
        datos['ini'] = int(time.time()) - settings.JWT_HORAS * 3600 + 60  # le queda 1 minuto
        casi = jwt.encode(datos, settings.SECRET_KEY, algorithm='HS256')
        res = self.client.get('/api/dashboard/stats', HTTP_AUTHORIZATION=f'Bearer {casi}')
        self.assertLessEqual(self.datos(res['X-Token-Renovado'])['exp'], datos['ini'] + settings.JWT_HORAS * 3600)

    def test_un_token_sin_inicio_no_vale(self):
        datos = self.datos(self.token())
        del datos['ini']
        viejo = jwt.encode(datos, settings.SECRET_KEY, algorithm='HS256')
        self.assertEqual(self.client.get('/api/dashboard/stats', HTTP_AUTHORIZATION=f'Bearer {viejo}').status_code, 401)

    def test_las_consultas_publicas_no_renuevan_nada(self):
        res = self.client.get('/api/catalogo')
        self.assertNotIn('X-Token-Renovado', res)
