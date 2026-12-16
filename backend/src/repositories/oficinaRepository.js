const pool = require('../config/db');

async function listar(db = pool) {
  const [filas] = await db.query(
    `SELECT uo.nidtunidadorganizativa AS id, uo.cnombreunidadorganizativa AS nombre,
            (SELECT COUNT(*) FROM tunidadtramite ut WHERE ut.nidtunidadorganizativa = uo.nidtunidadorganizativa) AS tramites
     FROM tunidadorganizativa uo ORDER BY uo.cnombreunidadorganizativa`
  );
  return filas;
}

async function obtener(conexion, id) {
  const [filas] = await conexion.query(
    'SELECT nidtunidadorganizativa AS id, cnombreunidadorganizativa AS nombre FROM tunidadorganizativa WHERE nidtunidadorganizativa = ? FOR UPDATE', [id]
  );
  return filas[0] || null;
}

async function existeNombre(conexion, nombre, exceptoId = 0) {
  const [filas] = await conexion.query(
    'SELECT 1 FROM tunidadorganizativa WHERE cnombreunidadorganizativa = ? AND nidtunidadorganizativa <> ? LIMIT 1', [nombre, exceptoId]
  );
  return filas.length > 0;
}

async function contarExistentes(conexion, ids) {
  if (!ids.length) return 0;
  const [[{ n }]] = await conexion.query('SELECT COUNT(*) AS n FROM tunidadorganizativa WHERE nidtunidadorganizativa IN (?)', [ids]);
  return n;
}

async function insertar(conexion, nombre) {
  const [r] = await conexion.query('INSERT INTO tunidadorganizativa (cnombreunidadorganizativa) VALUES (?)', [nombre]);
  return r.insertId;
}

const actualizar = (conexion, id, nombre) => conexion.query(
  'UPDATE tunidadorganizativa SET cnombreunidadorganizativa = ? WHERE nidtunidadorganizativa = ?', [nombre, id]
);

const eliminar = (conexion, id) => conexion.query('DELETE FROM tunidadorganizativa WHERE nidtunidadorganizativa = ?', [id]);

module.exports = { listar, obtener, existeNombre, contarExistentes, insertar, actualizar, eliminar };
