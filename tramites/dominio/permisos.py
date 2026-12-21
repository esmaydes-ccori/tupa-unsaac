"""Matriz de permisos por perfil (tabla tperfil). Punto único donde se decide
quién puede hacer qué; las vistas y los servicios la consultan."""
import unicodedata

from .estados import ESTADOS


class PERFILES:
    ADMINISTRADOR = 'ADMINISTRADOR'
    OPERADOR_UTD = 'OPERADOR UTD'
    TESORERIA = 'COORDINADOR DE TESORERIA'
    RECAUDACION = 'USUARIO DE RECAUDACION'
    OTI = 'OPERADOR DE OTI'


P = PERFILES
PERMISOS = {
    'VER_BANDEJA': (P.ADMINISTRADOR, P.OPERADOR_UTD, P.TESORERIA, P.RECAUDACION, P.OTI),
    'VER_ARCHIVOS': (P.ADMINISTRADOR, P.OPERADOR_UTD, P.TESORERIA, P.RECAUDACION),
    'CAMBIAR_ESTADO': (P.ADMINISTRADOR, P.OPERADOR_UTD, P.TESORERIA, P.RECAUDACION),
    'VER_ESTADISTICAS': (P.ADMINISTRADOR, P.OPERADOR_UTD, P.TESORERIA),
    'EXPORTAR_REPORTES': (P.ADMINISTRADOR, P.TESORERIA),
    'MANTENIMIENTO': (P.ADMINISTRADOR,),
}

ESTADOS_POR_PERFIL = {
    P.ADMINISTRADOR: (ESTADOS.EN_PROCESO, ESTADOS.PAGADO, ESTADOS.OBSERVADO, ESTADOS.CERRADO, ESTADOS.ANULADO),
    P.OPERADOR_UTD: (ESTADOS.EN_PROCESO, ESTADOS.OBSERVADO, ESTADOS.CERRADO, ESTADOS.ANULADO),
    P.TESORERIA: (ESTADOS.PAGADO,),
    P.RECAUDACION: (ESTADOS.PAGADO,),
}


def normalizar_perfil(perfil):
    """El esquema oficial no es uniforme con tildes y mayúsculas."""
    texto = unicodedata.normalize('NFD', str(perfil or ''))
    return ''.join(c for c in texto if not unicodedata.combining(c)).strip().upper()


def tiene_permiso(perfil, permiso):
    return normalizar_perfil(perfil) in PERMISOS.get(permiso, ())


def puede_asignar_estado(perfil, estado):
    return estado in ESTADOS_POR_PERFIL.get(normalizar_perfil(perfil), ())


def permisos_de(perfil):
    return [p for p in PERMISOS if tiene_permiso(perfil, p)]
