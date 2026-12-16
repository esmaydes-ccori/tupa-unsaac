const bcrypt = require('bcryptjs');
const usuarios = require('../repositories/usuarioRepository');
const auditoria = require('../repositories/auditoriaRepository');
const { enTransaccion } = require('../utils/transaccion');
const { texto, validarTexto, validarFecha } = require('../utils/validacion');
const { PERFILES, normalizarPerfil } = require('../dominio/permisos');
const AppError = require('../utils/AppError');

const ENTIDAD = 'USUARIO';
const BLOQUEO = { bloqueo: 'tupa_usuarios' };
const esAdministrador = perfil => normalizarPerfil(perfil) === PERFILES.ADMINISTRADOR;

function validarClave(clave) {
  if (typeof clave !== 'string' || clave.length < 8 || Buffer.byteLength(clave) > 72 || !/\p{L}/u.test(clave) || !/\d/.test(clave)) {
    throw new AppError(400, 'Contraseña: usa de 8 a 72 caracteres, con al menos una letra y un número.');
  }
  return clave;
}

function validarDatos(datos) {
  const dni = texto(datos.dni);
  if (dni && !/^\d{8}$/.test(dni)) throw new AppError(400, 'El DNI debe tener 8 dígitos.');
  const correo = validarTexto(datos.correo, 'Correo', { max: 45, obligatorio: false });
  if (correo && !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(correo)) throw new AppError(400, 'El correo electrónico no es válido.');
  const fecha = validarFecha(datos.vigenteHasta, 'Vigente hasta');
  return {
    nombres: validarTexto(datos.nombres, 'Nombres', { max: 45 }),
    apellidoPaterno: validarTexto(datos.apellidoPaterno, 'Apellido paterno', { max: 45 }),
    apellidoMaterno: validarTexto(datos.apellidoMaterno, 'Apellido materno', { max: 45, obligatorio: false }),
    dni,
    correo,
    perfilId: Number(datos.perfilId),
    vigenteHasta: fecha && `${fecha} 23:59:59`
  };
}

async function exigirPerfil(conexion, id) {
  const perfil = (await usuarios.listarPerfiles(conexion)).find(p => p.id === id);
  if (!perfil) throw new AppError(400, 'Selecciona un perfil válido.');
  return perfil;
}

async function exigirUsuario(conexion, usuario) {
  const actual = await usuarios.obtener(conexion, texto(usuario));
  if (!actual) throw new AppError(404, 'No se encontró el usuario.');
  return actual;
}

async function crear(datos = {}, autor) {
  const usuario = texto(datos.usuario).toUpperCase();
  if (!/^[A-Z0-9_]{4,10}$/.test(usuario)) {
    throw new AppError(400, 'Usuario: usa de 4 a 10 letras, números o guion bajo.');
  }
  const nuevo = { usuario, ...validarDatos(datos) };
  const hash = await bcrypt.hash(validarClave(datos.clave), 10);

  return enTransaccion(async conexion => {
    const perfil = await exigirPerfil(conexion, nuevo.perfilId);
    try {
      await usuarios.insertar(conexion, nuevo, hash);
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new AppError(409, `El usuario ${usuario} ya existe.`);
      throw error;
    }
    await auditoria.registrar(conexion, {
      clogin: autor.clogin, accion: 'CREAR', entidad: ENTIDAD, identificador: usuario, detalle: `Perfil: ${perfil.nombre}`
    });
    return usuarios.obtener(conexion, usuario);
  }, BLOQUEO);
}

async function actualizar(usuario, datos = {}, autor) {
  const nuevos = validarDatos(datos);
  return enTransaccion(async conexion => {
    const actual = await exigirUsuario(conexion, usuario);
    const perfil = await exigirPerfil(conexion, nuevos.perfilId);
    // Si no se tocó la fecha se conserva con su hora: así, editar una cuenta
    // desactivada hoy no la reactiva hasta la medianoche.
    if (nuevos.vigenteHasta && actual.vigenteHasta?.slice(0, 10) === nuevos.vigenteHasta.slice(0, 10)) {
      nuevos.vigenteHasta = actual.vigenteHasta;
    }
    // Así siempre queda al menos un administrador: quien hace el cambio.
    if (actual.usuario === autor.clogin) {
      if (!esAdministrador(perfil.nombre)) throw new AppError(409, 'No puedes quitarte tu propio perfil de administrador.');
      if (nuevos.vigenteHasta && new Date(nuevos.vigenteHasta) <= new Date()) {
        throw new AppError(409, 'No puedes desactivar tu propia cuenta.');
      }
    }
    await usuarios.actualizar(conexion, { usuario: actual.usuario, ...nuevos });
    // Solo los nombres de los campos: la auditoría no guarda datos personales.
    const campos = Object.keys(nuevos).filter(c => (nuevos[c] ?? '') !== (actual[c] ?? ''));
    if (campos.length) {
      const cambioPerfil = campos.includes('perfilId') ? `. Perfil: ${actual.perfil} → ${perfil.nombre}` : '';
      await auditoria.registrar(conexion, {
        clogin: autor.clogin, accion: 'EDITAR', entidad: ENTIDAD, identificador: actual.usuario,
        detalle: `Campos: ${campos.join(', ')}${cambioPerfil}`
      });
    }
    return usuarios.obtener(conexion, actual.usuario);
  }, BLOQUEO);
}

async function desactivar(usuario, autor) {
  return enTransaccion(async conexion => {
    const actual = await exigirUsuario(conexion, usuario);
    if (actual.usuario === autor.clogin) throw new AppError(409, 'No puedes desactivar tu propia cuenta.');
    if (!actual.activo) throw new AppError(409, 'La cuenta ya está inactiva.');
    await usuarios.desactivar(conexion, actual.usuario);
    await auditoria.registrar(conexion, { clogin: autor.clogin, accion: 'DESACTIVAR', entidad: ENTIDAD, identificador: actual.usuario });
    return usuarios.obtener(conexion, actual.usuario);
  }, BLOQUEO);
}

async function cambiarClave(usuario, datos, autor) {
  const hash = await bcrypt.hash(validarClave(datos?.clave), 10);
  await enTransaccion(async conexion => {
    const actual = await exigirUsuario(conexion, usuario);
    await usuarios.cambiarClave(conexion, actual.usuario, hash);
    await auditoria.registrar(conexion, { clogin: autor.clogin, accion: 'CAMBIAR CLAVE', entidad: ENTIDAD, identificador: actual.usuario });
  }, BLOQUEO);
}

module.exports = { listar: usuarios.listar, listarPerfiles: () => usuarios.listarPerfiles(), crear, actualizar, desactivar, cambiarClave };
