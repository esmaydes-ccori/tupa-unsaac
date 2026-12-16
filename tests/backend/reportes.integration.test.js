/** Reportes en pantalla, PDF, Excel y CSV (INTEGRACIÓN con MySQL real). */
const leerPdf = require('pdf-parse');
const { pool, request, app, voucherAleatorio, login, registrar, cambiarEstado } = require('./helpers/api');
const { construirFiltros } = require('../../backend/src/repositories/solicitudRepository');

// Periodo propio y lejano: aísla estos expedientes de los demás de la base.
const DIA = '2001-03-15';
let admin; let expedientes;

const pedir = (ruta, consulta = {}, token = admin) => request(app).get(`/api/reportes${ruta}`).query(consulta)
  .set('Authorization', `Bearer ${token}`).buffer(true).parse((res, cb) => {
    const partes = [];
    res.on('data', p => partes.push(p));
    res.on('end', () => cb(null, Buffer.concat(partes)));
  });
const resumen = async consulta => JSON.parse((await pedir('', consulta)).body.toString());

/** Reubica en el tiempo un expediente: registro, pago y movimientos (en horas desde el registro). */
async function fechar(id, registro, { pago, historial = [] } = {}) {
  const [[{ interno }]] = await pool.query('SELECT nidtsolicitudtramite AS interno FROM tsolicitudtramite WHERE cidtsolicitudtramite = ?', [id]);
  await pool.query(
    'UPDATE tsolicitudtramite SET dfecharegistro = ?, dfechapago = IF(? IS NULL, dfechapago, ? + INTERVAL ? HOUR) WHERE nidtsolicitudtramite = ?',
    [registro, pago ?? null, registro, pago ?? 0, interno]
  );
  const [movimientos] = await pool.query('SELECT nidthistorial AS h FROM tsolicitudtramitehistorial WHERE nidtsolicitudtramite = ? ORDER BY 1', [interno]);
  for (let i = 0; i < historial.length; i += 1) {
    await pool.query('UPDATE tsolicitudtramitehistorial SET dfecha = ? + INTERVAL ? HOUR WHERE nidthistorial = ?', [registro, historial[i], movimientos[i].h]);
  }
  return interno;
}

async function crear(pasos) {
  const { id } = await registrar({ voucher: voucherAleatorio(), archivos: 1 });
  for (const paso of pasos) {
    const res = await cambiarEstado(admin, id, paso);
    if (res.status !== 200) throw new Error(res.body.error);
  }
  return id;
}

beforeAll(async () => {
  admin = await login('ADMIN');
  const a = await crear([{ estado: 'PAGADO' }, { estado: 'CERRADO' }]);
  const b = await crear([{ estado: 'PAGADO' }, { estado: 'OBSERVADO', observacion: 'x' }, { estado: 'EN PROCESO' }, { estado: 'CERRADO' }]);
  const anulado = await crear([{ estado: 'PAGADO' }, { estado: 'ANULADO', observacion: 'x' }]);
  const tardio = await crear([{ estado: 'PAGADO' }]);
  const vecino = await crear([]);
  expedientes = [
    await fechar(a, `${DIA} 00:00:00`, { pago: 24, historial: [0, 24, 48] }),
    await fechar(b, `${DIA} 23:59:59`, { pago: 72, historial: [0, 72, 80, 92, 144] }),
    await fechar(anulado, `${DIA} 10:00:00`, { pago: 48 }),
    await fechar(tardio, `${DIA} 11:00:00`, { pago: -100 }),
    await fechar(vecino, '2001-03-16 00:00:00')
  ];
}, 30000);

afterAll(async () => {
  for (const tabla of ['tcomisionbancoaplicacion', 'tsolicitudtramitedetalle', 'tsolicitudtramite']) {
    await pool.query(`DELETE FROM ${tabla} WHERE nidtsolicitudtramite IN (?)`, [expedientes]);
  }
  await pool.end();
});

describe('cálculo del reporte', () => {
  const dia = { desde: DIA, hasta: DIA };

  test('incluye el día completo y deja fuera el siguiente', async () => {
    expect((await resumen(dia)).totales.total).toBe(4);
    expect((await resumen({ desde: DIA, hasta: '2001-03-16' })).totales.total).toBe(5);
  });

  test('los ingresos no cuentan los anulados', async () => {
    const r = await resumen(dia);
    const monto = r.porTramite[0].ingresos / r.porTramite[0].pagos;
    expect(r.totales).toMatchObject({ cerrados: 2, pagos: 3 });
    expect(r.totales.ingresos).toBeCloseTo(monto * 3, 2);
  });

  test('promedia tiempos reales y excluye los registrados después de pagarse', async () => {
    const { tiempos } = await resumen(dia);
    expect(tiempos.pago).toEqual({ dias: 2, muestra: 3, excluidos: 1 }); // (1 + 3 + 2) / 3
    expect(tiempos.cierre).toEqual({ dias: 4, muestra: 2, sinFecha: 0 }); // (2 + 6) / 2
    expect(tiempos.subsanacion).toEqual({ dias: 0.5, muestra: 1 });
  });

  test('sin datos responde null, no cero', async () => {
    const r = await resumen({ desde: '1990-01-01', hasta: '1990-01-02' });
    expect(r.totales).toEqual({ total: 0, cerrados: 0, pagos: 0, ingresos: 0 });
    expect(r.tiempos.pago.dias).toBeNull();
  });

  test('por estado, oficina y trámite suman el total', async () => {
    const r = await resumen();
    const sumar = (lista, campo) => lista.reduce((s, f) => s + f[campo], 0);
    for (const lista of [r.porEstado, r.porOficina, r.porTramite]) expect(sumar(lista, 'total')).toBe(r.totales.total);
    for (const lista of [r.porOficina, r.porTramite]) expect(sumar(lista, 'ingresos')).toBeCloseTo(r.totales.ingresos, 2);
  });

  test('filtra por estado y por oficina', async () => {
    expect((await resumen({ ...dia, estado: 'ANULADO' })).porEstado).toEqual([{ estado: 'ANULADO', total: 1 }]);
    const { body } = await request(app).get('/api/unidades');
    const partes = await Promise.all(['0', ...body.unidades.map(u => u.id)].map(officeId => resumen({ officeId })));
    expect(partes.reduce((s, p) => s + p.totales.total, 0)).toBe((await resumen()).totales.total);
  });

  test.each([
    [{ desde: '2026-02-30' }], [{ desde: '2026-05-02', hasta: '2026-05-01' }], [{ estado: 'OTRO' }], [{ officeId: '999' }], [{ officeId: 'x' }]
  ])('rechaza %j', async consulta => {
    expect((await pedir('', consulta)).status).toBe(400);
  });

  test('construirFiltros sin filtros no agrega condiciones', () => {
    expect(construirFiltros()).toEqual({ where: '', params: [] });
  });
});

describe('archivos', () => {
  const dia = { desde: DIA, hasta: DIA };

  test('el PDF trae los totales y ningún dato personal', async () => {
    const res = await pedir('/exportar/pdf', dia);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/filename="Reporte_TUPA_\d{4}-\d{2}-\d{2}\.pdf"/);
    const { text } = await leerPdf(res.body);
    expect(text).toContain('Del 15/03/2001 al 15/03/2001');
    expect(text).toContain('2.00 días');
    expect(text).not.toContain('Mamani');
  });

  test('el PDF sin resultados es válido', async () => {
    const { body } = await pedir('/exportar/pdf', { desde: '1990-01-01', hasta: '1990-01-02' });
    const { text } = await leerPdf(body);
    expect(text).toContain('No hay expedientes con estos filtros');
  });

  test('el Excel se puede leer y sus datos conservan el tipo', async () => {
    const { default: leerExcel } = await import('read-excel-file/node');
    const hojas = await leerExcel((await pedir('/exportar/xlsx', dia)).body);
    expect(hojas.map(h => h.sheet)).toEqual(['Resumen', 'Por trámite', 'Expedientes']);
    const [resumenHoja, , detalle] = hojas.map(h => h.data);
    expect(resumenHoja.find(f => f[0] === 'Expedientes')[1]).toBe(4);
    expect(detalle).toHaveLength(5);
    expect(typeof detalle[1][6]).toBe('number');
    expect(detalle[1][1]).toMatch(/^79\d{6}$/); // el DNI es texto: no pierde ceros
    expect(detalle.slice(1).map(f => f[9].toISOString())).toContain('2001-03-15T23:59:59.000Z');
  });

  test('el CSV respeta los filtros', async () => {
    const texto = (await pedir('/exportar/csv', dia)).body.toString();
    expect(texto.startsWith('﻿ID Tramite')).toBe(true);
    expect(texto.trim().split('\n')).toHaveLength(5);
  });

  test('un formato desconocido responde 404', async () => {
    expect((await pedir('/exportar/doc')).status).toBe(404);
    expect((await pedir('/exportar/constructor')).status).toBe(404);
  });

  test('cada descarga queda en el historial de cambios', async () => {
    await pedir('/exportar/pdf', dia);
    const { body } = await request(app).get('/api/mantenimiento/auditoria').set('Authorization', `Bearer ${admin}`);
    expect(body.registros[0]).toMatchObject({ accion: 'EXPORTAR', entidad: 'REPORTE', identificador: 'PDF', usuario: 'ADMIN' });
  });

  test('solo exportan el administrador y Tesorería', async () => {
    const [utd, caja, tesoreria] = await Promise.all(['UTD_DEMO', 'CAJA_DEMO', 'TESOR_DEMO'].map(login));
    for (const token of [utd, caja]) {
      expect((await pedir('', dia, token)).status).toBe(403);
      expect((await pedir('/exportar/xlsx', dia, token)).status).toBe(403);
    }
    expect((await pedir('/exportar/xlsx', dia, tesoreria)).status).toBe(200);
  });
});
