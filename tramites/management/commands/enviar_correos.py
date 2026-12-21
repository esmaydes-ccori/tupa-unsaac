"""Envía los avisos pendientes de la cola. Sirve para programarlo como tarea periódica."""
from django.core.management.base import BaseCommand

from tramites.servicios.notificaciones import correo_configurado, procesar_pendientes


class Command(BaseCommand):
    help = 'Envía los correos pendientes (reintentos incluidos).'

    def handle(self, *args, **opciones):
        if not correo_configurado():
            self.stdout.write('El correo no está configurado (BREVO_API_KEY o SMTP_HOST).')
            return
        self.stdout.write(f'Avisos procesados: {procesar_pendientes()}.')
