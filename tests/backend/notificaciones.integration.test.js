/**
 * Notificaciones por correo (INTEGRACIÓN): MySQL real y un servidor SMTP real
 * que se levanta en esta misma prueba. No sale ningún correo a Internet.
 */
const { SMTPServer } = require('smtp-server');
const env = require('../../backend/src/config/env');
const { procesarPendientes } = require('../../backend/src/services/notificacionService');
const { pool, request, app, login, registrar, cambiarEstado } = require('./helpers/api');

const recibidos = [];
let servidor; let admin; let rechazar = false;

beforeAll(async () => {
  servidor = new SMTPServer({
    authOptional: true,
    disabledCommands: ['STARTTLS'],
    onRcptTo: (direccion, sesion, cb) => cb(rechazar ? new Error('Buzón no disponible') : null),
    onData(flujo, sesion, cb) {
      const partes = [];
      flujo.on('data', p => partes.push(p));
      flujo.on('end', () => {
        recibidos.push({ para: sesion.envelope.rcptTo.map(r => r.address), crudo: Buffer.concat(partes).toString() });
        cb();
      });
    }
  });
  await new Promise(listo => servidor.listen(0, '127.0.0.1', listo));
  Object.assign(env.correo, { host: '127.0.0.1', puerto: servidor.server.address().port, usuario: '', clave: '', remitente: 'tupa@example.com' });
  admin = await login('ADMIN');
});
beforeEach(() => { rechazar = false; recibidos.length = 0; });
afterAll(async () => {
  env.correo.host = '';
  await new Promise(listo => servidor.close(listo));
  await pool.end();
});

const correoUnico = () => `prueba${Date.now()}${Math.floor(Math.random() * 1e6)}@example.com`;
async function avisos(correo) {
  const [filas] = await pool.query(
    'SELECT nidtnotificacion AS id, cestadotramite AS tramite, cestado AS estado, nintentos AS intentos, cerror AS error, cmensaje AS mensaje FROM tnotificacion WHERE cdestinatario = ? ORDER BY 1', [correo]
  );
  return filas;
}
const enviar = async correo => { for (const { id } of await avisos(correo)) await procesarPendientes({ id }); };
const texto = ({ crudo }) => {
  const [, cuerpo] = crudo.split(/\r\n\r\n([\s\S]*)/);
  if (/base64/i.test(crudo)) return Buffer.from(cuerpo, 'base64').toString();
  const bytes = cuerpo.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return Buffer.from(bytes, 'latin1').toString('utf8');
};

describe('notificaciones por correo', () => {
  test('envía un correo al registrar y en cada cambio de estado', async () => {
    const correo = correoUnico();
    const { id, dni } = await registrar({ correo });
    await cambiarEstado(admin, id, { estado: 'EN PROCESO' });
    await cambiarEstado(admin, id, { estado: 'OBSERVADO', observacion: 'Falta la firma' });
    await request(app).post(`/api/solicitudes/${id}/subsanacion`).field('dni', dni).field('comentario', 'Firmado');
    await cambiarEstado(admin, id, { estado: 'ANULADO', observacion: 'Desistió' });
    await enviar(correo);

    expect((await avisos(correo)).map(a => [a.tramite, a.estado])).toEqual(
      ['SOLICITADO', 'EN PROCESO', 'OBSERVADO', 'EN PROCESO', 'ANULADO'].map(e => [e, 'ENVIADA'])
    );
    expect(recibidos).toHaveLength(5);
    expect(recibidos.every(r => r.para[0] === correo)).toBe(true);
    expect(texto(recibidos[2])).toContain('Falta la firma');
    expect(texto(recibidos[2])).toContain(id);
    const todo = recibidos.map(texto).join();
    expect(todo).not.toContain(dni);
    expect(todo).not.toContain('Mamani');
  });

  test('no envía dos veces el mismo aviso aunque haya dos procesos', async () => {
    const correo = correoUnico();
    await registrar({ correo });
    const [{ id }] = await avisos(correo);
    await Promise.all([1, 2, 3].map(() => procesarPendientes({ id })));
    expect(recibidos).toHaveLength(1);
  });

  test('si el correo falla, el trámite se guarda, se reintenta y al quinto intento queda FALLIDA', async () => {
    rechazar = true;
    const correo = correoUnico();
    const { res } = await registrar({ correo });
    expect(res.status).toBe(201);
    const [{ id }] = await avisos(correo);
    for (let intento = 1; intento <= 5; intento += 1) {
      await procesarPendientes({ id });
      expect((await avisos(correo))[0]).toMatchObject({ estado: intento < 5 ? 'PENDIENTE' : 'FALLIDA', intentos: intento });
      await procesarPendientes({ id }); // aún no toca: no cuenta como intento
      await pool.query('UPDATE tnotificacion SET dproximointento = NOW() WHERE nidtnotificacion = ?', [id]);
    }
    expect((await avisos(correo))[0].error).toContain('Buzón no disponible');

    rechazar = false;
    const reenvio = () => request(app).post(`/api/mantenimiento/notificaciones/${id}/reenviar`).set('Authorization', `Bearer ${admin}`);
    expect((await reenvio()).body.estado).toBe('ENVIADA');
    expect(recibidos).toHaveLength(1);
    expect((await reenvio()).status).toBe(404);
  });

  test('un cambio rechazado no genera aviso', async () => {
    const correo = correoUnico();
    const { id } = await registrar({ correo });
    await cambiarEstado(admin, id, { estado: 'CERRADO' });
    expect(await avisos(correo)).toHaveLength(1);
  });

  test('limita los avisos de registro a un mismo correo', async () => {
    const correo = correoUnico();
    for (let i = 0; i < 7; i += 1) expect((await registrar({ correo })).res.status).toBe(201);
    expect((await avisos(correo)).filter(a => a.estado === 'PENDIENTE')).toHaveLength(5);
    await enviar(correo);
    expect(recibidos).toHaveLength(5);
  });

  test('sin servidor configurado registra el aviso como OMITIDA, y sin correo no registra nada', async () => {
    const { host } = env.correo;
    env.correo.host = '';
    try {
      const correo = correoUnico();
      await registrar({ correo });
      expect((await avisos(correo))[0].estado).toBe('OMITIDA');
      expect(await procesarPendientes()).toBe(0);
    } finally {
      env.correo.host = host;
    }
    const { id } = await registrar();
    const [filas] = await pool.query('SELECT 1 FROM tnotificacion n JOIN tsolicitudtramite s USING (nidtsolicitudtramite) WHERE s.cidtsolicitudtramite = ?', [id]);
    expect(filas).toHaveLength(0);
  });
});
