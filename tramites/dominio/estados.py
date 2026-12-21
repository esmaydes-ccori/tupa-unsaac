"""Autómata finito del expediente.

Estados (Q), estado inicial (q0 = SOLICITADO), estados finales
(F = CERRADO, ANULADO) y función de transición (TRANSICIONES).
Toda transición que no figure aquí se rechaza.

"PAGADO SIN ADJUNTO" viene del esquema oficial: el pago está validado, pero
el expediente no tiene documentos. No se elige a mano; lo asigna el sistema.
"""
from decimal import Decimal


class ESTADOS:
    SOLICITADO = 'SOLICITADO'
    EN_PROCESO = 'EN PROCESO'
    PAGADO = 'PAGADO'
    PAGADO_SIN_ADJUNTO = 'PAGADO SIN ADJUNTO'
    CERRADO = 'CERRADO'
    ANULADO = 'ANULADO'
    OBSERVADO = 'OBSERVADO'

    @classmethod
    def todos(cls):
        return [cls.SOLICITADO, cls.EN_PROCESO, cls.PAGADO, cls.ANULADO, cls.CERRADO, cls.PAGADO_SIN_ADJUNTO, cls.OBSERVADO]


ESTADO_INICIAL = ESTADOS.SOLICITADO
ESTADOS_FINALES = (ESTADOS.CERRADO, ESTADOS.ANULADO)

# Estados que una persona puede pedir desde el panel.
ESTADOS_SOLICITABLES = (ESTADOS.EN_PROCESO, ESTADOS.PAGADO, ESTADOS.OBSERVADO, ESTADOS.CERRADO, ESTADOS.ANULADO)

TRANSICIONES = {
    ESTADOS.SOLICITADO: (ESTADOS.EN_PROCESO, ESTADOS.PAGADO, ESTADOS.ANULADO),
    ESTADOS.EN_PROCESO: (ESTADOS.PAGADO, ESTADOS.OBSERVADO, ESTADOS.CERRADO, ESTADOS.ANULADO),
    ESTADOS.PAGADO: (ESTADOS.OBSERVADO, ESTADOS.CERRADO, ESTADOS.ANULADO),
    ESTADOS.PAGADO_SIN_ADJUNTO: (ESTADOS.OBSERVADO, ESTADOS.CERRADO, ESTADOS.ANULADO),
    # EN PROCESO representa aquí "levantar la observación": ver estado_tras_subsanar.
    ESTADOS.OBSERVADO: (ESTADOS.EN_PROCESO, ESTADOS.ANULADO),
    ESTADOS.CERRADO: (),
    ESTADOS.ANULADO: (),
}


def transiciones_desde(estado, monto=0):
    """Destinos válidos desde un estado. El costo actúa como guarda: un trámite
    gratuito no pasa por PAGADO, y uno con costo no se cierra sin pago."""
    gratuito = Decimal(str(monto or 0)) == 0
    destinos = []
    for destino in TRANSICIONES.get(estado, ()):
        if destino == ESTADOS.PAGADO and gratuito:
            continue
        if estado == ESTADOS.EN_PROCESO and destino == ESTADOS.CERRADO and not gratuito:
            continue
        destinos.append(destino)
    return destinos


def estado_tras_subsanar(pagado, tiene_archivos=False):
    """Al subsanar, el expediente vuelve a revisión; si el pago ya estaba
    validado, vuelve a su estado de pago para no perder esa validación."""
    if not pagado:
        return ESTADOS.EN_PROCESO
    return ESTADOS.PAGADO if tiene_archivos else ESTADOS.PAGADO_SIN_ADJUNTO
