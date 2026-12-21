"""Espera a que PostgreSQL acepte conexiones. Si no lo logra en 2 minutos, explica por qué."""
import time

from django.core.management.base import BaseCommand, CommandError
from django.db import connection
from django.db.utils import OperationalError


class Command(BaseCommand):
    help = 'Espera a que la base de datos esté disponible.'

    def handle(self, *args, **opciones):
        self.stdout.write('Esperando a PostgreSQL...')
        for intento in range(60):
            try:
                connection.ensure_connection()
                return
            except OperationalError as error:
                texto = str(error)
                if 'password authentication failed' in texto or intento == 59:
                    raise CommandError(f'No se pudo conectar a PostgreSQL. Revisa DB_HOST, DB_PORT, DB_USER y DB_PASSWORD. ({texto.strip()[:200]})')
                time.sleep(2)
