import re
from datetime import date
from decimal import Decimal

from .errores import ErrorApp


def texto(valor):
    if isinstance(valor, bool) or not isinstance(valor, (str, int, float, Decimal)):
        return ''
    return str(valor).strip()


def validar_texto(valor, etiqueta, maximo, obligatorio=True):
    """Texto libre con longitud máxima."""
    limpio = re.sub(r'\s+', ' ', texto(valor))
    if not limpio and obligatorio:
        raise ErrorApp(400, f'{etiqueta}: dato obligatorio.')
    if len(limpio) > maximo:
        raise ErrorApp(400, f'{etiqueta}: máximo {maximo} caracteres.')
    return limpio


def validar_booleano(valor, etiqueta):
    if not isinstance(valor, bool):
        raise ErrorApp(400, f'{etiqueta}: debe ser verdadero o falso.')
    return valor


def validar_monto(valor):
    limpio = texto(valor)
    if not re.fullmatch(r'\d{1,6}(\.\d{1,2})?', limpio):
        raise ErrorApp(400, 'Monto: escribe un número de 0 a 999999.99, con dos decimales como máximo.')
    return Decimal(limpio).quantize(Decimal('0.01'))


def validar_fecha(valor, etiqueta):
    """Fecha AAAA-MM-DD que exista en el calendario."""
    limpio = texto(valor)
    if not limpio:
        return None
    try:
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', limpio):
            raise ValueError
        date.fromisoformat(limpio)
    except ValueError as error:
        raise ErrorApp(400, f'{etiqueta}: la fecha no es válida.') from error
    return limpio


CORREO = re.compile(r'[^\s@<>"\']+@[^\s@<>"\']+\.[^\s@<>"\']+')


def es_correo(valor):
    return bool(CORREO.fullmatch(valor))
