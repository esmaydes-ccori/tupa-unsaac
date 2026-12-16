const pool = require('../config/db');

const SELECT = `
  SELECT ct.ccodigo AS codigo, ct.cdenominaciontramite AS denominacion, COALESCE(ct.cdescripcion, '') AS descripcion,
         COALESCE(ct.ccodigobanco, '') AS codigoBanco, ct.bactivo = 1 AS activo, ct.btienemontofijo = 0 AS usoInterno
  FROM tcatalogotramite ct`;

async function completar(db, filas) {
  if (!filas.length) return [];
  const codigos = filas.map(f => f.codigo);
  const [requisitos] = await db.query(
    'SELECT ccodigo AS codigo, cdescripcionrequisito AS texto FROM trequisitotramite WHERE ccodigo IN (?) ORDER BY nidtrequisitotramite', [codigos]
  );
  const [unidades] = await db.query(
    `SELECT ut.ccodigo AS codigo, uo.nidtunidadorganizativa AS id, uo.cnombreunidadorganizativa AS nombre
     FROM tunidadtramite ut INNER JOIN tunidadorganizativa uo USING (nidtunidadorganizativa)
     WHERE ut.ccodigo IN (?) ORDER BY uo.nidtunidadorganizativa`, [codigos]
  );
  const [montos] = await db.query(
    `SELECT ccodigo AS codigo, nmonto AS monto, cdescripcionpago AS concepto, dfechainicio AS desde, dfechafin AS hasta
     FROM tmontotramite WHERE ccodigo IN (?) ORDER BY dfechafin IS NULL DESC, dfechainicio DESC, nidtmontotramite DESC`, [codigos]
  );
  const de = (lista, codigo) => lista.filter(x => x.codigo === codigo).map(({ codigo: _, ...resto }) => resto);
  return filas.map(fila => {
    const historialMontos = de(montos, fila.codigo).map(m => ({ ...m, monto: Number(m.monto) }));
    return {
      ...fila,
      activo: Boolean(fila.activo),
      usoInterno: Boolean(fila.usoInterno),
      requisitos: de(requisitos, fila.codigo).map(r => r.texto || ''),
      unidades: de(unidades, fila.codigo),
      monto: historialMontos.find(m => !m.hasta)?.monto ?? null,
      montos: historialMontos
    };
  });
}

async function listar() {
  const [filas] = await pool.query(`${SELECT} ORDER BY ct.cdenominaciontramite`);
  return completar(pool, filas);
}

async function obtener(codigo, db = pool, bloquear = false) {
  const [filas] = await db.query(`${SELECT} WHERE ct.ccodigo = ?${bloquear ? ' FOR UPDATE' : ''}`, [codigo]);
  return (await completar(db, filas))[0] || null;
}

async function insertar(conexion, t) {
  await conexion.query(
    `INSERT INTO tcatalogotramite (ccodigo, cdenominaciontramite, cdescripcion, ccodigobanco, btienemontofijo, bactivo)
     VALUES (?,?,?,?,1,?)`,
    [t.codigo, t.denominacion, t.descripcion, t.codigoBanco || null, t.activo]
  );
}

async function actualizar(conexion, t) {
  await conexion.query(
    'UPDATE tcatalogotramite SET cdenominaciontramite = ?, cdescripcion = ?, ccodigobanco = ?, bactivo = ? WHERE ccodigo = ?',
    [t.denominacion, t.descripcion, t.codigoBanco || null, t.activo, t.codigo]
  );
}

async function reemplazarRequisitos(conexion, codigo, requisitos) {
  await conexion.query('DELETE FROM trequisitotramite WHERE ccodigo = ?', [codigo]);
  if (requisitos.length) {
    await conexion.query('INSERT INTO trequisitotramite (ccodigo, cdescripcionrequisito) VALUES ?', [requisitos.map(r => [codigo, r])]);
  }
}

async function reemplazarUnidades(conexion, codigo, ids) {
  await conexion.query('DELETE FROM tunidadtramite WHERE ccodigo = ?', [codigo]);
  if (ids.length) {
    await conexion.query('INSERT INTO tunidadtramite (ccodigo, nidtunidadorganizativa) VALUES ?', [ids.map(id => [codigo, id])]);
  }
}

/** Cierra el monto vigente y abre otro. No se edita: los expedientes lo referencian. */
async function cambiarMonto(conexion, codigo, monto, concepto) {
  await conexion.query('UPDATE tmontotramite SET dfechafin = NOW() WHERE ccodigo = ? AND dfechafin IS NULL', [codigo]);
  await conexion.query(
    'INSERT INTO tmontotramite (ccodigo, nmonto, cdescripcionpago, dfechainicio) VALUES (?,?,?,NOW())', [codigo, monto, concepto]
  );
}

async function eliminar(conexion, codigo) {
  for (const tabla of ['trequisitotramite', 'tunidadtramite', 'tmontotramite', 'tcatalogotramite']) {
    await conexion.query(`DELETE FROM ${tabla} WHERE ccodigo = ?`, [codigo]);
  }
}

module.exports = { listar, obtener, insertar, actualizar, reemplazarRequisitos, reemplazarUnidades, cambiarMonto, eliminar };
