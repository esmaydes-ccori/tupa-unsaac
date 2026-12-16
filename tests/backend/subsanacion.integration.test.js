/** Caso de uso: Observar y subsanar un expediente (INTEGRACIÓN con MySQL real). */
const { pool, request, app, PDF, dniAleatorio, voucherAleatorio, login, registrar, cambiarEstado, rastrear, verEnBandeja } = require('./helpers/api');

let admin; let utd; let caja;
beforeAll(async () => { [admin, utd, caja] = await Promise.all(['ADMIN', 'UTD_DEMO', 'CAJA_DEMO'].map(login)); });
afterAll(() => pool.end());

function subsanar(id, campos, archivo) {
  const peticion = request(app).post(`/api/solicitudes/${id}/subsanacion`);
  Object.entries(campos).forEach(([c, v]) => peticion.field(c, v));
  return archivo ? peticion.attach('files', PDF, { filename: 'corregido.pdf', contentType: 'application/pdf' }) : peticion;
}
async function observado(opciones = {}) {
  const expediente = await registrar(opciones);
  await cambiarEstado(utd, expediente.id, { estado: 'EN PROCESO' });
  const res = await cambiarEstado(utd, expediente.id, { estado: 'OBSERVADO', observacion: 'El DNI no se lee' });
  expect(res.body.status).toBe('OBSERVADO');
  return expediente;
}

describe('observación y subsanación', () => {
  test('el solicitante ve el motivo, subsana y el expediente vuelve a revisión', async () => {
    const { id, dni } = await observado({ archivos: 1 });
    expect((await rastrear(id, dni)).body.history[0]).toMatchObject({ status: 'OBSERVADO', descripcion: 'El DNI no se lee' });
    const res = await subsanar(id, { dni, comentario: 'Adjunto uno legible' }, true);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('EN PROCESO');
    const enBandeja = await verEnBandeja(utd, id);
    expect(enBandeja.files).toHaveLength(2);
    const { body } = await request(app).get(`/api/solicitudes/${id}/historial`).set('Authorization', `Bearer ${utd}`);
    expect(body.historial[0]).toMatchObject({ status: 'EN PROCESO', usuario: 'Solicitante' });
    expect(body.historial[0].descripcion).toContain('Adjunto uno legible');
    expect(body.historial[1].usuario).toBe('UTD_DEMO');
  });

  test('se puede observar más de una vez', async () => {
    const { id, dni } = await observado();
    for (let i = 0; i < 2; i += 1) {
      expect((await subsanar(id, { dni, comentario: 'Listo' })).status).toBe(201);
      expect((await cambiarEstado(utd, id, { estado: 'OBSERVADO', observacion: 'Aún falta' })).status).toBe(200);
    }
  });

  test('un pago ya validado no se pierde al observar y subsanar', async () => {
    const voucher = voucherAleatorio();
    const { id, dni } = await registrar({ voucher });
    const pago = await cambiarEstado(caja, id, { estado: 'PAGADO' });
    expect(pago.body.status).toBe('PAGADO SIN ADJUNTO');
    await cambiarEstado(utd, id, { estado: 'OBSERVADO', observacion: 'Falta adjuntar los requisitos' });
    expect((await subsanar(id, { dni, voucher: voucherAleatorio() })).status).toBe(409);
    expect((await subsanar(id, { dni }, true)).body.status).toBe('PAGADO');
    expect(await verEnBandeja(admin, id)).toMatchObject({ voucher, numeroRecibo: pago.body.numeroRecibo });
  });

  test('permite corregir un voucher aún no validado, sin repetir el de otro', async () => {
    const usado = voucherAleatorio();
    await registrar({ voucher: usado });
    const propio = voucherAleatorio();
    const { id, dni } = await observado({ voucher: propio });
    expect((await subsanar(id, { dni, voucher: usado })).status).toBe(409);
    expect((await rastrear(id, dni)).body.status).toBe('OBSERVADO');
    const corregido = voucherAleatorio();
    expect((await subsanar(id, { dni, voucher: corregido })).status).toBe(201);
    expect((await verEnBandeja(admin, id)).voucher).toBe(corregido);
  });

  test('rechaza envíos vacíos, con otro DNI o sin observación pendiente', async () => {
    const { id, dni } = await observado();
    expect((await subsanar(id, { dni })).status).toBe(400);
    expect((await subsanar(id, { dni: dniAleatorio(), comentario: 'x' })).status).toBe(404);
    const otro = await registrar();
    expect((await subsanar(otro.id, { dni: otro.dni, comentario: 'x' })).status).toBe(409);
  });

  test('dos subsanaciones simultáneas: solo se acepta una', async () => {
    const { id, dni } = await observado();
    const r = await Promise.all([1, 2].map(() => subsanar(id, { dni, comentario: 'Doble clic' })));
    expect(r.map(x => x.status).sort()).toEqual([201, 409]);
  });

  test('la oficina puede levantar la observación; Caja no puede observar', async () => {
    const { id } = await observado();
    expect((await cambiarEstado(utd, id, { estado: 'EN PROCESO' })).body.status).toBe('EN PROCESO');
    expect((await cambiarEstado(caja, id, { estado: 'OBSERVADO', observacion: 'x' })).status).toBe(403);
    expect((await request(app).get(`/api/solicitudes/${id}/historial`)).status).toBe(401);
  });
});
