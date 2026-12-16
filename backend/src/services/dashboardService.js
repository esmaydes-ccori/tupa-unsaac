const solicitudRepository = require('../repositories/solicitudRepository');

async function estadisticas() {
  const { totales, porOficina } = await solicitudRepository.estadisticas();
  return {
    total: Number(totales.total) || 0,
    solicitado: Number(totales.solicitado) || 0,
    enProceso: Number(totales.enProceso) || 0,
    pagado: Number(totales.pagado) || 0,
    cerrado: Number(totales.cerrado) || 0,
    anulado: Number(totales.anulado) || 0,
    observado: Number(totales.observado) || 0,
    porOficina: porOficina.map(row => ({ office: row.office, total: Number(row.total) }))
  };
}

module.exports = { estadisticas };
