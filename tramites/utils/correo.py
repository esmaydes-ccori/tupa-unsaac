"""Formas de enviar un correo: por HTTPS con la API de Brevo o por SMTP."""
import re
import smtplib
from email.message import EmailMessage

import requests

BREVO_URL = 'https://api.brevo.com/v3/smtp/email'


def separar_remitente(remitente):
    """Separa "Nombre <correo@dominio>" en sus partes."""
    partes = re.fullmatch(r'\s*"?([^"<]*?)"?\s*<([^>]+)>\s*', remitente)
    if partes:
        datos = {'email': partes.group(2)}
        if partes.group(1):
            datos['name'] = partes.group(1)
        return datos
    return {'email': remitente.strip()}


class EnviadorBrevo:
    def __init__(self, config):
        self.config = config

    def enviar(self, para, asunto, texto):
        respuesta = requests.post(
            BREVO_URL,
            headers={'api-key': self.config['brevo_api_key'], 'accept': 'application/json'},
            json={'sender': separar_remitente(self.config['remitente']), 'to': [{'email': para}], 'subject': asunto, 'textContent': texto},
            timeout=15,
        )
        if not respuesta.ok:
            try:
                detalle = respuesta.json().get('message') or 'sin detalle'
            except ValueError:
                detalle = 'sin detalle'
            raise RuntimeError(f'Brevo respondió {respuesta.status_code}: {detalle}')

    def cerrar(self):
        pass


class EnviadorSmtp:
    def __init__(self, config):
        clase = smtplib.SMTP_SSL if config['puerto'] == 465 else smtplib.SMTP
        self.conexion = clase(config['host'], config['puerto'], timeout=20)
        if config['puerto'] != 465:
            self.conexion.ehlo()
            if self.conexion.has_extn('starttls'):
                self.conexion.starttls()
        if config['usuario']:
            self.conexion.login(config['usuario'], config['clave'])
        self.remitente = config['remitente']

    def enviar(self, para, asunto, texto):
        mensaje = EmailMessage()
        mensaje['From'] = self.remitente
        mensaje['To'] = para
        mensaje['Subject'] = asunto
        mensaje.set_content(texto)
        self.conexion.send_message(mensaje)

    def cerrar(self):
        try:
            self.conexion.quit()
        except smtplib.SMTPException:
            pass


def crear(config):
    return EnviadorBrevo(config) if config['brevo_api_key'] else EnviadorSmtp(config)
