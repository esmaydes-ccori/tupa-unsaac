const oficinas = require('../repositories/oficinaRepository');
const auditoria = require('../repositories/auditoriaRepository');
const { enTransaccion } = require('../utils/transaccion');
const { validarTexto } = require('../utils/validacion');
const AppError = require('../utils/AppError');

const ENTIDAD = 'OFICINA';
const BLOQUEO = { bloqueo: 'tupa_oficinas' };
const validarNombre = datos => validarTexto(datos?.nombre, 'Nombre', { max: 250 }).toUpperCase();

async function exigirNombreLibre(conexion, nombre, id) {
  if (await oficinas.existeNombre(conexion, nombre, id)) throw new AppError(409, 'Ya existe una oficina con ese nombre.');
}

async function exigirOficina(conexion, id) {
  const actual = await oficinas.obtener(conexion, Number(id) || 0);
  if (!actual) throw new AppError(404, 'No se encontró la oficina.');
  return actual;
}

async function crear(datos, usuario) {
  const nombre = validarNombre(datos);
  return enTransaccion(async conexion => {
    await exigirNombreLibre(conexion, nombre);
    const id = await oficinas.insertar(conexion, nombre);
    await auditoria.registrar(conexion, { clogin: usuario.clogin, accion: 'CREAR', entidad: ENTIDAD, identificador: id, detalle: nombre });
    return { id, nombre, tramites: 0 };
  }, BLOQUEO);
}

async function actualizar(id, datos, usuario) {
  const nombre = validarNombre(datos);
  return enTransaccion(async conexion => {
    const actual = await exigirOficina(conexion, id);
    await exigirNombreLibre(conexion, nombre, actual.id);
    if (actual.nombre !== nombre) {
      await oficinas.actualizar(conexion, actual.id, nombre);
      await auditoria.registrar(conexion, {
        clogin: usuario.clogin, accion: 'EDITAR', entidad: ENTIDAD, identificador: actual.id, detalle: `${actual.nombre} → ${nombre}`
      });
    }
    return { id: actual.id, nombre };
  }, BLOQUEO);
}

async function eliminar(id, usuario) {
  try {
    await enTransaccion(async conexion => {
      const actual = await exigirOficina(conexion, id);
      await oficinas.eliminar(conexion, actual.id);
      await auditoria.registrar(conexion, {
        clogin: usuario.clogin, accion: 'ELIMINAR', entidad: ENTIDAD, identificador: actual.id, detalle: actual.nombre
      });
    }, BLOQUEO);
  } catch (error) {
    if (error.code === 'ER_ROW_IS_REFERENCED_2') {
      throw new AppError(409, 'La oficina tiene trámites o registros asociados y no se puede eliminar.');
    }
    throw error;
  }
}

module.exports = { listar: () => oficinas.listar(), crear, actualizar, eliminar };
