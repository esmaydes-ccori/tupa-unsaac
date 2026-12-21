"""Crea las cuentas ficticias del panel, una por perfil, o renueva su
contraseña. Las contraseñas se leen de .env: nunca se escriben en el código
ni en el README, y no se muestran en pantalla."""
import os

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from tramites.models import Login, Perfil, Usuario
from tramites.servicios.mantenimiento import cifrar

CUENTAS = [
    ('ADMIN', 'ADMINISTRADOR', 'SISTEMA', 'SEED_ADMIN_PASSWORD'),
    ('UTD_DEMO', 'OPERADOR UTD', 'UTD', 'SEED_DEMO_PASSWORD'),
    ('CAJA_DEMO', 'USUARIO DE RECAUDACION', 'CAJA', 'SEED_DEMO_PASSWORD'),
    ('TESOR_DEMO', 'COORDINADOR DE TESORERIA', 'TESORERIA', 'SEED_DEMO_PASSWORD'),
    ('OTI_DEMO', 'OPERADOR DE OTI', 'OTI', 'SEED_DEMO_PASSWORD'),
]


def leer_clave(variable):
    clave = os.environ.get(variable, '')
    if len(clave) < 8:
        raise CommandError(f'Define {variable} en tu archivo .env con 8 caracteres o más.')
    return clave


class Command(BaseCommand):
    help = 'Crea las cuentas de demostración del panel (una por perfil).'

    def handle(self, *args, **opciones):
        claves = {v: leer_clave(v) for v in {c[3] for c in CUENTAS}}
        for usuario, perfil, apellido, variable in CUENTAS:
            perfil_obj = Perfil.objects.filter(descripcion=perfil).first()
            if not perfil_obj:
                raise CommandError(f'No existe el perfil {perfil}.')
            Usuario.objects.get_or_create(id=usuario, defaults={'nombres': 'CUENTA', 'paterno': apellido})
            Login.objects.update_or_create(login=usuario, defaults={'usuario_id': usuario, 'perfil': perfil_obj,
                                                                    'contrasenia': cifrar(claves[variable])},
                                           create_defaults={'usuario_id': usuario, 'perfil': perfil_obj, 'fecha_inicio': timezone.now(),
                                                            'contrasenia': cifrar(claves[variable])})
            self.stdout.write(f'Cuenta {usuario} lista (contraseña de {variable}).')
