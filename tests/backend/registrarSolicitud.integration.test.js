/** Caso de uso: Registrar solicitud y pago (INTEGRACIÓN con MySQL real). */
const fs = require('fs');
const { UPLOAD_ROOT } = require('../../backend/src/middleware/upload');
const { pool, request, app, PDF, dniAleatorio, voucherAleatorio, login, registrar, rastrear, verEnBandeja } = require('./helpers/api');

let token;
beforeAll(async () => { token = await login('ADMIN'); });
afterAll(() => pool.end());

const contarSolicitudes = async dni => {
  const [[fila]] = await pool.query('SELECT COUNT(*) AS n FROM tsolicitudtramite WHERE ccodigosolicitante = ?', [dni]);
  return fila.n;
};

describe('POST /api/solicitudes (integración)', () => {
  test.each([0, 1, 3, 5])('registra una solicitud con %d archivo(s)', async archivos => {
    const { res, id, dni } = await registrar({ archivos });
    expect(res.status).toBe(201);
    expect((await verEnBandeja(token, id)).files).toHaveLength(archivos);
    const { body } = await rastrear(id, dni);
    expect(body.history).toHaveLength(1);
    expect(body.history[0].descripcion).toContain(`${archivos} documento(s) adjunto(s)`);
  });

  test('rechaza 6 archivos sin guardar nada', async () => {
    const antes = fs.readdirSync(UPLOAD_ROOT).length;
    const { res, dni } = await registrar({ archivos: 6 });
    expect(res.status).toBe(400);
    expect(await contarSolicitudes(dni)).toBe(0);
    expect(fs.readdirSync(UPLOAD_ROOT)).toHaveLength(antes);
  });

  test.each([
    ['un .exe', 'programa.exe', 'application/octet-stream', Buffer.from('MZ')],
    ['un HTML renombrado a .pdf', 'falso.pdf', 'application/pdf', Buffer.from('<html></html>')],
    ['un PDF renombrado a .png', 'falso.png', 'image/png', PDF]
  ])('rechaza %s y borra el archivo', async (_, filename, contentType, contenido) => {
    const antes = fs.readdirSync(UPLOAD_ROOT).length;
    const dni = dniAleatorio();
    const catalogo = await request(app).get('/api/catalogo');
    const res = await request(app).post('/api/solicitudes')
      .field('dni', dni).field('nombres', 'Ana').field('apellidoPaterno', 'Quispe')
      .field('procedureCode', catalogo.body.catalog[0].codigo)
      .attach('files', contenido, { filename, contentType });
    expect(res.status).toBe(400);
    expect(await contarSolicitudes(dni)).toBe(0);
    expect(fs.readdirSync(UPLOAD_ROOT)).toHaveLength(antes);
  });

  test('si falla un paso intermedio no queda nada guardado', async () => {
    const repo = require('../../backend/src/repositories/solicitudRepository');
    const espia = jest.spyOn(repo, 'insertarHistorial').mockRejectedValueOnce(new Error('fallo simulado'));
    const consola = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { res, dni } = await registrar({ archivos: 2 });
    espia.mockRestore();
    consola.mockRestore();
    expect(res.status).toBe(500);
    expect(await contarSolicitudes(dni)).toBe(0);
    const [[fila]] = await pool.query('SELECT COUNT(*) AS n FROM tsolicitante WHERE ccodigosolicitante = ?', [dni]);
    expect(fila.n).toBe(0);
  });

  test('20 registros simultáneos: todos se guardan y con números distintos', async () => {
    const resultados = await Promise.all(Array.from({ length: 20 }, () => registrar()));
    expect(resultados.map(r => r.res.status)).toEqual(Array(20).fill(201));
    expect(new Set(resultados.map(r => r.res.body.numeroTramite)).size).toBe(20);
  });

  test('el mismo voucher enviado a la vez solo se acepta una vez', async () => {
    const voucher = voucherAleatorio();
    const resultados = await Promise.all(Array.from({ length: 4 }, () => registrar({ voucher })));
    expect(resultados.map(r => r.res.status).sort()).toEqual([201, 409, 409, 409]);
  });

  test('una solicitud nueva con el mismo DNI no cambia el contacto de la anterior', async () => {
    const primera = await registrar({ correo: 'titular@unsaac.edu.pe', telefono: '984000001' });
    await registrar({ dni: primera.dni, correo: 'otro@example.com', telefono: '999999999' });
    expect(await verEnBandeja(token, primera.id)).toMatchObject({ email: 'titular@unsaac.edu.pe', phone: '984000001' });
  });
});

describe('POST /api/solicitudes/:id/pago (integración)', () => {
  const pagar = (id, dni, voucher) => request(app).post(`/api/solicitudes/${id}/pago`)
    .field('dni', dni).field('voucher', voucher).attach('files', PDF, { filename: 'voucher.pdf', contentType: 'application/pdf' });

  test('agrega el voucher al mismo expediente, sin crear otro', async () => {
    const { id, dni } = await registrar();
    const voucher = voucherAleatorio();
    const res = await pagar(id, dni, voucher);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id, pagoRegistrado: true });
    expect(await contarSolicitudes(dni)).toBe(1);
    const enBandeja = await verEnBandeja(token, id);
    expect(enBandeja.voucher).toBe(voucher);
    expect(enBandeja.files).toHaveLength(1);
  });

  test('rechaza otro DNI, un segundo voucher, uno repetido y un trámite gratuito', async () => {
    const { id, dni } = await registrar();
    const voucher = voucherAleatorio();
    expect((await pagar(id, dniAleatorio(), voucher)).status).toBe(404);
    expect((await pagar(id, dni, voucher)).status).toBe(201);
    expect((await pagar(id, dni, voucherAleatorio())).status).toBe(409);
    const otro = await registrar();
    expect((await pagar(otro.id, otro.dni, voucher)).status).toBe(409);
    const gratis = await registrar({ conCosto: false });
    expect((await pagar(gratis.id, gratis.dni, voucherAleatorio())).status).toBe(409);
  });
});
