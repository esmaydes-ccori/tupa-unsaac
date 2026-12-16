/** Privacidad, permisos, bandeja y reportes (INTEGRACIÓN con MySQL real). */
const { pool, request, app, PDF, dniAleatorio, login, registrar, rastrear, verEnBandeja } = require('./helpers/api');

let admin; let caja;
beforeAll(async () => { [admin, caja] = await Promise.all(['ADMIN', 'CAJA_DEMO'].map(login)); });
afterAll(() => pool.end());
const get = (ruta, token) => {
  const peticion = request(app).get(ruta);
  return token ? peticion.set('Authorization', `Bearer ${token}`) : peticion;
};

describe('rastreo público', () => {
  test('exige código y DNI correctos a la vez', async () => {
    const { id, dni } = await registrar();
    expect((await rastrear(id, dni)).status).toBe(200);
    expect((await rastrear(id, dniAleatorio())).status).toBe(404);
    expect((await rastrear(id)).status).toBe(400);
    expect((await get(`/api/solicitudes/rastreo?q=${dni}`)).status).toBe(400);
    expect((await get(`/api/solicitudes/rastreo?codigo[a]=1&dni=${dni}`)).status).toBe(400);
  });

  test('no revela datos personales ni archivos', async () => {
    const { id, dni } = await registrar({ archivos: 1, correo: 'privado@unsaac.edu.pe', telefono: '984111222', voucher: `P${Date.now() % 1e8}` });
    const { body } = await rastrear(id, dni);
    expect(Object.keys(body).sort()).toEqual([
      'fechaRegistro', 'history', 'id', 'monto', 'numeroTramite', 'office', 'pagoRegistrado', 'procedureCode', 'procedureName', 'status'
    ]);
    expect(JSON.stringify(body)).not.toMatch(/privado@|984111222|Mamani|\.pdf/);
  });

  test('bloquea a quien prueba códigos al azar', async () => {
    let ultimo;
    for (let i = 0; i < 32; i += 1) ultimo = await rastrear(`ZZZ${i}`, '70000000');
    expect(ultimo.status).toBe(429);
  });
});

describe('archivos adjuntos', () => {
  test('solo se descargan con sesión y desde su propio expediente', async () => {
    const { id } = await registrar({ archivos: 1 });
    const otro = await registrar({ archivos: 1 });
    const { archivo } = (await verEnBandeja(admin, id)).files[0];
    expect((await get(`/uploads/${archivo}`)).status).toBe(404);
    expect((await get(`/api/solicitudes/${id}/archivos/${archivo}`)).status).toBe(401);
    expect((await get(`/api/solicitudes/${otro.id}/archivos/${archivo}`, admin)).status).toBe(404);
    expect((await get(`/api/solicitudes/${id}/archivos/..%2F.env`, admin)).status).toBe(404);
    const descarga = await get(`/api/solicitudes/${id}/archivos/${archivo}`, admin);
    expect(descarga.status).toBe(200);
    expect(descarga.headers['content-type']).toContain('application/pdf');
    expect(descarga.body.equals(PDF)).toBe(true);
  });
});

describe('permisos, bandeja y estadísticas', () => {
  test('Recaudación no ve estadísticas ni exporta', async () => {
    expect((await get('/api/dashboard/stats', caja)).status).toBe(403);
    expect((await get('/api/reportes/exportar/csv', caja)).status).toBe(403);
    expect((await get('/api/dashboard/stats')).status).toBe(401);
  });

  test('el gráfico por oficina suma lo mismo que el total', async () => {
    const { body } = await get('/api/dashboard/stats', admin);
    expect(body.porOficina.reduce((suma, o) => suma + o.total, 0)).toBe(body.total);
  });

  test('la paginación recorre todos los expedientes sin repetir', async () => {
    const primera = (await get('/api/solicitudes?porPagina=100', admin)).body;
    const ids = new Set(primera.resultados.map(r => r.internalId));
    for (let p = 2; p <= primera.paginas; p += 1) {
      (await get(`/api/solicitudes?porPagina=100&pagina=${p}`, admin)).body.resultados.forEach(r => ids.add(r.internalId));
    }
    expect(ids.size).toBe(primera.total);
  });

  test('los filtros por oficina reparten el total', async () => {
    const { unidades } = (await get('/api/unidades')).body;
    const totales = await Promise.all([0, ...unidades.map(u => u.id)]
      .map(async id => (await get(`/api/solicitudes?officeId=${id}`, admin)).body.total));
    expect(totales.reduce((a, b) => a + b, 0)).toBe((await get('/api/solicitudes', admin)).body.total);
  });

  test('el CSV incluye todos los expedientes', async () => {
    const res = await get('/api/reportes/exportar/csv', admin);
    const { total } = (await get('/api/solicitudes', admin)).body;
    expect(res.text.trim().split(/\n(?=")/)).toHaveLength(total + 1);
  });
});

describe('inicio de sesión', () => {
  test('rechaza objetos en lugar de texto y bloquea tras 10 fallos', async () => {
    const entrar = cuerpo => request(app).post('/api/auth/login').send(cuerpo);
    expect((await entrar({ clogin: { clogin: 1 }, password: 'x' })).status).toBe(400);
    let ultimo;
    for (let i = 0; i < 11; i += 1) ultimo = await entrar({ clogin: 'ADMIN', password: `mala-${i}` });
    expect(ultimo.status).toBe(429);
  });
});
