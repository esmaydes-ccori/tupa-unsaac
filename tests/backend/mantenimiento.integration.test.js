/** Módulos de mantenimiento (INTEGRACIÓN con MySQL real). */
const { pool, request, app, login, registrar, rastrear } = require('./helpers/api');

const sufijo = Date.now().toString(36).toUpperCase().slice(-6);
const codigos = []; const oficinasCreadas = []; const usuariosCreados = [];
let admin;

const api = (metodo, ruta, cuerpo, token = admin) => request(app)[metodo](`/api/mantenimiento/${ruta}`)
  .set('Authorization', `Bearer ${token}`).send(cuerpo);

const tramite = (cambios = {}) => ({
  codigo: `T-${sufijo}${codigos.length}`, denominacion: 'Constancia de prueba', descripcion: 'Descripción', codigoBanco: '',
  activo: true, requisitos: ['Primero', 'Segundo'], unidades: [1], monto: '12.50', ...cambios
});
async function crearTramite(cambios) {
  const datos = tramite(cambios);
  codigos.push(datos.codigo);
  const res = await api('post', 'tramites', datos);
  expect(res.status).toBe(201);
  return res.body;
}
const usuario = (cambios = {}) => ({
  usuario: `U${sufijo}${usuariosCreados.length}`, clave: 'Temporal1', nombres: 'Ana', apellidoPaterno: 'Quispe', apellidoMaterno: '',
  dni: '', correo: '', vigenteHasta: '', perfilId: 11, ...cambios
});
async function crearUsuario(cambios) {
  const datos = usuario(cambios);
  usuariosCreados.push(datos.usuario);
  const res = await api('post', 'usuarios', datos);
  expect(res.status).toBe(201);
  return { ...res.body, clave: datos.clave };
}
const entrar = (clogin, password) => request(app).post('/api/auth/login').send({ clogin, password });
const enCatalogo = async codigo => (await request(app).get('/api/catalogo')).body.catalog.find(t => t.codigo === codigo);
const ultimoCambio = async () => (await api('get', 'auditoria')).body.registros[0];

let perfilUtd; let perfilAdmin;
beforeAll(async () => {
  admin = await login('ADMIN');
  const { perfiles } = (await api('get', 'usuarios')).body;
  perfilUtd = perfiles.find(p => p.nombre === 'OPERADOR UTD').id;
  perfilAdmin = perfiles.find(p => p.nombre === 'ADMINISTRADOR').id;
});

afterAll(async () => {
  const [solicitudes] = await pool.query('SELECT DISTINCT nidtsolicitudtramite AS id FROM tsolicitudtramitedetalle WHERE ccodigo IN (?)', [codigos]);
  for (const { id } of solicitudes) {
    for (const tabla of ['tcomisionbancoaplicacion', 'tsolicitudtramitedetalle', 'tsolicitudtramite']) {
      await pool.query(`DELETE FROM ${tabla} WHERE nidtsolicitudtramite = ?`, [id]);
    }
  }
  for (const tabla of ['trequisitotramite', 'tunidadtramite', 'tmontotramite', 'tcatalogotramite']) {
    await pool.query(`DELETE FROM ${tabla} WHERE ccodigo IN (?)`, [codigos]);
  }
  if (oficinasCreadas.length) await pool.query('DELETE FROM tunidadorganizativa WHERE nidtunidadorganizativa IN (?)', [oficinasCreadas]);
  await pool.query('DELETE FROM tlogin WHERE clogin IN (?)', [usuariosCreados]);
  await pool.query('DELETE FROM tusuario WHERE cidtusuario IN (?)', [usuariosCreados]);
  await pool.end();
});

describe('acceso', () => {
  test('solo el administrador puede usar el mantenimiento', async () => {
    const otros = await Promise.all(['UTD_DEMO', 'CAJA_DEMO', 'TESOR_DEMO', 'OTI_DEMO'].map(login));
    for (const token of otros) {
      for (const ruta of ['tramites', 'oficinas', 'usuarios', 'auditoria']) {
        expect((await api('get', ruta, undefined, token)).status).toBe(403);
      }
      expect((await api('post', 'oficinas', { nombre: 'X' }, token)).status).toBe(403);
    }
    expect((await request(app).get('/api/mantenimiento/usuarios')).status).toBe(401);
  });
});

describe('trámites, requisitos y montos', () => {
  test('crea un trámite y aparece en el catálogo con sus requisitos en orden', async () => {
    const { codigo } = await crearTramite({ requisitos: ['Zeta', 'Alfa', 'Media'] });
    expect(await enCatalogo(codigo)).toMatchObject({ monto: 12.5, requisites: ['Zeta', 'Alfa', 'Media'], officeId: 1 });
    expect(await ultimoCambio()).toMatchObject({ usuario: 'ADMIN', accion: 'CREAR', entidad: 'TRAMITE', identificador: codigo });
  });

  test('rechaza un código repetido', async () => {
    const { codigo } = await crearTramite();
    expect((await api('post', 'tramites', tramite({ codigo }))).status).toBe(409);
  });

  test.each([
    ['código inválido', { codigo: 'a b' }], ['denominación vacía', { denominacion: ' ' }],
    ['monto negativo', { monto: '-1' }], ['monto con 3 decimales', { monto: '1.234' }], ['monto vacío', { monto: '' }],
    ['requisito vacío', { requisitos: [''] }], ['requisitos que no son lista', { requisitos: 'x' }],
    ['31 requisitos', { requisitos: Array(31).fill('x') }], ['requisito muy largo', { requisitos: ['x'.repeat(1001)] }],
    ['oficina inexistente', { unidades: [999999] }], ['oficina que no es número', { unidades: ['1'] }],
    ['visibilidad sin indicar', { activo: undefined }]
  ])('rechaza %s y no guarda nada', async (_, cambios) => {
    const datos = tramite({ codigo: `R-${sufijo}`, ...cambios });
    expect((await api('post', 'tramites', datos)).status).toBe(400);
    const [filas] = await pool.query('SELECT 1 FROM tcatalogotramite WHERE ccodigo = ?', [datos.codigo]);
    expect(filas).toHaveLength(0);
  });

  test('edita datos, requisitos y oficinas, y deja constancia del cambio', async () => {
    const { codigo } = await crearTramite();
    const res = await api('put', `tramites/${codigo}`, tramite({ denominacion: 'Nombre nuevo', requisitos: ['Único'], unidades: [2, 1, 2] }));
    expect(res.body).toMatchObject({ denominacion: 'Nombre nuevo', requisitos: ['Único'], monto: 12.5 });
    expect(res.body.unidades.map(u => u.id)).toEqual([1, 2]);
    const cambio = await ultimoCambio();
    expect(cambio.detalle).toContain('"Constancia de prueba" → "Nombre nuevo"');
    expect(cambio.detalle).not.toContain('descripcion');
  });

  test('guardar sin cambios no ensucia el historial', async () => {
    const { codigo } = await crearTramite();
    const antes = (await api('get', 'auditoria')).body.total;
    expect((await api('put', `tramites/${codigo}`, tramite())).status).toBe(200);
    expect((await api('get', 'auditoria')).body.total).toBe(antes);
  });

  test('el monto nuevo rige para expedientes nuevos y los anteriores conservan el suyo', async () => {
    const { codigo } = await crearTramite();
    const viejo = await registrar({ procedureCode: codigo });
    const res = await api('post', `tramites/${codigo}/montos`, { monto: '20' });
    expect(res.status).toBe(201);
    expect(res.body.monto).toBe(20);
    expect(res.body.montos).toHaveLength(2);
    expect(res.body.montos.filter(m => !m.hasta)).toHaveLength(1);
    const nuevo = await registrar({ procedureCode: codigo });
    expect((await rastrear(viejo.id, viejo.dni)).body.monto).toBe(12.5);
    expect((await rastrear(nuevo.id, nuevo.dni)).body.monto).toBe(20);
    expect((await api('post', `tramites/${codigo}/montos`, { monto: '20.00' })).status).toBe(409);
  });

  test('cambios de monto simultáneos dejan un solo monto vigente', async () => {
    const { codigo } = await crearTramite();
    await Promise.all([31, 32, 33, 34].map(monto => api('post', `tramites/${codigo}/montos`, { monto })));
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM tmontotramite WHERE ccodigo = ? AND dfechafin IS NULL', [codigo]);
    expect(n).toBe(1);
  });

  test('un trámite oculto sale del catálogo y no admite solicitudes', async () => {
    const { codigo } = await crearTramite();
    await api('put', `tramites/${codigo}`, tramite({ activo: false }));
    expect(await enCatalogo(codigo)).toBeUndefined();
    expect((await registrar({ procedureCode: codigo })).res.status).toBe(404);
  });

  test('elimina un trámite sin uso, pero no uno con expedientes', async () => {
    const libre = await crearTramite();
    expect((await api('delete', `tramites/${libre.codigo}`)).status).toBe(204);
    expect(await enCatalogo(libre.codigo)).toBeUndefined();

    const usado = await crearTramite();
    await registrar({ procedureCode: usado.codigo });
    expect((await api('delete', `tramites/${usado.codigo}`)).status).toBe(409);
    expect((await enCatalogo(usado.codigo)).requisites).toEqual(['Primero', 'Segundo']);
  });

  test('un trámite inexistente responde 404', async () => {
    expect((await api('put', 'tramites/NO-EXISTE', tramite())).status).toBe(404);
    expect((await api('delete', 'tramites/NO-EXISTE')).status).toBe(404);
  });
});

describe('oficinas', () => {
  test('crea, renombra, impide repetidas y elimina', async () => {
    const nombre = `Decanato ${sufijo}`;
    const creada = await api('post', 'oficinas', { nombre });
    expect(creada.status).toBe(201);
    oficinasCreadas.push(creada.body.id);
    expect((await api('post', 'oficinas', { nombre: nombre.toLowerCase() })).status).toBe(409);
    expect((await api('post', 'oficinas', { nombre: '' })).status).toBe(400);
    expect((await api('put', `oficinas/${creada.body.id}`, { nombre: `Facultad ${sufijo}` })).status).toBe(200);
    expect((await request(app).get('/api/unidades')).body.unidades.map(u => u.nombre)).toContain(`FACULTAD ${sufijo}`);
    expect((await api('delete', `oficinas/${creada.body.id}`)).status).toBe(204);
    expect((await api('delete', `oficinas/${creada.body.id}`)).status).toBe(404);
  });

  test('no elimina una oficina con trámites', async () => {
    expect((await api('delete', 'oficinas/1')).status).toBe(409);
  });
});

describe('usuarios', () => {
  test('crea una cuenta que puede ingresar con los permisos de su perfil', async () => {
    const u = await crearUsuario({ perfilId: perfilUtd });
    const sesion = await entrar(u.usuario, u.clave);
    expect(sesion.status).toBe(200);
    expect(sesion.body.user.permisos).toContain('VER_BANDEJA');
    expect(sesion.body.user.permisos).not.toContain('MANTENIMIENTO');
  });

  test.each([
    ['usuario corto', { usuario: 'ab' }], ['clave corta', { clave: 'abc1' }], ['clave sin números', { clave: 'abcdefgh' }],
    ['perfil inexistente', { perfilId: 999 }], ['correo inválido', { correo: 'x' }], ['DNI inválido', { dni: '12' }],
    ['fecha inexistente', { vigenteHasta: '2027-02-30' }], ['nombres vacíos', { nombres: '' }]
  ])('rechaza %s', async (_, cambios) => {
    expect((await api('post', 'usuarios', usuario({ usuario: `X${sufijo}`, perfilId: perfilUtd, ...cambios }))).status).toBe(400);
  });

  test('rechaza un usuario repetido', async () => {
    expect((await api('post', 'usuarios', usuario({ usuario: 'ADMIN', perfilId: perfilUtd }))).status).toBe(409);
  });

  test('ni el listado ni el historial revelan contraseñas', async () => {
    const u = await crearUsuario({ perfilId: perfilUtd });
    await api('put', `usuarios/${u.usuario}/clave`, { clave: 'Secreta99' });
    const salida = JSON.stringify([(await api('get', 'usuarios')).body, (await api('get', 'auditoria')).body]);
    expect(salida).not.toMatch(/\$2[aby]\$|Secreta99|Temporal1|contrasenia/);
  });

  test('cambiar la contraseña cierra las sesiones abiertas', async () => {
    const u = await crearUsuario({ perfilId: perfilUtd });
    const { token } = (await entrar(u.usuario, u.clave)).body;
    const me = () => request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect((await me()).status).toBe(200);
    expect((await api('put', `usuarios/${u.usuario}/clave`, { clave: 'Nueva1234' })).status).toBe(204);
    expect((await me()).status).toBe(401);
    expect((await entrar(u.usuario, 'Nueva1234')).status).toBe(200);
  });

  test('cambiar el perfil y desactivar tienen efecto inmediato', async () => {
    const u = await crearUsuario({ perfilId: perfilAdmin });
    const { token } = (await entrar(u.usuario, u.clave)).body;
    expect((await api('get', 'oficinas', undefined, token)).status).toBe(200);
    expect((await api('put', `usuarios/${u.usuario}`, usuario({ perfilId: perfilUtd }))).status).toBe(200);
    expect((await api('get', 'oficinas', undefined, token)).status).toBe(403);

    expect((await api('post', `usuarios/${u.usuario}/desactivar`)).body.activo).toBe(false);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });

  test('editar una cuenta desactivada sin tocar la fecha no la reactiva', async () => {
    const u = await crearUsuario({ perfilId: perfilUtd });
    const { vigenteHasta } = (await api('post', `usuarios/${u.usuario}/desactivar`)).body;
    await new Promise(listo => setTimeout(listo, 1100));
    const editar = fecha => api('put', `usuarios/${u.usuario}`, usuario({ nombres: 'Otra', perfilId: perfilUtd, vigenteHasta: fecha }));
    expect((await editar(vigenteHasta.slice(0, 10))).body.activo).toBe(false);
    expect((await editar('')).body.activo).toBe(true);
  });

  test('el administrador no puede dejarse sin acceso', async () => {
    const yo = { nombres: 'ADMIN', apellidoPaterno: 'ADMIN', apellidoMaterno: 'ADMIN' };
    expect((await api('post', 'usuarios/ADMIN/desactivar')).status).toBe(409);
    expect((await api('put', 'usuarios/ADMIN', usuario({ ...yo, perfilId: perfilUtd }))).status).toBe(409);
    expect((await api('put', 'usuarios/ADMIN', usuario({ ...yo, perfilId: perfilAdmin, vigenteHasta: '2020-01-01' }))).status).toBe(409);
  });
});
