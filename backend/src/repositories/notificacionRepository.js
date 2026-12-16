const pool = require('../config/db');

async function datosDelExpediente(conexion, internalId) {
  const [[fila]] = await conexion.query(
    `SELECT st.cidtsolicitudtramite AS codigo, COALESCE(st.ccorreocontacto, sol.ccorreo) AS correo,
            (SELECT GROUP_CONCAT(d.cdescripcion SEPARATOR '; ') FROM tsolicitudtramitedetalle d
              WHERE d.nidtsolicitudtramite = st.nidtsolicitudtramite) AS tramite
     FROM tsolicitudtramite st INNER JOIN tsolicitante sol ON sol.ccodigosolicitante = st.ccodigosolicitante
     WHERE st.nidtsolicitudtramite = ?`, [internalId]
  );
  return fila;
}

async function contarRegistrosRecientes(conexion, correo) {
  const [[{ n }]] = await conexion.query(
    `SELECT COUNT(*) AS n FROM tnotificacion
     WHERE cdestinatario = ? AND cestadotramite = 'SOLICITADO' AND dfecha > NOW() - INTERVAL 1 HOUR`, [correo]
  );
  return n;
}

async function insertar(conexion, n) {
  const [r] = await conexion.query(
    `INSERT INTO tnotificacion (nidtsolicitudtramite, cdestinatario, cestadotramite, casunto, cmensaje, cestado, cerror)
     VALUES (?,?,?,?,?,?,?)`,
    [n.internalId, n.correo, n.estadoTramite, n.asunto, n.mensaje, n.estado, n.error || null]
  );
  return r.insertId;
}

const CAMPOS = 'nidtnotificacion AS id, cdestinatario AS correo, casunto AS asunto, cmensaje AS mensaje, nintentos AS intentos';

/**
 * Aparta avisos para enviarlos. SKIP LOCKED evita que dos procesos tomen el
 * mismo. Los que quedaron a medias (ENVIANDO) se recuperan a los 10 minutos.
 */
async function tomarPendientes(conexion, { id, limite }) {
  const [filas] = await conexion.query(
    `SELECT ${CAMPOS} FROM tnotificacion
     WHERE ((cestado = 'PENDIENTE' AND dproximointento <= NOW())
         OR (cestado = 'ENVIANDO' AND dproximointento <= NOW() - INTERVAL 10 MINUTE))
       ${id ? 'AND nidtnotificacion = ?' : ''}
     ORDER BY nidtnotificacion LIMIT ? FOR UPDATE SKIP LOCKED`,
    id ? [id, limite] : [limite]
  );
  if (filas.length) {
    await conexion.query(
      "UPDATE tnotificacion SET cestado = 'ENVIANDO', dproximointento = NOW(), nintentos = nintentos + 1 WHERE nidtnotificacion IN (?)",
      [filas.map(f => f.id)]
    );
  }
  return filas.map(f => ({ ...f, intentos: f.intentos + 1 }));
}

const marcarEnviada = id => pool.query(
  "UPDATE tnotificacion SET cestado = 'ENVIADA', dfechaenvio = NOW(), cerror = NULL WHERE nidtnotificacion = ?", [id]
);

const marcarError = (id, error, esperaMinutos) => pool.query(
  `UPDATE tnotificacion SET cestado = ?, cerror = ?, dproximointento = NOW() + INTERVAL ? MINUTE WHERE nidtnotificacion = ?`,
  [esperaMinutos ? 'PENDIENTE' : 'FALLIDA', error.slice(0, 300), esperaMinutos || 0, id]
);

async function reactivar(id) {
  const [r] = await pool.query(
    `UPDATE tnotificacion SET cestado = 'PENDIENTE', nintentos = 0, dproximointento = NOW()
     WHERE nidtnotificacion = ? AND cestado IN ('FALLIDA', 'OMITIDA', 'PENDIENTE')`, [id]
  );
  return r.affectedRows > 0;
}

async function listar({ pagina, porPagina }) {
  const [[{ total }]] = await pool.query('SELECT COUNT(*) AS total FROM tnotificacion');
  const [filas] = await pool.query(
    `SELECT n.nidtnotificacion AS id, st.cidtsolicitudtramite AS expediente, n.cdestinatario AS correo,
            n.cestadotramite AS estadoTramite, n.cestado AS estado, n.nintentos AS intentos, n.cerror AS error, n.dfecha AS fecha
     FROM tnotificacion n INNER JOIN tsolicitudtramite st USING (nidtsolicitudtramite)
     ORDER BY n.nidtnotificacion DESC LIMIT ? OFFSET ?`, [porPagina, (pagina - 1) * porPagina]
  );
  return { filas, total };
}

async function obtener(id) {
  const [[fila]] = await pool.query(
    'SELECT nidtnotificacion AS id, cestado AS estado, cerror AS error FROM tnotificacion WHERE nidtnotificacion = ?', [id]
  );
  return fila || null;
}

module.exports = {
  datosDelExpediente, contarRegistrosRecientes, insertar, tomarPendientes, marcarEnviada, marcarError, reactivar, listar, obtener
};
