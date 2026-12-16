/** Textos comunes a la exportación en PDF y Excel. */
const TITULO = 'Reporte de trámites TUPA';
const AVISO = 'Proyecto académico. No es un documento oficial de la UNSAAC.';
const AVISO_DEMO = 'DATOS FICTICIOS DE DEMOSTRACIÓN: no corresponden a personas ni trámites reales.';

const soles = monto => `S/ ${Number(monto).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const entero = n => Number(n).toLocaleString('en-US');
const dias = ({ dias: valor }) => (valor === null ? 'Sin datos' : `${valor.toFixed(2)} días`);
const fecha = iso => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

function describirFiltros({ desde, hasta, oficina, estado }) {
  let periodo = 'Todos los registros';
  if (desde && hasta) periodo = `Del ${fecha(desde)} al ${fecha(hasta)}`;
  else if (desde) periodo = `Desde el ${fecha(desde)}`;
  else if (hasta) periodo = `Hasta el ${fecha(hasta)}`;
  return [['Periodo de registro', periodo], ['Oficina', oficina], ['Estado', estado || 'Todos']];
}

/** Cada promedio va con su muestra: sin ella, el número puede engañar. */
function describirTiempos({ pago, cierre, subsanacion }) {
  return [
    {
      nombre: 'Del registro a la validación del pago', valor: dias(pago), muestra: pago.muestra,
      nota: pago.excluidos ? `Se excluyen ${entero(pago.excluidos)} ingresados al sistema después de pagarse.` : ''
    },
    {
      nombre: 'Del registro al cierre', valor: dias(cierre), muestra: cierre.muestra,
      nota: cierre.sinFecha ? `${entero(cierre.sinFecha)} cerrados no tienen fecha de cierre registrada.` : ''
    },
    { nombre: 'De la observación a su subsanación', valor: dias(subsanacion), muestra: subsanacion.muestra, nota: '' }
  ];
}

module.exports = { TITULO, AVISO, AVISO_DEMO, soles, entero, dias, fecha, describirFiltros, describirTiempos };
