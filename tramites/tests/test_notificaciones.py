"""Cola de correos (INTEGRACIÓN, sin salir a Internet)."""
from unittest import mock

from django.test import override_settings

from tramites.models import Notificacion
from tramites.servicios import notificaciones

from .ayuda import Base

CORREO = {'brevo_api_key': 'clave-de-prueba', 'host': '', 'puerto': 587, 'usuario': '', 'clave': '',
          'remitente': 'TUPA <tupa@example.com>', 'url_publica': 'https://tupa.example.com'}


class SinCorreo(Base):
    def test_queda_registrada_como_omitida(self):
        self.registrado()
        aviso = Notificacion.objects.get()
        self.assertEqual((aviso.estado, aviso.error), ('OMITIDA', 'El servidor de correo no estaba configurado.'))
        self.assertNotIn('Luz', aviso.mensaje)

    def test_sin_correo_no_se_encola(self):
        self.registrado(correo='')
        self.assertFalse(Notificacion.objects.exists())

    def test_reenviar_exige_correo_configurado(self):
        self.registrado()
        res = self.json('post', f'/api/mantenimiento/notificaciones/{Notificacion.objects.get().id}/reenviar')
        self.assertEqual(res.status_code, 409)


@override_settings(CORREO=CORREO)
class ConCorreo(Base):
    def enviar(self, ok=True):
        with mock.patch('tramites.utils.correo.requests.post') as post:
            post.return_value.ok = ok
            post.return_value.status_code = 200 if ok else 500
            post.return_value.json.return_value = {'message': 'caído'}
            notificaciones.procesar_pendientes()
        return post

    def test_envia_los_pendientes(self):
        r = self.registrado()
        post = self.enviar()
        aviso = Notificacion.objects.get()
        self.assertEqual(aviso.estado, 'ENVIADA')
        cuerpo = post.call_args.kwargs['json']
        self.assertEqual(cuerpo['subject'], f"[TUPA UNSAAC] Expediente {r['id']}: SOLICITADO")
        self.assertIn('https://tupa.example.com', cuerpo['textContent'])

    def test_reintenta_y_luego_marca_fallida(self):
        self.registrado()
        for intento in range(1, 6):
            Notificacion.objects.update(proximo_intento=Notificacion.objects.get().fecha)
            self.enviar(ok=False)
            aviso = Notificacion.objects.get()
            self.assertEqual(aviso.intentos, intento)
        self.assertEqual((aviso.estado, aviso.error), ('FALLIDA', 'Brevo respondió 500: caído'))
        with mock.patch('tramites.utils.correo.requests.post') as post:
            post.return_value.ok = True
            res = self.json('post', f'/api/mantenimiento/notificaciones/{aviso.id}/reenviar').json()
        self.assertEqual(res['estado'], 'ENVIADA')

    def test_limita_los_registros_por_correo(self):
        for _ in range(6):
            self.registrado(correo='mismo@example.com')
        self.assertEqual(Notificacion.objects.filter(estado='OMITIDA').count(), 1)

    def test_lista_paginada_para_el_administrador(self):
        self.registrado()
        res = self.client.get('/api/mantenimiento/notificaciones', **self.auth()).json()
        self.assertTrue(res['configurado'])
        self.assertEqual(res['registros'][0]['estadoTramite'], 'SOLICITADO')
