/**
 * Autómata finito del expediente.
 *
 * Estados (Q), estado inicial (q0 = SOLICITADO), estados finales
 * (F = CERRADO, ANULADO) y función de transición (TRANSICIONES).
 * Toda transición que no figure aquí se rechaza.
 *
 * "PAGADO SIN ADJUNTO" viene del esquema oficial: el pago está validado, pero
 * el expediente no tiene documentos. No se elige a mano; lo asigna el sistema.
 */
const ESTADOS = Object.freeze({
  SOLICITADO: 'SOLICITADO',
  EN_PROCESO: 'EN PROCESO',
  PAGADO: 'PAGADO',
  PAGADO_SIN_ADJUNTO: 'PAGADO SIN ADJUNTO',
  CERRADO: 'CERRADO',
  ANULADO: 'ANULADO',
  OBSERVADO: 'OBSERVADO'
});

const ESTADO_INICIAL = ESTADOS.SOLICITADO;
const ESTADOS_FINALES = [ESTADOS.CERRADO, ESTADOS.ANULADO];

// Estados que una persona puede pedir desde el panel.
const ESTADOS_SOLICITABLES = [ESTADOS.EN_PROCESO, ESTADOS.PAGADO, ESTADOS.OBSERVADO, ESTADOS.CERRADO, ESTADOS.ANULADO];

const TRANSICIONES = Object.freeze({
  [ESTADOS.SOLICITADO]: [ESTADOS.EN_PROCESO, ESTADOS.PAGADO, ESTADOS.ANULADO],
  [ESTADOS.EN_PROCESO]: [ESTADOS.PAGADO, ESTADOS.OBSERVADO, ESTADOS.CERRADO, ESTADOS.ANULADO],
  [ESTADOS.PAGADO]: [ESTADOS.OBSERVADO, ESTADOS.CERRADO, ESTADOS.ANULADO],
  [ESTADOS.PAGADO_SIN_ADJUNTO]: [ESTADOS.OBSERVADO, ESTADOS.CERRADO, ESTADOS.ANULADO],
  // EN PROCESO representa aquí "levantar la observación": ver estadoTrasSubsanar.
  [ESTADOS.OBSERVADO]: [ESTADOS.EN_PROCESO, ESTADOS.ANULADO],
  [ESTADOS.CERRADO]: [],
  [ESTADOS.ANULADO]: []
});

/**
 * Destinos válidos desde un estado. El costo actúa como guarda: un trámite
 * gratuito no pasa por PAGADO, y uno con costo no se cierra sin pago.
 */
function transicionesDesde(estado, monto = 0) {
  const gratuito = Number(monto) === 0;
  return (TRANSICIONES[estado] || []).filter(destino => {
    if (destino === ESTADOS.PAGADO) return !gratuito;
    if (estado === ESTADOS.EN_PROCESO && destino === ESTADOS.CERRADO) return gratuito;
    return true;
  });
}

/**
 * Al subsanar, el expediente vuelve a revisión; si el pago ya estaba validado,
 * vuelve a su estado de pago para no perder esa validación.
 */
function estadoTrasSubsanar({ pagado, tieneArchivos }) {
  if (!pagado) return ESTADOS.EN_PROCESO;
  return tieneArchivos ? ESTADOS.PAGADO : ESTADOS.PAGADO_SIN_ADJUNTO;
}

module.exports = { estadoTrasSubsanar, ESTADOS, ESTADO_INICIAL, ESTADOS_FINALES, ESTADOS_SOLICITABLES, TRANSICIONES, transicionesDesde };
