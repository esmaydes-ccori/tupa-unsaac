/**
 * Llena una base recién creada con expedientes ficticios (ver demo.generador.js)
 * y la marca como demostración: la página y los reportes lo advierten.
 */
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const pool = require('../config/db');
const tramiteRepository = require('../repositories/tramiteRepository');
const auditoria = require('../repositories/auditoriaRepository');
const { UPLOAD_ROOT } = require('../middleware/upload');
const { enTransaccion } = require('../utils/transaccion');
const { fechaHora } = require('../utils/vigencia');
const { generarDemo } = require('./demo.generador');

async function crearPdfDemo() {
  const { default: PDFDocument } = await import('pdfkit');
  return new Promise((resolver, rechazar) => {
    const doc = new PDFDocument({ size: 'A5' });
    const partes = [];
    doc.on('data', p => partes.push(p)).on('end', () => resolver(Buffer.concat(partes))).on('error', rechazar);
    doc.fontSize(18).text('DOCUMENTO DE DEMOSTRACIÓN', { align: 'center' });
    doc.moveDown().fontSize(11).text('Archivo ficticio para probar la plataforma. No corresponde a ninguna persona ni trámite real.');
    doc.end();
  });
}

async function guardar(conexion, expedientes) {
  const [montos] = await conexion.query('SELECT ccodigo, nidtmontotramite AS id FROM tmontotramite WHERE dfechafin IS NULL');
  const montoDe = new Map(montos.map(m => [m.ccodigo, m.id]));
  const [[comision]] = await conexion.query('SELECT nidtcomisionbanco AS id, nmonto AS monto FROM tcomisionbanco WHERE dfechafin IS NULL LIMIT 1');
  const correlativo = {};
  const siguiente = (tipo, fecha) => {
    const clave = `${tipo}${fecha.getFullYear()}`;
    correlativo[clave] = (correlativo[clave] || 0) + 1;
    return correlativo[clave];
  };

  // Los recibos se numeran en el orden en que se validaron los pagos.
  expedientes.filter(e => e.fechaPago).sort((a, b) => a.fechaPago - b.fechaPago).forEach(e => {
    e.recibo = `${e.fechaPago.getFullYear()}-${String(siguiente('recibo', e.fechaPago)).padStart(7, '0')}`;
  });

  const personas = [...new Set(expedientes.map(e => e.persona))];
  await conexion.query(
    'INSERT INTO tsolicitante (ccodigosolicitante, cnumerodocumento, ccodigoalumno, cnombres, capellidopaterno, capellidomaterno) VALUES ?',
    [personas.map(p => [p.dni, p.dni, p.codigoAlumno, p.nombres, p.apellidoPaterno, p.apellidoMaterno])]
  );

  const archivos = [];
  for (const e of expedientes) {
    const registro = fechaHora(e.registro);
    const numero = e.registro.getFullYear() * 1000000 + siguiente('tramite', e.registro);
    const ultimoArchivo = e.archivos.at(-1);
    const [{ insertId: id }] = await conexion.query('INSERT INTO tsolicitudtramite SET ?', {
      ccodigosolicitante: e.persona.dni, nidttiposolicitante: 1, dfechapeticion: registro, dfecharegistro: registro, cestado: e.estado,
      nnumerotramite: numero, dfechainiciovigencia: e.vigencia.inicio, dfechafinvigencia: e.vigencia.fin,
      cnumerotransaccion: e.voucher, dfechatransaccion: e.fechaVoucher && fechaHora(e.fechaVoucher),
      dfechasubidoarchivo: ultimoArchivo ? fechaHora(ultimoArchivo.fecha) : null,
      dfechapago: e.fechaPago && fechaHora(e.fechaPago), cnumerorecibocaja: e.recibo || null
    });
    await conexion.query(
      "UPDATE tsolicitudtramite SET cidtsolicitudtramite = LPAD(UPPER(CONV(nidtsolicitudtramite * 1667, 10, 36)), 6, '0') WHERE nidtsolicitudtramite = ?", [id]
    );
    await conexion.query('INSERT INTO tsolicitudtramitedetalle SET ?', {
      nidtsolicitudtramite: id, ccodigo: e.tramite.codigo, nidtmontotramite: montoDe.get(e.tramite.codigo), ncantidad: 1,
      cdescripcion: e.tramite.denominacion, nmontotramite: e.tramite.monto
    });
    await conexion.query('INSERT INTO tcomisionbancoaplicacion SET ?', {
      nidtsolicitudtramite: id, nidtcomisionbanco: comision.id, cdescripcion: 'COMISIÓN POR OPERACIÓN BANCARIA', nmontocomision: comision.monto
    });
    await conexion.query(
      'INSERT INTO tsolicitudtramitehistorial (nidtsolicitudtramite, cestado, cdescripcion, cidtusuario, dfecha) VALUES ?',
      [e.historial.map(h => [id, h.estado, h.descripcion, h.usuario, fechaHora(h.fecha)])]
    );
    e.archivos.forEach(a => archivos.push([id, a.nombre, `demo-${crypto.randomBytes(16).toString('hex')}.pdf`, 'application/pdf', fechaHora(a.fecha)]));
  }
  return archivos;
}

async function crearDemo(opciones = {}) {
  const tramites = (await tramiteRepository.listar()).filter(t => t.activo && t.monto !== null);
  if (!tramites.length) throw new Error('Primero carga el catálogo con "npm run db:catalogo".');
  const [feriados] = await pool.query('SELECT dfecha FROM tferiado');
  const expedientes = generarDemo({ tramites, feriados: new Set(feriados.map(f => String(f.dfecha).slice(0, 10))), ...opciones });
  const pdf = await crearPdfDemo();

  return enTransaccion(async conexion => {
    const [[{ n }]] = await conexion.query('SELECT COUNT(*) AS n FROM tsolicitudtramite');
    if (n) return { expedientes: 0, existentes: n };
    const archivos = await guardar(conexion, expedientes);
    await conexion.query(
      'INSERT INTO tsolicitudarchivo (nidtsolicitudtramite, cnombreoriginal, carchivo, cmime, dfecha, ntamanio) VALUES ?', [archivos.map(a => [...a, pdf.length])]
    );
    await fs.mkdir(UPLOAD_ROOT, { recursive: true });
    await Promise.all(archivos.map(([, , nombre]) => fs.writeFile(path.join(UPLOAD_ROOT, nombre), pdf)));
    await auditoria.registrar(conexion, {
      clogin: 'SISTEMA', accion: 'CARGAR', entidad: 'DEMO', identificador: `${expedientes.length} expedientes`,
      detalle: 'Datos ficticios de demostración. No corresponden a personas ni trámites reales.'
    });
    return { expedientes: expedientes.length, archivos: archivos.length };
  }, { bloqueo: 'tupa_registro' });
}

if (require.main === module) {
  crearDemo().then(r => {
    console.log(r.expedientes
      ? `Demostración lista: ${r.expedientes} expedientes ficticios y ${r.archivos} archivos.`
      : `La base ya tiene ${r.existentes} expedientes; la demostración solo se carga en una base sin expedientes.`);
    return pool.end();
  }).catch(error => {
    console.error('Error creando la demostración:', error.message);
    process.exit(1);
  });
}

module.exports = { crearDemo };
