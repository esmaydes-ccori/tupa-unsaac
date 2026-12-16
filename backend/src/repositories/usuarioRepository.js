const pool = require('../config/db');

// La contraseña (ni siquiera su hash) nunca sale de este módulo.
const SELECT = `
  SELECT l.clogin AS usuario, u.cnombres AS nombres, u.cpaterno AS apellidoPaterno, COALESCE(u.cmaterno, '') AS apellidoMaterno,
         COALESCE(u.cdni, '') AS dni, COALESCE(u.ccorreo, '') AS correo, l.nidtperfil AS perfilId, p.cdescripcionperfil AS perfil,
         l.dfechafin AS vigenteHasta, (l.dfechafin IS NULL OR l.dfechafin > NOW()) AS activo
  FROM tlogin l
  INNER JOIN tusuario u ON u.cidtusuario = l.cidtusuario
  INNER JOIN tperfil p ON p.nidtperfil = l.nidtperfil`;

const mapear = fila => ({ ...fila, activo: Boolean(fila.activo) });

async function listar() {
  const [filas] = await pool.query(`${SELECT} ORDER BY l.clogin`);
  return filas.map(mapear);
}

async function obtener(conexion, usuario) {
  const [filas] = await conexion.query(`${SELECT} WHERE l.clogin = ? FOR UPDATE`, [usuario]);
  return filas[0] ? mapear(filas[0]) : null;
}

async function listarPerfiles(db = pool) {
  const [filas] = await db.query('SELECT nidtperfil AS id, cdescripcionperfil AS nombre FROM tperfil ORDER BY cdescripcionperfil');
  return filas;
}

async function insertar(conexion, u, hash) {
  await conexion.query(
    'INSERT INTO tusuario (cidtusuario, cdni, cnombres, cpaterno, cmaterno, ccorreo) VALUES (?,?,?,?,?,?)',
    [u.usuario, u.dni || null, u.nombres, u.apellidoPaterno, u.apellidoMaterno || null, u.correo || null]
  );
  await conexion.query(
    'INSERT INTO tlogin (clogin, cidtusuario, nidtperfil, dfechainicio, dfechafin, ccontrasenia) VALUES (?,?,?,NOW(),?,?)',
    [u.usuario, u.usuario, u.perfilId, u.vigenteHasta, hash]
  );
}

async function actualizar(conexion, u) {
  await conexion.query(
    `UPDATE tlogin l INNER JOIN tusuario u ON u.cidtusuario = l.cidtusuario
     SET u.cdni = ?, u.cnombres = ?, u.cpaterno = ?, u.cmaterno = ?, u.ccorreo = ?, l.nidtperfil = ?, l.dfechafin = ?
     WHERE l.clogin = ?`,
    [u.dni || null, u.nombres, u.apellidoPaterno, u.apellidoMaterno || null, u.correo || null, u.perfilId, u.vigenteHasta, u.usuario]
  );
}

const desactivar = (conexion, usuario) => conexion.query('UPDATE tlogin SET dfechafin = NOW() WHERE clogin = ?', [usuario]);

const cambiarClave = (conexion, usuario, hash) => conexion.query('UPDATE tlogin SET ccontrasenia = ? WHERE clogin = ?', [hash, usuario]);

module.exports = { listar, obtener, listarPerfiles, insertar, actualizar, desactivar, cambiarClave };
