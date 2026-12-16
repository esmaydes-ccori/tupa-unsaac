/**
 * Matriz de permisos por perfil (tabla tperfil). Punto único donde se decide
 * quién puede hacer qué; las rutas y el servicio la consultan.
 */
const { ESTADOS } = require('./estados');

const PERFILES = Object.freeze({
  ADMINISTRADOR: 'ADMINISTRADOR',
  OPERADOR_UTD: 'OPERADOR UTD',
  TESORERIA: 'COORDINADOR DE TESORERIA',
  RECAUDACION: 'USUARIO DE RECAUDACION',
  OTI: 'OPERADOR DE OTI'
});

const PERMISOS = Object.freeze({
  VER_BANDEJA: [PERFILES.ADMINISTRADOR, PERFILES.OPERADOR_UTD, PERFILES.TESORERIA, PERFILES.RECAUDACION, PERFILES.OTI],
  VER_ARCHIVOS: [PERFILES.ADMINISTRADOR, PERFILES.OPERADOR_UTD, PERFILES.TESORERIA, PERFILES.RECAUDACION],
  CAMBIAR_ESTADO: [PERFILES.ADMINISTRADOR, PERFILES.OPERADOR_UTD, PERFILES.TESORERIA, PERFILES.RECAUDACION],
  VER_ESTADISTICAS: [PERFILES.ADMINISTRADOR, PERFILES.OPERADOR_UTD, PERFILES.TESORERIA],
  EXPORTAR_REPORTES: [PERFILES.ADMINISTRADOR, PERFILES.TESORERIA],
  MANTENIMIENTO: [PERFILES.ADMINISTRADOR]
});

const ESTADOS_POR_PERFIL = Object.freeze({
  [PERFILES.ADMINISTRADOR]: [ESTADOS.EN_PROCESO, ESTADOS.PAGADO, ESTADOS.OBSERVADO, ESTADOS.CERRADO, ESTADOS.ANULADO],
  [PERFILES.OPERADOR_UTD]: [ESTADOS.EN_PROCESO, ESTADOS.OBSERVADO, ESTADOS.CERRADO, ESTADOS.ANULADO],
  [PERFILES.TESORERIA]: [ESTADOS.PAGADO],
  [PERFILES.RECAUDACION]: [ESTADOS.PAGADO]
});

// El esquema oficial no es uniforme con tildes y mayúsculas.
function normalizarPerfil(perfil) {
  return String(perfil || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();
}

function tienePermiso(perfil, permiso) {
  return (PERMISOS[permiso] || []).includes(normalizarPerfil(perfil));
}

function puedeAsignarEstado(perfil, estado) {
  return (ESTADOS_POR_PERFIL[normalizarPerfil(perfil)] || []).includes(estado);
}

module.exports = { PERFILES, PERMISOS, normalizarPerfil, tienePermiso, puedeAsignarEstado };
