const { TITULO, AVISO, AVISO_DEMO, describirFiltros, describirTiempos } = require('./formato');

const SOLES = '"S/" #,##0.00';
const VINO = '#7B1828';

// Las cabeceras que empiezan con # son de columnas numéricas: van a la derecha.
const cabecera = textos => textos.map(t => ({ value: t.replace('#', ''), align: t.startsWith('#') ? 'right' : 'left', fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: VINO, wrap: true, alignVertical: 'center' }));
const seccion = value => [{ value, fontWeight: 'bold', fontSize: 13, textColor: VINO }];
const cel = value => ({ value: value === null || value === '' ? undefined : value, wrap: typeof value === 'string', alignVertical: 'top' });
const n = value => ({ value, type: Number, format: '#,##0', alignVertical: 'top' });
const dinero = value => ({ value, type: Number, format: SOLES, alignVertical: 'top' });
const decimal = value => (value === null ? { value: 'Sin datos', align: 'right', alignVertical: 'top' } : { value, type: Number, format: '0.00', alignVertical: 'top' });

// La fecha se guarda tal como está en la base, sin cambio de zona horaria.
const fechaHora = valor => (valor
  ? { value: new Date(`${valor.replace(' ', 'T')}Z`), type: Date, format: 'dd/mm/yyyy hh:mm', alignVertical: 'top' }
  : cel(''));

function hojaResumen({ demostracion, filtros, totales, tiempos, porEstado, porOficina }) {
  return {
    sheet: 'Resumen',
    columns: [{ width: 42 }, { width: 24 }, { width: 14 }, { width: 14 }, { width: 18 }],
    data: [
      [{ value: TITULO, fontWeight: 'bold', fontSize: 16, textColor: VINO }],
      [{ value: AVISO, textColor: '#666666' }],
      ...(demostracion ? [[{ value: AVISO_DEMO, fontWeight: 'bold', textColor: '#B45309' }]] : []),
      [],
      ...describirFiltros(filtros).map(([nombre, valor]) => [{ value: nombre, fontWeight: 'bold' }, cel(valor)]),
      [],
      seccion('Totales'),
      [cel('Expedientes'), n(totales.total)],
      [cel('Cerrados'), n(totales.cerrados)],
      [cel('Pagos validados'), n(totales.pagos)],
      [cel('Ingresos validados (sin anulados)'), dinero(totales.ingresos)],
      [],
      seccion('Tiempos promedio'),
      cabecera(['Tramo', '#Días', '#Muestra', 'Nota']),
      ...describirTiempos(tiempos).map((t, i) => [
        cel(t.nombre), decimal([tiempos.pago, tiempos.cierre, tiempos.subsanacion][i].dias), n(t.muestra), { value: t.nota || undefined }
      ]),
      [],
      seccion('Por estado'),
      cabecera(['Estado', '#Expedientes']),
      ...porEstado.map(e => [cel(e.estado), n(e.total)]),
      [],
      seccion('Por oficina'),
      cabecera(['Oficina', '#Expedientes', '#Cerrados', '#Pagos', '#Ingresos']),
      ...porOficina.map(o => [cel(o.oficina), n(o.total), n(o.cerrados), n(o.pagos), dinero(o.ingresos)])
    ]
  };
}

const hojaTramites = porTramite => ({
  sheet: 'Por trámite',
  stickyRowsCount: 1,
  columns: [{ width: 18 }, { width: 60 }, { width: 13 }, { width: 11 }, { width: 11 }, { width: 18 }, { width: 14 }, { width: 14 }],
  data: [
    cabecera(['Código', 'Trámite', '#Expedientes', '#Cerrados', '#Pagos', '#Ingresos', '#Días hasta el pago', '#Días hasta el cierre']),
    ...porTramite.map(t => [
      cel(t.codigo), cel(t.tramite), n(t.total), n(t.cerrados), n(t.pagos), dinero(t.ingresos), decimal(t.pago.dias), decimal(t.cierre.dias)
    ])
  ]
});

const hojaExpedientes = expedientes => ({
  sheet: 'Expedientes',
  stickyRowsCount: 1,
  columns: [12, 11, 14, 34, 60, 30, 14, 14, 22, 18, 18, 15].map(width => ({ width })),
  data: [
    cabecera(['Código', 'DNI', 'Código alumno', 'Solicitante', 'Trámite', 'Oficina', '#Monto', 'Voucher', 'Estado', '#Registro', '#Pago', 'Recibo']),
    ...expedientes.map(r => [
      cel(r.id), cel(r.dni), cel(r.codigoAlumno), cel(`${r.nombres} ${r.apellidoPaterno} ${r.apellidoMaterno || ''}`.trim()),
      cel(r.procedureName), cel(r.office), dinero(r.monto), cel(r.voucher), cel(r.status),
      fechaHora(r.fechaRegistro), fechaHora(r.fechaPago), cel(r.numeroRecibo)
    ])
  ]
});

async function crearExcel(reporte, expedientes) {
  const { default: escribir } = await import('write-excel-file/node');
  return escribir([hojaResumen(reporte), hojaTramites(reporte.porTramite), hojaExpedientes(expedientes)], { fontFamily: 'Calibri', fontSize: 11 }).toBuffer();
}

module.exports = { crearExcel };
