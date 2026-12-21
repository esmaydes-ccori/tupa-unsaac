"""Clasifica los trámites del TUPA en categorías y lee el plazo de atención.

El TUPA de la UNSAAC no trae una categoría por trámite y el plazo viene
dentro de la descripción («Plazo de atención: 5 días hábiles»), así que se
derivan aquí para los filtros del catálogo, el inicio y el asistente.
"""
import re
import unicodedata

CATEGORIAS = [
    ('admision', 'Admisión', 'fa-door-open'),
    ('constancias', 'Constancias y certificados', 'fa-file-lines'),
    ('matricula', 'Matrícula y estudios', 'fa-book'),
    ('traslados', 'Traslados y convalidaciones', 'fa-right-left'),
    ('personal', 'Personal y pensiones', 'fa-people-group'),
    ('servicios', 'Servicios y otros', 'fa-circle-info'),
    ('grados', 'Grados y títulos', 'fa-graduation-cap'),
]
NOMBRES = {c[0]: c[1] for c in CATEGORIAS}

# El orden importa: se usa la primera regla que coincide.
REGLAS = [
    ('admision', r'admision|^ads\.|residentado medico: inscripcion'),
    ('personal', r'subsidio|pensionari|cese por|renuncia'),
    ('traslados', r'traslado|convalidacion|homologacion|revalida'),
    ('constancias', r'constancia|certificad|certificacion|acta |duplicado de (constancia|acta)|copia visada|carta de presentacion'),
    ('matricula', r'matricula|reinicio|reserva|cursos dirigidos|ensenanza|silabos|subsanacion de asignaturas|ficha de seguimiento|mensualidad'),
    ('grados', r'\bgrado|titulo|tesis|diploma|bachiller|dictamen|dictaminador|sustentacion|juramentacion|asesor'),
]

NUMEROS = {'un': 1, 'uno': 1, 'dos': 2, 'tres': 3, 'cuatro': 4, 'cinco': 5, 'seis': 6, 'siete': 7,
           'ocho': 8, 'nueve': 9, 'diez': 10, 'quince': 15, 'veinte': 20, 'treinta': 30}


def normalizar(texto):
    texto = unicodedata.normalize('NFD', (texto or '').lower())
    return ''.join(c for c in texto if unicodedata.category(c) != 'Mn')


def categoria(denominacion):
    nombre = normalizar(denominacion)
    for clave, patron in REGLAS:
        if re.search(patron, nombre):
            return clave
    return 'servicios'


def plazo_dias(descripcion):
    """Días hábiles de atención, o None si la descripción no lo indica."""
    m = re.search(r'plazo de atencion:?\s*(?:es de\s*)?([^.;]{0,40})', normalizar(descripcion))
    if not m:
        return None
    tramo = m.group(1)
    numero = re.search(r'\d+', tramo)
    if numero:
        return int(numero.group())
    palabra = re.match(r'([a-z]+)', tramo)
    return NUMEROS.get(palabra.group(1)) if palabra else None
