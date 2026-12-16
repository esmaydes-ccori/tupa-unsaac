/** Node y MySQL usan la hora de Perú aunque el servidor esté en UTC (INTEGRACIÓN). */
const { pool, request, app } = require('./helpers/api');

afterAll(() => pool.end());

test('NOW() de MySQL y el reloj de Node están en UTC-5', async () => {
  expect(new Date().getTimezoneOffset()).toBe(300);
  const conexiones = await Promise.all([1, 2, 3].map(() => pool.getConnection()));
  for (const conexion of conexiones) {
    const [[fila]] = await conexion.query('SELECT TIMESTAMPDIFF(MINUTE, NOW(), UTC_TIMESTAMP()) AS minutos');
    expect(fila.minutos).toBe(300);
    conexion.release();
  }
});

test('la ruta de salud responde', async () => {
  expect((await request(app).get('/api/salud')).body).toEqual({ estado: 'ok' });
});
