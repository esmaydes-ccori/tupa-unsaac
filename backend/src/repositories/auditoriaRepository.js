const pool = require('../config/db');

/** Se llama dentro de la misma transacción del cambio que registra. */
async function registrar(conexion, { clogin, accion, entidad, identificador, detalle }) {
  await conexion.query(
    'INSERT INTO tauditoria (clogin, caccion, centidad, cidentificador, cdetalle) VALUES (?,?,?,?,?)',
    [clogin, accion, entidad, String(identificador), detalle || null]
  );
}

async function listar({ pagina, porPagina }) {
  const [[{ total }]] = await pool.query('SELECT COUNT(*) AS total FROM tauditoria');
  const [filas] = await pool.query(
    `SELECT clogin AS usuario, caccion AS accion, centidad AS entidad, cidentificador AS identificador,
            cdetalle AS detalle, dfecha AS fecha
     FROM tauditoria ORDER BY nidtauditoria DESC LIMIT ? OFFSET ?`,
    [porPagina, (pagina - 1) * porPagina]
  );
  return { filas, total };
}

/** La base se llenó con "npm run db:demo". */
async function esDemostracion() {
  const [filas] = await pool.query("SELECT 1 FROM tauditoria WHERE centidad = 'DEMO' LIMIT 1");
  return filas.length > 0;
}

module.exports = { esDemostracion, registrar, listar };
