const tramites = require('../repositories/tramiteRepository');
const oficinas = require('../repositories/oficinaRepository');
const auditoria = require('../repositories/auditoriaRepository');
const { enTransaccion } = require('../utils/transaccion');
const { texto, validarTexto, validarBooleano, validarMonto } = require('../utils/validacion');
const AppError = require('../utils/AppError');

const ENTIDAD = 'TRAMITE';
const MAX_REQUISITOS = 30;
const CONCEPTO = 'PAGO POR DERECHO DE TRAMITE';

function validarDatos(datos) {
  if (!Array.isArray(datos.requisitos) || datos.requisitos.length > MAX_REQUISITOS) {
    throw new AppError(400, `Requisitos: envía una lista de ${MAX_REQUISITOS} como máximo.`);
  }
  if (!Array.isArray(datos.unidades) || !datos.unidades.every(id => Number.isInteger(id) && id > 0)) {
    throw new AppError(400, 'Oficinas: la selección no es válida.');
  }
  return {
    denominacion: validarTexto(datos.denominacion, 'Denominación', { max: 200 }),
    descripcion: validarTexto(datos.descripcion, 'Descripción', { max: 2000, obligatorio: false }),
    codigoBanco: validarTexto(datos.codigoBanco, 'Código de banco', { max: 10, obligatorio: false }),
    activo: validarBooleano(datos.activo, 'Visible en el catálogo'),
    requisitos: datos.requisitos.map((r, i) => validarTexto(r, `Requisito ${i + 1}`, { max: 1000 })),
    unidades: [...new Set(datos.unidades)].sort((a, b) => a - b)
  };
}

async function exigirOficinas(conexion, ids) {
  if (await oficinas.contarExistentes(conexion, ids) !== ids.length) {
    throw new AppError(400, 'Oficinas: una de las seleccionadas ya no existe.');
  }
}

/** Describe qué campos cambiaron, para la auditoría. */
function describirCambios(antes, despues) {
  const previo = { ...antes, unidades: antes.unidades.map(u => u.id) };
  return Object.keys(despues)
    .filter(campo => JSON.stringify(previo[campo]) !== JSON.stringify(despues[campo]))
    .map(campo => `${campo}: ${JSON.stringify(previo[campo])} → ${JSON.stringify(despues[campo])}`)
    .join('\n');
}

async function crear(datos = {}, usuario) {
  const codigo = texto(datos.codigo).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.-]{2,19}$/.test(codigo)) {
    throw new AppError(400, 'Código: usa de 3 a 20 letras, números, puntos o guiones.');
  }
  const tramite = { codigo, ...validarDatos(datos) };
  const monto = validarMonto(datos.monto);

  await enTransaccion(async conexion => {
    if (await tramites.obtener(codigo, conexion)) throw new AppError(409, `Ya existe un trámite con el código ${codigo}.`);
    await exigirOficinas(conexion, tramite.unidades);
    await tramites.insertar(conexion, tramite);
    await tramites.reemplazarRequisitos(conexion, codigo, tramite.requisitos);
    await tramites.reemplazarUnidades(conexion, codigo, tramite.unidades);
    await tramites.cambiarMonto(conexion, codigo, monto, CONCEPTO);
    await auditoria.registrar(conexion, {
      clogin: usuario.clogin, accion: 'CREAR', entidad: ENTIDAD, identificador: codigo,
      detalle: `${tramite.denominacion}. Monto: S/ ${monto.toFixed(2)}`
    });
  }, { bloqueo: 'tupa_catalogo' });
  return tramites.obtener(codigo);
}

async function exigirTramite(conexion, codigo) {
  const actual = await tramites.obtener(texto(codigo), conexion, true);
  if (!actual) throw new AppError(404, 'No se encontró el trámite.');
  return actual;
}

async function actualizar(codigo, datos = {}, usuario) {
  const nuevos = validarDatos(datos);
  await enTransaccion(async conexion => {
    const actual = await exigirTramite(conexion, codigo);
    await exigirOficinas(conexion, nuevos.unidades);
    const detalle = describirCambios(actual, nuevos);
    if (!detalle) return;
    await tramites.actualizar(conexion, { codigo: actual.codigo, ...nuevos });
    await tramites.reemplazarRequisitos(conexion, actual.codigo, nuevos.requisitos);
    await tramites.reemplazarUnidades(conexion, actual.codigo, nuevos.unidades);
    await auditoria.registrar(conexion, {
      clogin: usuario.clogin, accion: 'EDITAR', entidad: ENTIDAD, identificador: actual.codigo, detalle
    });
  });
  return tramites.obtener(texto(codigo));
}

async function cambiarMonto(codigo, datos = {}, usuario) {
  const monto = validarMonto(datos.monto);
  const concepto = validarTexto(datos.concepto, 'Concepto', { max: 300, obligatorio: false }) || CONCEPTO;
  await enTransaccion(async conexion => {
    const actual = await exigirTramite(conexion, codigo);
    if (actual.monto === monto) throw new AppError(409, 'Ese ya es el monto vigente.');
    await tramites.cambiarMonto(conexion, actual.codigo, monto, concepto);
    const previo = actual.monto === null ? 'sin monto' : `S/ ${actual.monto.toFixed(2)}`;
    await auditoria.registrar(conexion, {
      clogin: usuario.clogin, accion: 'CAMBIAR MONTO', entidad: ENTIDAD, identificador: actual.codigo,
      detalle: `${previo} → S/ ${monto.toFixed(2)}`
    });
  });
  return tramites.obtener(texto(codigo));
}

async function eliminar(codigo, usuario) {
  try {
    await enTransaccion(async conexion => {
      const actual = await exigirTramite(conexion, codigo);
      await tramites.eliminar(conexion, actual.codigo);
      await auditoria.registrar(conexion, {
        clogin: usuario.clogin, accion: 'ELIMINAR', entidad: ENTIDAD, identificador: actual.codigo, detalle: actual.denominacion
      });
    });
  } catch (error) {
    if (error.code === 'ER_ROW_IS_REFERENCED_2') {
      throw new AppError(409, 'El trámite tiene expedientes o registros asociados y no se puede eliminar. Puedes ocultarlo del catálogo.');
    }
    throw error;
  }
}

module.exports = { listar: tramites.listar, crear, actualizar, cambiarMonto, eliminar };
