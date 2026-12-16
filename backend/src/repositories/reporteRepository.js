const pool = require('../config/db');
const { construirFiltros, SQL_UNIDAD, SQL_MONTO } = require('./solicitudRepository');

// Un expediente anulado no cuenta como ingreso.
const SQL_BASE = `
  SELECT st.nidtsolicitudtramite AS id, st.cestado AS estado, st.dfecharegistro AS registro, st.dfechapago AS pago,
         ${SQL_MONTO} AS monto, ${SQL_UNIDAD} AS unidad,
         (SELECT d.ccodigo FROM tsolicitudtramitedetalle d WHERE d.nidtsolicitudtramite = st.nidtsolicitudtramite
           ORDER BY d.nidtsolicitudtramitedetalle LIMIT 1) AS codigo,
         (SELECT MIN(h.dfecha) FROM tsolicitudtramitehistorial h
           WHERE h.nidtsolicitudtramite = st.nidtsolicitudtramite AND h.cestado = 'CERRADO') AS cierre
  FROM tsolicitudtramite st
  INNER JOIN tsolicitante sol ON sol.ccodigosolicitante = st.ccodigosolicitante`;

const CONTEOS = `
  COUNT(*) AS total,
  COALESCE(SUM(estado = 'CERRADO'), 0) AS cerrados,
  COALESCE(SUM(pago IS NOT NULL AND estado <> 'ANULADO'), 0) AS pagos,
  COALESCE(SUM(IF(pago IS NOT NULL AND estado <> 'ANULADO', monto, 0)), 0) AS ingresos`;

/**
 * Tiempos en días. Si el pago es anterior al registro, el expediente se ingresó
 * al sistema después de atenderse: no mide una espera y se excluye.
 */
const TIEMPOS = `
  AVG(IF(pago >= registro, TIMESTAMPDIFF(SECOND, registro, pago), NULL)) / 86400 AS diasPago,
  COALESCE(SUM(pago >= registro), 0) AS muestraPago,
  COALESCE(SUM(pago < registro), 0) AS excluidosPago,
  AVG(TIMESTAMPDIFF(SECOND, registro, cierre)) / 86400 AS diasCierre,
  COUNT(cierre) AS muestraCierre`;

async function resumir(filtros) {
  const { where, params } = construirFiltros(filtros);
  const base = `(${SQL_BASE} ${where}) b`;

  const [[general]] = await pool.query(`SELECT ${CONTEOS}, ${TIEMPOS} FROM ${base}`, params);
  const [porEstado] = await pool.query(`SELECT estado, COUNT(*) AS total FROM ${base} GROUP BY estado ORDER BY total DESC`, params);
  const [porOficina] = await pool.query(
    `SELECT COALESCE(uo.cnombreunidadorganizativa, 'Sin asignar') AS oficina, ${CONTEOS}
     FROM ${base} LEFT JOIN tunidadorganizativa uo ON uo.nidtunidadorganizativa = b.unidad
     GROUP BY uo.nidtunidadorganizativa, oficina ORDER BY total DESC`, params
  );
  const [porTramite] = await pool.query(
    `SELECT b.codigo, COALESCE(MAX(ct.cdenominaciontramite), 'Sin detalle') AS tramite, ${CONTEOS}, ${TIEMPOS}
     FROM ${base} LEFT JOIN tcatalogotramite ct ON ct.ccodigo = b.codigo
     GROUP BY b.codigo ORDER BY total DESC, tramite`, params
  );
  // Cada observación se mide hasta el movimiento siguiente del mismo expediente.
  const [[subsanacion]] = await pool.query(
    `SELECT AVG(TIMESTAMPDIFF(SECOND, m.dfecha, m.siguiente)) / 86400 AS dias, COUNT(*) AS muestra
     FROM (SELECT h.nidtsolicitudtramite, h.cestado, h.dfecha,
                  LEAD(h.dfecha) OVER (PARTITION BY h.nidtsolicitudtramite ORDER BY h.nidthistorial) AS siguiente
           FROM tsolicitudtramitehistorial h) m
     INNER JOIN ${base} ON b.id = m.nidtsolicitudtramite
     WHERE m.cestado = 'OBSERVADO' AND m.siguiente IS NOT NULL`, params
  );
  return { general, porEstado, porOficina, porTramite, subsanacion };
}

module.exports = { resumir };
