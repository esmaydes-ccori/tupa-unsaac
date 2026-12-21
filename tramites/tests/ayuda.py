"""Datos y utilidades comunes a las pruebas."""
import json
import random
from pathlib import Path

from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase

from tramites.models import Login, Perfil, Usuario
from tramites.servicios.mantenimiento import cifrar

PDF = (Path(__file__).parent / 'documento-prueba.pdf').read_bytes()
CLAVE = 'Prueba123'
CUENTAS = {'ADMIN': 'ADMINISTRADOR', 'UTD_DEMO': 'OPERADOR UTD', 'CAJA_DEMO': 'USUARIO DE RECAUDACION',
           'TESOR_DEMO': 'COORDINADOR DE TESORERIA', 'OTI_DEMO': 'OPERADOR DE OTI'}
# Un trámite con costo y otro gratuito del catálogo oficial.
CON_COSTO = 'SE510018CA'
GRATUITO = 'PA510077C8'


def crear_cuentas():
    hash_clave = cifrar(CLAVE)
    for usuario, perfil in CUENTAS.items():
        Usuario.objects.create(id=usuario, nombres='CUENTA', paterno=usuario)
        Login.objects.create(login=usuario, usuario_id=usuario, perfil=Perfil.objects.get(descripcion=perfil), contrasenia=hash_clave)


def pdf(nombre='documento.pdf', contenido=PDF, tipo='application/pdf'):
    return SimpleUploadedFile(nombre, contenido, content_type=tipo)


def dni():
    return f'7{random.randrange(10**6, 10**7):07d}'


class Base(TestCase):
    """Base con el catálogo oficial y una cuenta por perfil."""

    @classmethod
    def setUpTestData(cls):
        call_command('cargar_catalogo', verbosity=0, stdout=open('/dev/null', 'w'))
        crear_cuentas()

    def token(self, usuario='ADMIN', clave=CLAVE):
        res = self.client.post('/api/auth/login', {'clogin': usuario, 'password': clave}, content_type='application/json')
        self.assertEqual(res.status_code, 200, res.content)
        return res.json()['token']

    def auth(self, usuario='ADMIN'):
        return {'HTTP_AUTHORIZATION': f'Bearer {self.token(usuario)}'}

    def registrar(self, codigo=CON_COSTO, archivos=None, **datos):
        cuerpo = {'procedureCode': codigo, 'dni': datos.pop('dni', None) or dni(), 'nombres': 'Luz Marina', 'apellidoPaterno': 'Ccahuana',
                  'apellidoMaterno': 'Huillca', 'correo': 'luz@example.com', 'telefono': '987654321', 'tipoSolicitante': '1', **datos}
        if archivos is None:
            archivos = [pdf()]
        cuerpo['files'] = archivos
        return self.client.post('/api/solicitudes', cuerpo)

    def registrado(self, **datos):
        res = self.registrar(**datos)
        self.assertEqual(res.status_code, 201, res.content)
        return res.json()

    def json(self, metodo, url, cuerpo=None, usuario='ADMIN'):
        return getattr(self.client, metodo)(url, json.dumps(cuerpo or {}), content_type='application/json', **self.auth(usuario))

    def estado(self, codigo, estado, usuario='ADMIN', **extra):
        return self.json('patch', f'/api/solicitudes/{codigo}/estado', {'estado': estado, **extra}, usuario)
