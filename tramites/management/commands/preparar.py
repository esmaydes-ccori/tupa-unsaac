"""Deja lista una base nueva: tablas, catálogo y, si se piden, cuentas y demostración."""
from django.core.management import call_command
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = 'Crea las tablas, carga el catálogo y, opcionalmente, las cuentas y la demostración.'

    def add_arguments(self, parser):
        parser.add_argument('--cuentas', action='store_true', help='Crea las cuentas del panel con las claves de .env.')
        parser.add_argument('--demo', action='store_true', help='Carga 320 expedientes ficticios si la base no tiene ninguno.')

    def handle(self, *args, **opciones):
        call_command('migrate', interactive=False, verbosity=0)
        self.stdout.write('Tablas al día.')
        call_command('cargar_catalogo')
        if opciones['cuentas']:
            call_command('crear_cuentas')
        if opciones['demo']:
            call_command('crear_demo')
