"""Cuentas del solicitante: RF-01 a RF-05, HU-01 (registro), HU-02 (inicio de sesión)
y HU-20 (recuperar la contraseña) del primer entregable."""
import re
import time

import jwt
from django.conf import settings
from django.core.cache import cache
from django.test import override_settings

from tramites.models import CuentaSolicitante, Notificacion, SolicitudTramite

from .ayuda import CON_COSTO, Base, pdf

CORREO = 'ana.quispe@unsaac.edu.pe'
CLAVE = 'clave2026'


class Cuentas(Base):
    def setUp(self):
        cache.clear()  # los límites por IP no deben pasar de una prueba a otra

    def post(self, url, cuerpo, token=None):
        extra = {'HTTP_AUTHORIZATION': f'Bearer {token}'} if token else {}
        return self.client.post(url, cuerpo, content_type='application/json', **extra)

    def crear(self, correo=CORREO, clave=CLAVE, **extra):
        datos = {'correo': correo, 'password': clave, 'dni': '45678912', 'nombres': 'Ana', 'apellidoPaterno': 'Quispe',
                 'apellidoMaterno': 'Mamani', 'codigoAlumno': '211048', 'telefono': '984111222', **extra}
        return self.post('/api/cuenta/registro', datos)

    def sesion(self, **extra):
        res = self.crear(**extra)
        self.assertEqual(res.status_code, 201, res.content)
        return res.json()['token']

    def registrar_con(self, token, **datos):
        cuerpo = {'procedureCode': CON_COSTO, 'tipoSolicitante': '1', 'files': [pdf()], **datos}
        return self.client.post('/api/solicitudes', cuerpo, HTTP_AUTHORIZATION=f'Bearer {token}')

    # ------------------------------------------------------------ registro (HU-01)

    def test_registro_con_correo_institucional(self):
        res = self.crear()
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()['cuenta']['dni'], '45678912')
        cuenta = CuentaSolicitante.objects.get(correo=CORREO)
        self.assertTrue(cuenta.contrasenia.startswith('$2'))  # se guarda cifrada con bcrypt
        self.assertNotIn(CLAVE, cuenta.contrasenia)

    def test_solo_acepta_correo_unsaac(self):
        res = self.crear(correo='ana@gmail.com')
        self.assertEqual(res.status_code, 400)
        self.assertIn('@unsaac.edu.pe', res.json()['error'])

    def test_no_repite_correo_ni_distingue_mayusculas(self):
        self.sesion()
        self.assertEqual(self.crear(correo='Ana.Quispe@UNSAAC.edu.pe').status_code, 409)

    def test_contrasena_segura(self):
        for clave in ('corta1', '12345678', 'solamenteletras'):
            self.assertEqual(self.crear(clave=clave).status_code, 400, clave)

    def test_valida_los_datos_personales(self):
        self.assertEqual(self.crear(dni='123').status_code, 400)
        self.assertEqual(self.crear(nombres='Ana<script>').status_code, 400)

    # ------------------------------------------------------------ inicio de sesión (HU-02)

    def test_inicia_sesion_y_consulta_su_perfil(self):
        self.sesion()
        res = self.post('/api/cuenta/login', {'correo': CORREO.upper(), 'password': CLAVE})
        self.assertEqual(res.status_code, 200)
        token = res.json()['token']
        yo = self.client.get('/api/cuenta/yo', HTTP_AUTHORIZATION=f'Bearer {token}')
        self.assertEqual(yo.json()['correo'], CORREO)
        self.assertIn('X-Token-Renovado', yo)

    def test_mismo_mensaje_si_el_correo_no_existe_o_la_clave_falla(self):
        self.sesion()
        mal_clave = self.post('/api/cuenta/login', {'correo': CORREO, 'password': 'otra12345'})
        sin_cuenta = self.post('/api/cuenta/login', {'correo': 'nadie@unsaac.edu.pe', 'password': CLAVE})
        self.assertEqual(mal_clave.status_code, 401)
        self.assertEqual(mal_clave.json(), sin_cuenta.json())

    def test_cuenta_desactivada_no_ingresa(self):
        token = self.sesion()
        CuentaSolicitante.objects.filter(correo=CORREO).update(activo=False)
        self.assertEqual(self.post('/api/cuenta/login', {'correo': CORREO, 'password': CLAVE}).status_code, 401)
        self.assertEqual(self.client.get('/api/cuenta/yo', HTTP_AUTHORIZATION=f'Bearer {token}').status_code, 401)

    def test_la_sesion_vence_tras_30_minutos_sin_uso(self):
        datos = jwt.decode(self.sesion(), settings.SECRET_KEY, algorithms=['HS256'])
        self.assertAlmostEqual(datos['exp'] - datos['ini'], settings.SESION_INACTIVIDAD_MIN * 60, delta=5)
        datos['exp'] = int(time.time()) - 1
        vencido = jwt.encode(datos, settings.SECRET_KEY, algorithm='HS256')
        self.assertEqual(self.client.get('/api/cuenta/yo', HTTP_AUTHORIZATION=f'Bearer {vencido}').status_code, 401)

    def test_tokens_del_estudiante_y_del_personal_no_se_mezclan(self):
        estudiante = self.sesion()
        self.assertEqual(self.client.get('/api/dashboard/stats', HTTP_AUTHORIZATION=f'Bearer {estudiante}').status_code, 401)
        self.assertEqual(self.client.get('/api/cuenta/yo', **self.auth()).status_code, 401)

    # ------------------------------------------------------------ perfil y contraseña (RF-05)

    def test_actualiza_su_perfil_pero_no_el_correo(self):
        token = self.sesion()
        res = self.client.put('/api/cuenta/yo', {'nombres': 'Ana María', 'correo': 'otro@unsaac.edu.pe'},
                              content_type='application/json', HTTP_AUTHORIZATION=f'Bearer {token}')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()['nombres'], 'Ana María')
        self.assertEqual(res.json()['correo'], CORREO)

    def test_cambiar_la_contrasena_cierra_las_otras_sesiones(self):
        token = self.sesion()
        self.assertEqual(self.post('/api/cuenta/clave', {'actual': 'mala12345', 'nueva': 'nueva2026'}, token).status_code, 400)
        res = self.post('/api/cuenta/clave', {'actual': CLAVE, 'nueva': 'nueva2026'}, token)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.client.get('/api/cuenta/yo', HTTP_AUTHORIZATION=f'Bearer {token}').status_code, 401)
        nuevo = res.json()['token']
        self.assertEqual(self.client.get('/api/cuenta/yo', HTTP_AUTHORIZATION=f'Bearer {nuevo}').status_code, 200)
        self.assertEqual(self.post('/api/cuenta/login', {'correo': CORREO, 'password': 'nueva2026'}).status_code, 200)

    # ------------------------------------------------------------ recuperación (HU-20)

    def enlace(self):
        aviso = Notificacion.objects.filter(destinatario=CORREO).latest('id')
        return re.search(r'#restablecer=([\w-]+)', aviso.mensaje).group(1)

    def test_recupera_la_contrasena_con_el_enlace(self):
        self.sesion()
        res = self.post('/api/cuenta/recuperar', {'correo': CORREO})
        self.assertEqual(res.status_code, 200)
        aviso = Notificacion.objects.get(destinatario=CORREO)
        self.assertIsNone(aviso.solicitud)
        token = self.enlace()
        cuenta = CuentaSolicitante.objects.get(correo=CORREO)
        self.assertNotEqual(cuenta.token_recuperacion, token)  # solo se guarda su huella
        self.assertEqual(self.post('/api/cuenta/restablecer', {'token': token, 'password': 'nueva2026'}).status_code, 200)
        self.assertEqual(self.post('/api/cuenta/login', {'correo': CORREO, 'password': 'nueva2026'}).status_code, 200)
        # El enlace sirve una sola vez.
        self.assertEqual(self.post('/api/cuenta/restablecer', {'token': token, 'password': 'otra2026a'}).status_code, 400)

    def test_no_revela_si_el_correo_tiene_cuenta(self):
        self.sesion()
        con = self.post('/api/cuenta/recuperar', {'correo': CORREO})
        sin = self.post('/api/cuenta/recuperar', {'correo': 'nadie@unsaac.edu.pe'})
        self.assertEqual((con.status_code, con.json()), (sin.status_code, sin.json()))
        self.assertFalse(Notificacion.objects.filter(destinatario='nadie@unsaac.edu.pe').exists())

    def test_el_enlace_vence(self):
        self.sesion()
        self.post('/api/cuenta/recuperar', {'correo': CORREO})
        token = self.enlace()
        CuentaSolicitante.objects.filter(correo=CORREO).update(token_vence='2020-01-01T00:00:00Z')
        self.assertEqual(self.post('/api/cuenta/restablecer', {'token': token, 'password': 'nueva2026'}).status_code, 400)

    def test_limita_los_correos_de_recuperacion(self):
        self.sesion()
        for _ in range(5):
            self.post('/api/cuenta/recuperar', {'correo': CORREO})
        self.assertEqual(Notificacion.objects.filter(destinatario=CORREO).count(), 3)

    # ------------------------------------------------------------ trámites con cuenta

    @override_settings(SOLICITUD_REQUIERE_CUENTA=True)
    def test_iniciar_tramite_exige_sesion(self):
        res = self.registrar()
        self.assertEqual(res.status_code, 401)
        self.assertEqual(SolicitudTramite.objects.count(), 0)
        configuracion = self.client.get('/api/cuenta/configuracion').json()
        self.assertTrue(configuracion['requiereCuenta'])

    @override_settings(SOLICITUD_REQUIERE_CUENTA=True)
    def test_el_tramite_usa_los_datos_de_la_cuenta_y_aparece_en_mis_tramites(self):
        token = self.sesion()
        res = self.registrar_con(token, dni='11111111', nombres='Otra Persona', apellidoPaterno='Falsa')
        self.assertEqual(res.status_code, 201, res.content)
        codigo = res.json()['id']
        s = SolicitudTramite.objects.select_related('solicitante', 'cuenta').get(codigo=codigo)
        self.assertEqual(s.solicitante.codigo, '45678912')  # no se puede registrar a nombre de otro DNI
        self.assertEqual(s.correo_contacto, CORREO)
        self.assertEqual(s.cuenta.correo, CORREO)
        mis = self.client.get('/api/cuenta/tramites', HTTP_AUTHORIZATION=f'Bearer {token}').json()['tramites']
        self.assertEqual([t['id'] for t in mis], [codigo])
        self.assertTrue(mis[0]['history'])
        # El seguimiento con código y DNI sigue libre.
        self.assertEqual(self.client.get('/api/solicitudes/rastreo', {'codigo': codigo, 'dni': '45678912'}).status_code, 200)

    def test_cada_cuenta_ve_solo_sus_tramites(self):
        ana = self.sesion()
        luis = self.sesion(correo='luis@unsaac.edu.pe')
        self.assertEqual(self.registrar_con(ana).status_code, 201)
        self.assertEqual(self.client.get('/api/cuenta/tramites', HTTP_AUTHORIZATION=f'Bearer {luis}').json()['tramites'], [])

    def test_mis_tramites_exige_sesion(self):
        self.assertEqual(self.client.get('/api/cuenta/tramites').status_code, 401)

    @override_settings(SOLICITUD_REQUIERE_CUENTA=False)
    def test_con_la_cuenta_opcional_se_registra_sin_sesion(self):
        self.assertEqual(self.registrar().status_code, 201)
