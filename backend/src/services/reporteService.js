const reporteRepository = require('../repositories/reporteRepository');
const solicitudRepository = require('../repositories/solicitudRepository');
const auditoria = require('../repositories/auditoriaRepository');
const oficinas = require('../repositories/oficinaRepository');
const pool = require('../config/db');
const { ESTADOS } = require('../dominio/estados');
const { texto, validarFecha } = require('../utils/validacion');
const { crearPdf } = require('../reportes/pdf');
const { crearExcel } = require('../reportes/excel');
const { crearCsv } = require('../reportes/csv');
const AppError = require('../utils/AppError');

async function validarFiltros(consulta = {}) {
  const desde = validarFecha(consulta.desde, 'Desde');
  const hasta = validarFecha(consulta.hasta, 'Hasta');
  if (desde && hasta && desde > hasta) throw new AppError(400, 'La fecha "Desde" no puede ser posterior a "Hasta".');

  const estado = texto(consulta.estado);
  if (estado && !Object.values(ESTADOS).includes(estado)) throw new AppError(400, 'El estado no es válido.');

  const officeId = texto(consulta.officeId);
  let oficina = 'Todas';
  if (officeId === '0') oficina = 'Sin asignar';
  else if (officeId) {
    const encontrada = (await oficinas.listar()).find(o => String(o.id) === officeId);
    if (!encontrada) throw new AppError(400, 'La oficina no es válida.');
    oficina = encontrada.nombre;
  }
  return { desde, hasta, estado, officeId, oficina };
}

const numero = valor => Number(valor) || 0;
const promedio = (dias, muestra) => ({ dias: numero(muestra) ? Math.round(Number(dias) * 100) / 100 : null, muestra: numero(muestra) });
const conteos = f => ({ total: numero(f.total), cerrados: numero(f.cerrados), pagos: numero(f.pagos), ingresos: numero(f.ingresos) });

async function generar(consulta) {
  const filtros = await validarFiltros(consulta);
  const { general, porEstado, porOficina, porTramite, subsanacion } = await reporteRepository.resumir(filtros);
  return {
    demostracion: await auditoria.esDemostracion(),
    filtros,
    totales: conteos(general),
    tiempos: {
      pago: { ...promedio(general.diasPago, general.muestraPago), excluidos: numero(general.excluidosPago) },
      cierre: { ...promedio(general.diasCierre, general.muestraCierre), sinFecha: numero(general.cerrados) - numero(general.muestraCierre) },
      subsanacion: promedio(subsanacion.dias, subsanacion.muestra)
    },
    porEstado: porEstado.map(f => ({ estado: f.estado, total: numero(f.total) })),
    porOficina: porOficina.map(f => ({ oficina: f.oficina, ...conteos(f) })),
    porTramite: porTramite.map(f => ({
      codigo: f.codigo || '', tramite: f.tramite, ...conteos(f),
      pago: promedio(f.diasPago, f.muestraPago), cierre: promedio(f.diasCierre, f.muestraCierre)
    }))
  };
}

const listarExpedientes = async filtros => (await solicitudRepository.listar({ ...filtros, porPagina: null })).filas;

// El PDF es un resumen sin datos personales; Excel y CSV incluyen el detalle.
const FORMATOS = {
  pdf: { mime: 'application/pdf', crear: reporte => crearPdf(reporte) },
  xlsx: {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    crear: async reporte => crearExcel(reporte, await listarExpedientes(reporte.filtros))
  },
  csv: { mime: 'text/csv; charset=utf-8', crear: async reporte => crearCsv(await listarExpedientes(reporte.filtros)) }
};

async function exportar(formato, consulta, usuario) {
  const opcion = Object.hasOwn(FORMATOS, formato) && FORMATOS[formato];
  if (!opcion) throw new AppError(404, 'Formato no disponible. Usa pdf, xlsx o csv.');
  const reporte = await generar(consulta);
  const contenido = await opcion.crear(reporte);
  const { desde, hasta, estado, oficina } = reporte.filtros;
  await auditoria.registrar(pool, {
    clogin: usuario.clogin, accion: 'EXPORTAR', entidad: 'REPORTE', identificador: formato.toUpperCase(),
    detalle: `Desde: ${desde || 'inicio'}. Hasta: ${hasta || 'hoy'}. Oficina: ${oficina}. Estado: ${estado || 'todos'}. Expedientes: ${reporte.totales.total}.`
  });
  return { contenido, mime: opcion.mime, nombre: `Reporte_TUPA_${new Date().toLocaleDateString('sv-SE')}.${formato}` };
}

module.exports = { generar, exportar };
