/** Caso de uso: Cambiar estado con trazabilidad (INTEGRACIÓN con MySQL real). */
const { pool, request, app, voucherAleatorio, login, registrar, cambiarEstado, rastrear, verEnBandeja } = require('./helpers/api');

let admin; let utd; let caja;
beforeAll(async () => { [admin, utd, caja] = await Promise.all(['ADMIN', 'UTD_DEMO', 'CAJA_DEMO'].map(login)); });
afterAll(() => pool.end());

describe('PATCH /api/solicitudes/:id/estado (integración)', () => {
  test('sin sesión responde 401', async () => {
    const { id } = await registrar();
    expect((await request(app).patch(`/api/solicitudes/${id}/estado`).send({ estado: 'EN PROCESO' })).status).toBe(401);
  });

  test('recorrido completo entre UTD y Caja, con historial', async () => {
    const voucher = voucherAleatorio();
    const { id, dni } = await registrar({ voucher, archivos: 1 });
    expect((await cambiarEstado(utd, id, { estado: 'EN PROCESO' })).status).toBe(200);
    const pago = await cambiarEstado(caja, id, { estado: 'PAGADO' });
    expect(pago.body).toMatchObject({ status: 'PAGADO', voucher });
    expect(pago.body.numeroRecibo).toMatch(/^\d{4}-\d{7}$/);
    expect((await cambiarEstado(utd, id, { estado: 'CERRADO', observacion: 'Constancia lista' })).status).toBe(200);

    const { body } = await rastrear(id, dni);
    expect(body.history.map(h => h.status)).toEqual(['CERRADO', 'PAGADO', 'EN PROCESO', 'SOLICITADO']);
    expect(body.history[0].descripcion).toBe('Constancia lista');
    expect((await cambiarEstado(admin, id, { estado: 'EN PROCESO' })).status).toBe(409);
  });

  test('al validar el pago conserva el voucher, y estado e historial coinciden', async () => {
    const voucher = voucherAleatorio();
    const { id, dni } = await registrar({ voucher });
    const res = await cambiarEstado(caja, id, { estado: 'PAGADO' });
    expect(res.body).toMatchObject({ status: 'PAGADO SIN ADJUNTO', voucher });
    expect((await rastrear(id, dni)).body.history[0].status).toBe('PAGADO SIN ADJUNTO');
  });

  test('cada perfil solo asigna los estados que le corresponden', async () => {
    const { id } = await registrar({ voucher: voucherAleatorio() });
    expect((await cambiarEstado(caja, id, { estado: 'EN PROCESO' })).status).toBe(403);
    expect((await cambiarEstado(utd, id, { estado: 'PAGADO' })).status).toBe(403);
    const oti = await login('OTI_DEMO');
    expect((await cambiarEstado(oti, id, { estado: 'EN PROCESO' })).status).toBe(403);
    expect((await verEnBandeja(caja, id)).transiciones).toEqual(['PAGADO']);
    expect((await verEnBandeja(oti, id)).transiciones).toEqual([]);
  });

  test('dos operadores a la vez: solo uno lo consigue y el otro recibe un aviso', async () => {
    const { id, dni } = await registrar();
    const respuestas = await Promise.all([
      cambiarEstado(utd, id, { estado: 'EN PROCESO', estadoEsperado: 'SOLICITADO' }),
      cambiarEstado(admin, id, { estado: 'ANULADO', observacion: 'Duplicado', estadoEsperado: 'SOLICITADO' })
    ]);
    expect(respuestas.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await rastrear(id, dni)).body.history).toHaveLength(2);
  });

  test('10 pagos simultáneos reciben recibos distintos', async () => {
    const expedientes = await Promise.all(Array.from({ length: 10 }, () => registrar({ voucher: voucherAleatorio() })));
    const pagos = await Promise.all(expedientes.map(({ id }) => cambiarEstado(caja, id, { estado: 'PAGADO' })));
    expect(new Set(pagos.map(p => p.body.numeroRecibo)).size).toBe(10);
  });

  test('un expediente inexistente responde 404', async () => {
    expect((await cambiarEstado(admin, 'NO-EXISTE', { estado: 'EN PROCESO' })).status).toBe(404);
  });
});
