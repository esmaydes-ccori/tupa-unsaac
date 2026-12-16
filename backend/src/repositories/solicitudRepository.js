const pool = require('../config/db');
const { calcularVigencia } = require('../utils/vigencia');

// Un trámite puede atenderse en más de una sede; para mostrar y contar se usa
// siempre la misma (la de menor id del primer detalle).
const SQL_UNIDAD = `(SELECT ut.nidtunidadorganizativa FROM tsolicitudtramitedetalle d
      INNER JOIN tunidadtramite ut ON ut.ccodigo = d.ccodigo
      WHERE d.nidtsolicitudtramite = st.nidtsolicitudtramite
      ORDER BY d.nidtsolicitudtramitedetalle, ut.nidtunidadorganizativa LIMIT 1)`;

const SQL_MONTO = `(SELECT COALESCE(SUM(d.nmontotramite), 0) FROM tsolicitudtramitedetalle d
      WHERE d.nidtsolicitudtramite = st.nidtsolicitudtramite)`;

const SELECT_BASE = `
  SELECT
    st.nidtsolicitudtramite AS internalId,
    st.cidtsolicitudtramite AS id,
    st.nnumerotramite AS numeroTramite,
    st.cestado AS status,
    st.dfechapeticion AS fechaPeticion,
    st.dfecharegistro AS fechaRegistro,
    st.cnumerotransaccion AS voucher,
    st.ccomprobantepath AS comprobanteAnterior,
    st.dfechapago AS fechaPago,
    st.cnumerorecibocaja AS numeroRecibo,
    sol.cnumerodocumento AS dni,
    COALESCE(st.ccodigoalumnocontacto, sol.ccodigoalumno) AS codigoAlumno,
    sol.cnombres AS nombres,
    sol.capellidopaterno AS apellidoPaterno,
    sol.capellidomaterno AS apellidoMaterno,
    COALESCE(st.ccorreocontacto, sol.ccorreo) AS email,
    COALESCE(st.ctelefonocontacto, sol.ctelefono) AS phone,
    (SELECT d.ccodigo FROM tsolicitudtramitedetalle d
      WHERE d.nidtsolicitudtramite = st.nidtsolicitudtramite
      ORDER BY d.nidtsolicitudtramitedetalle LIMIT 1) AS procedureCode,
    (SELECT GROUP_CONCAT(d.cdescripcion SEPARATOR '; ') FROM tsolicitudtramitedetalle d
      WHERE d.nidtsolicitudtramite = st.nidtsolicitudtramite) AS procedureName,
    ${SQL_MONTO} AS monto,
    (SELECT uo.cnombreunidadorganizativa FROM tunidadorganizativa uo
      WHERE uo.nidtunidadorganizativa = ${SQL_UNIDAD}) AS office
  FROM tsolicitudtramite st
  INNER JOIN tsolicitante sol ON sol.ccodigosolicitante = st.ccodigosolicitante
`;

const MIME_POR_EXTENSION = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

/**
 * Adjuntos guardados antes de existir `tsolicitudarchivo`: un JSON en
 * ccomprobantepath, o una ruta del sistema anterior cuyo archivo no tenemos.
 */
function archivosAnteriores(valor) {
  if (!valor) return [];
  try {
    return JSON.parse(valor).map(f => ({
      nombreOriginal: f.nombreOriginal,
      archivo: f.archivo,
      mime: MIME_POR_EXTENSION[String(f.archivo).split('.').pop()] || 'application/octet-stream',
      disponible: true
    }));
  } catch {
    return [{ nombreOriginal: valor.split('/').pop(), archivo: '', disponible: false }];
  }
}

function mapRow(row, archivos = []) {
  if (!row) return null;
  return {
    internalId: row.internalId,
    id: row.id,
    numeroTramite: row.numeroTramite,
    status: row.status,
    fechaPeticion: row.fechaPeticion,
    fechaRegistro: row.fechaRegistro,
    voucher: row.voucher || '',
    files: [...archivosAnteriores(row.comprobanteAnterior), ...archivos],
    fechaPago: row.fechaPago,
    numeroRecibo: row.numeroRecibo,
    dni: row.dni,
    codigoAlumno: row.codigoAlumno || '',
    nombres: row.nombres,
    apellidoPaterno: row.apellidoPaterno,
    apellidoMaterno: row.apellidoMaterno,
    email: row.email || '',
    phone: row.phone || '',
    procedureCode: row.procedureCode,
    procedureName: row.procedureName,
    monto: Number(row.monto) || 0,
    office: row.office || 'OFICINA POR ASIGNAR'
  };
}

async function conArchivos(rows) {
  if (!rows.length) return [];
  const [archivos] = await pool.query(
    `SELECT nidtsolicitudtramite AS internalId, cnombreoriginal AS nombreOriginal, carchivo AS archivo, cmime AS mime, dfecha AS fecha
     FROM tsolicitudarchivo WHERE nidtsolicitudtramite IN (?) ORDER BY nidtsolicitudarchivo`,
    [rows.map(r => r.internalId)]
  );
  return rows.map(row => mapRow(
    row,
    archivos
      .filter(a => a.internalId === row.internalId)
      .map(({ internalId, ...archivo }) => ({ ...archivo, disponible: true }))
  ));
}

/**
 * Registra solicitante, solicitud, comisión y detalle. Requiere el bloqueo de
 * registro, porque calcula el número correlativo.
 */
async function crearSolicitud(conexion, datos) {
  const { contacto } = datos;
  const [[existente]] = await conexion.query(
    'SELECT ccodigosolicitante FROM tsolicitante WHERE ccodigosolicitante = ?', [datos.dni]
  );
  if (!existente) {
    await conexion.query(
      `INSERT INTO tsolicitante
         (ccodigosolicitante, cnumerodocumento, ccodigoalumno, cnombres, capellidopaterno, capellidomaterno, ccorreo, ctelefono)
       VALUES (?,?,?,?,?,?,?,?)`,
      [datos.dni, datos.dni, contacto.codigoAlumno || null, datos.nombres, datos.apellidoPaterno,
        datos.apellidoMaterno, contacto.correo || null, contacto.telefono || null]
    );
  }

  const [feriados] = await conexion.query('SELECT dfecha FROM tferiado WHERE dfecha >= CURDATE()');
  const vigencia = calcularVigencia(new Date(), new Set(feriados.map(f => String(f.dfecha).slice(0, 10))));
  // El contacto se guarda en la solicitud: quien registre otra con el mismo DNI
  // no puede cambiar los datos de las anteriores.
  const [insercion] = await conexion.query(
    `INSERT INTO tsolicitudtramite
       (ccodigosolicitante, nidttiposolicitante, dfechapeticion, dfecharegistro, cestado, dfechainiciovigencia, dfechafinvigencia,
        cnumerotransaccion, dfechatransaccion, ccodigoalumnocontacto, ccorreocontacto, ctelefonocontacto)
     VALUES (?, ?, NOW(), NOW(), 'SOLICITADO', ?, ?, ?, IF(? IS NULL, NULL, NOW()), ?, ?, ?)`,
    [datos.dni, datos.tipoSolicitante, vigencia.inicio, vigencia.fin, datos.voucher || null, datos.voucher || null,
      contacto.codigoAlumno || null, contacto.correo || null, contacto.telefono || null]
  );
  const id = insercion.insertId;

  const [[correlativo]] = await conexion.query(
    `SELECT COALESCE(MAX(nnumerotramite), YEAR(NOW()) * 1000000) + 1 AS siguiente
     FROM tsolicitudtramite
     WHERE nnumerotramite BETWEEN YEAR(NOW()) * 1000000 AND YEAR(NOW()) * 1000000 + 999999`
  );
  await conexion.query(
    `UPDATE tsolicitudtramite
     SET cidtsolicitudtramite = LPAD(UPPER(CONV(nidtsolicitudtramite * 1667, 10, 36)), 6, '0'), nnumerotramite = ?
     WHERE nidtsolicitudtramite = ?`,
    [correlativo.siguiente, id]
  );

  await conexion.query(
    `INSERT INTO tcomisionbancoaplicacion
       (nidtsolicitudtramite, nidtcomisionbanco, cdescripcion, nmontocomision, ccodigoespecifica)
     SELECT ?, nidtcomisionbanco, 'COMISIÓN POR OPERACIÓN BANCARIA', nmonto, ccodigoespecifica
     FROM tcomisionbanco WHERE dfechafin IS NULL ORDER BY nidtcomisionbanco DESC LIMIT 1`,
    [id]
  );
  await conexion.query(
    `INSERT INTO tsolicitudtramitedetalle
       (nidtsolicitudtramite, ccodigo, nidtmontotramite, ncantidad, cdescripcion, nmontotramite)
     VALUES (?, ?, ?, 1, ?, ?)`,
    [id, datos.ccodigo, datos.nidtmontotramite, datos.denominacion, datos.monto]
  );
  return id;
}

async function insertarArchivos(conexion, internalId, archivos) {
  if (!archivos.length) return;
  await conexion.query(
    'INSERT INTO tsolicitudarchivo (nidtsolicitudtramite, cnombreoriginal, carchivo, cmime, ntamanio) VALUES ?',
    [archivos.map(a => [internalId, a.nombreOriginal, a.archivo, a.mime, a.tamanio])]
  );
  await conexion.query(
    'UPDATE tsolicitudtramite SET dfechasubidoarchivo = NOW() WHERE nidtsolicitudtramite = ?', [internalId]
  );
}

async function insertarHistorial(conexion, internalId, estado, descripcion, cidtusuario) {
  await conexion.query(
    'INSERT INTO tsolicitudtramitehistorial (nidtsolicitudtramite, cestado, cdescripcion, cidtusuario) VALUES (?,?,?,?)',
    [internalId, estado, descripcion, cidtusuario || null]
  );
}

/** Un voucher de un expediente anulado puede volver a usarse. */
async function voucherEnUso(conexion, voucher, exceptoId = 0) {
  const [rows] = await conexion.query(
    "SELECT 1 FROM tsolicitudtramite WHERE cnumerotransaccion = ? AND cestado <> 'ANULADO' AND nidtsolicitudtramite <> ? LIMIT 1",
    [voucher, exceptoId]
  );
  return rows.length > 0;
}

/** Bloquea la fila hasta terminar la transacción: los demás operadores esperan. */
async function bloquearSolicitud(conexion, internalId) {
  const [[fila]] = await conexion.query(
    `SELECT st.cestado AS estado, st.cnumerotransaccion AS voucher, st.ccomprobantepath AS comprobanteAnterior, st.dfechapago AS fechaPago
     FROM tsolicitudtramite st WHERE st.nidtsolicitudtramite = ? FOR UPDATE`,
    [internalId]
  );
  const [[extra]] = await conexion.query(
    `SELECT ${SQL_MONTO} AS monto,
            EXISTS (SELECT 1 FROM tsolicitudarchivo a WHERE a.nidtsolicitudtramite = st.nidtsolicitudtramite) AS conArchivos
     FROM tsolicitudtramite st WHERE st.nidtsolicitudtramite = ?`,
    [internalId]
  );
  return {
    estado: fila.estado,
    voucher: fila.voucher || '',
    pagado: Boolean(fila.fechaPago),
    monto: Number(extra.monto),
    tieneArchivos: Boolean(extra.conArchivos) || Boolean(fila.comprobanteAnterior)
  };
}

async function guardarVoucher(conexion, internalId, voucher) {
  await conexion.query(
    'UPDATE tsolicitudtramite SET cnumerotransaccion = ?, dfechatransaccion = NOW() WHERE nidtsolicitudtramite = ?',
    [voucher, internalId]
  );
}

async function actualizarEstado(conexion, internalId, estado) {
  await conexion.query('UPDATE tsolicitudtramite SET cestado = ? WHERE nidtsolicitudtramite = ?', [estado, internalId]);
}

/** Marca el pago y asigna el recibo de caja (AAAA-0000000). Requiere el bloqueo de pago. */
async function validarPago(conexion, internalId, estado) {
  const [[recibo]] = await conexion.query(
    `SELECT CONCAT(YEAR(NOW()), '-',
              LPAD(COALESCE(MAX(CAST(SUBSTRING(cnumerorecibocaja, 6) AS UNSIGNED)), 0) + 1, 7, '0')) AS numero
     FROM tsolicitudtramite WHERE cnumerorecibocaja LIKE CONCAT(YEAR(NOW()), '-%')`
  );
  await conexion.query(
    `UPDATE tsolicitudtramite
     SET cestado = ?, dfechapago = NOW(), cnumerorecibocaja = COALESCE(cnumerorecibocaja, ?)
     WHERE nidtsolicitudtramite = ?`,
    [estado, recibo.numero, internalId]
  );
}

async function obtenerPorInternalId(internalId) {
  const [rows] = await pool.query(`${SELECT_BASE} WHERE st.nidtsolicitudtramite = ?`, [internalId]);
  return (await conArchivos(rows))[0] || null;
}

async function obtenerPorCodigoYDni(codigo, dni) {
  const [rows] = await pool.query(
    `${SELECT_BASE} WHERE st.cidtsolicitudtramite = ? AND sol.cnumerodocumento = ?`, [codigo, dni]
  );
  return (await conArchivos(rows))[0] || null;
}

async function obtenerInternalIdPorCodigo(codigo) {
  const [rows] = await pool.query(
    'SELECT nidtsolicitudtramite AS internalId FROM tsolicitudtramite WHERE cidtsolicitudtramite = ?', [codigo]
  );
  return rows[0]?.internalId || null;
}

async function buscarArchivo(internalId, nombre) {
  const solicitud = await obtenerPorInternalId(internalId);
  return solicitud?.files.find(f => f.disponible && f.archivo === nombre) || null;
}

/**
 * Condiciones compartidas por la bandeja y los reportes. `officeId = 0` filtra
 * los expedientes sin oficina; `desde` y `hasta` son fechas de registro, incluidas.
 */
function construirFiltros({ estado, officeId, search, desde, hasta } = {}) {
  const conditions = [];
  const params = [];

  if (estado) {
    conditions.push('st.cestado = ?');
    params.push(estado);
  }
  if (officeId === '0') {
    conditions.push(`${SQL_UNIDAD} IS NULL`);
  } else if (officeId) {
    conditions.push(`${SQL_UNIDAD} = ?`);
    params.push(Number(officeId) || -1);
  }
  if (search) {
    conditions.push(`(
      st.cidtsolicitudtramite LIKE ? OR sol.cnumerodocumento LIKE ?
      OR CONCAT_WS(' ', sol.cnombres, sol.capellidopaterno, sol.capellidomaterno) LIKE ?
      OR EXISTS (SELECT 1 FROM tsolicitudtramitedetalle d WHERE d.nidtsolicitudtramite = st.nidtsolicitudtramite AND d.cdescripcion LIKE ?)
    )`);
    const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    params.push(like, like, like, like);
  }
  if (desde) {
    conditions.push('st.dfecharegistro >= ?');
    params.push(desde);
  }
  if (hasta) {
    conditions.push('st.dfecharegistro < ? + INTERVAL 1 DAY');
    params.push(hasta);
  }
  return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

/** `porPagina = null` los trae todos. */
async function listar({ pagina = 1, porPagina = 20, ...filtros } = {}) {
  const { where, params } = construirFiltros(filtros);
  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM tsolicitudtramite st
     INNER JOIN tsolicitante sol ON sol.ccodigosolicitante = st.ccodigosolicitante ${where}`,
    params
  );
  const limite = porPagina ? 'LIMIT ? OFFSET ?' : '';
  const [rows] = await pool.query(
    `${SELECT_BASE} ${where} ORDER BY st.dfecharegistro DESC, st.nidtsolicitudtramite DESC ${limite}`,
    porPagina ? [...params, porPagina, (pagina - 1) * porPagina] : params
  );
  return { filas: await conArchivos(rows), total };
}

/** Con el nombre de quien hizo cada cambio; solo para el panel. */
async function historialInterno(internalId) {
  const [rows] = await pool.query(
    `SELECT h.cestado AS status, h.cdescripcion AS descripcion, h.dfecha AS fecha, COALESCE(h.cidtusuario, 'Solicitante') AS usuario
     FROM tsolicitudtramitehistorial h WHERE h.nidtsolicitudtramite = ? ORDER BY h.dfecha DESC, h.nidthistorial DESC`,
    [internalId]
  );
  return rows;
}

async function historial(internalId) {
  const [rows] = await pool.query(
    `SELECT cestado AS status, cdescripcion AS descripcion, dfecha AS fecha
     FROM tsolicitudtramitehistorial WHERE nidtsolicitudtramite = ? ORDER BY dfecha DESC, nidthistorial DESC`,
    [internalId]
  );
  return rows;
}

async function estadisticas() {
  const [[totales]] = await pool.query(`
    SELECT
      COUNT(*) AS total,
      SUM(cestado = 'SOLICITADO') AS solicitado,
      SUM(cestado = 'EN PROCESO') AS enProceso,
      SUM(cestado IN ('PAGADO','PAGADO SIN ADJUNTO')) AS pagado,
      SUM(cestado = 'CERRADO') AS cerrado,
      SUM(cestado = 'ANULADO') AS anulado,
      SUM(cestado = 'OBSERVADO') AS observado
    FROM tsolicitudtramite
  `);

  // Cada expediente se cuenta una sola vez: la suma coincide con el total.
  const [porOficina] = await pool.query(`
    SELECT COALESCE(uo.cnombreunidadorganizativa, 'SIN ASIGNAR') AS office, COUNT(*) AS total
    FROM (SELECT ${SQL_UNIDAD} AS unidad FROM tsolicitudtramite st) s
    LEFT JOIN tunidadorganizativa uo ON uo.nidtunidadorganizativa = s.unidad
    GROUP BY uo.nidtunidadorganizativa, office
    ORDER BY total DESC
  `);

  return { totales, porOficina };
}

module.exports = {
  construirFiltros, SQL_UNIDAD, SQL_MONTO,
  crearSolicitud, insertarArchivos, insertarHistorial, voucherEnUso, bloquearSolicitud, guardarVoucher,
  actualizarEstado, validarPago, obtenerPorInternalId, obtenerPorCodigoYDni, obtenerInternalIdPorCodigo,
  buscarArchivo, listar, historial, historialInterno, estadisticas
};
