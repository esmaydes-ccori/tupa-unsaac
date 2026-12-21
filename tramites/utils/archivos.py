"""Recepción de adjuntos: tipo, tamaño y contenido real. El contenido se guarda
en la base de datos (tabla tsolicitudarchivo)."""
import os
import secrets
import time
from pathlib import Path

from django.conf import settings

from .errores import ErrorApp

FIRMAS = [
    ('application/pdf', ('.pdf',), b'%PDF-'),
    ('image/png', ('.png',), bytes([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])),
    ('image/jpeg', ('.jpg', '.jpeg'), bytes([0xFF, 0xD8, 0xFF])),
]
EXTENSIONES = {'.pdf', '.jpg', '.jpeg', '.png'}
MIMES = {'application/pdf', 'image/jpeg', 'image/png'}


def carpeta():
    """Carpeta de adjuntos antiguos guardados en disco (solo lectura)."""
    return Path(settings.UPLOAD_DIR)


def recibir(request, maximo):
    """Valida los archivos del formulario y devuelve sus registros, con el
    contenido listo para guardarse en la base y un nombre interno aleatorio."""
    archivos = request.FILES.getlist('files')
    if len(archivos) > maximo or len(request.FILES) > 1 or any(k != 'files' for k in request.FILES):
        raise ErrorApp(400, 'Se excedió el número máximo de archivos permitidos.')
    limite = settings.MAX_UPLOAD_MB * 1024 * 1024
    for archivo in archivos:
        extension = os.path.splitext(archivo.name)[1].lower()
        if extension not in EXTENSIONES or archivo.content_type not in MIMES:
            raise ErrorApp(400, 'Solo se permiten archivos PDF, JPG o PNG.')
        if archivo.size > limite:
            raise ErrorApp(400, f'El archivo supera el tamaño máximo permitido ({settings.MAX_UPLOAD_MB} MB).')

    registros = []
    for archivo in archivos:
        extension = os.path.splitext(archivo.name)[1].lower()
        contenido = b''.join(archivo.chunks())
        tipo = next((f for f in FIRMAS if contenido.startswith(f[2])), None)
        if not tipo or extension not in tipo[1]:
            raise ErrorApp(400, f'El archivo "{archivo.name}" no es un PDF, JPG o PNG válido.')
        registros.append({'nombre_original': archivo.name[:255], 'archivo': f'{int(time.time() * 1000)}-{secrets.token_hex(16)}{extension}',
                          'mime': tipo[0], 'tamanio': len(contenido), 'contenido': contenido})
    return registros
