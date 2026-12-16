/** Mantenimiento desde la interfaz (E2E con Chrome y MySQL reales). */
const { startTestEnv, stopTestEnv } = require('./helpers/testEnv');
const pool = require('../../backend/src/config/db');

const codigo = `E2E-${Date.now().toString(36).toUpperCase()}`;

describe('mantenimiento de trámites (integración E2E)', () => {
  let env; let page;

  beforeAll(async () => {
    env = await startTestEnv();
    page = await env.browser.newPage();
    await page.goto(env.baseUrl, { waitUntil: 'networkidle0' });
  }, 30000);

  afterAll(async () => {
    for (const tabla of ['trequisitotramite', 'tunidadtramite', 'tmontotramite', 'tcatalogotramite']) {
      await pool.query(`DELETE FROM ${tabla} WHERE ccodigo = ?`, [codigo]);
    }
    await page.close();
    await stopTestEnv(env);
  });

  const esperarTexto = (selector, texto) => page.waitForFunction(
    (s, t) => document.querySelector(s)?.textContent.includes(t), {}, selector, texto
  );
  const cerrada = () => page.waitForFunction(() => !document.getElementById('maintenance-modal').classList.contains('open'));

  test('crea un trámite, le cambia el monto, lo ve en el catálogo y lo elimina', async () => {
    await page.click('#btn-admin-view');
    await page.type('#admin-login-user', 'ADMIN');
    await page.type('#admin-login-password', process.env.SEED_ADMIN_PASSWORD);
    await page.click('#admin-login-form button[type="submit"]');
    await page.waitForSelector('#admin-dashboard.active');
    await page.click('[data-tab="admin-maintenance"]');
    await page.waitForSelector('#maintenance-body [data-accion="editar"]');

    await page.click('#maintenance-new');
    await page.click('#maintenance-save');
    await esperarTexto('#maintenance-error', 'Código: usa de 3 a 20');
    await page.type('#m-codigo', codigo);
    await page.type('#m-monto', '15,50');
    await page.type('#m-denominacion', 'Trámite <b>E2E</b>');
    for (const requisito of ['Segundo', 'Primero']) {
      await page.click('#m-agregar');
      await page.type('.requisite-row:last-child textarea', requisito);
    }
    await page.click('.requisite-row:last-child [data-mover="-1"]');
    await page.click('#m-unidades input');
    await page.click('#maintenance-save');
    await cerrada();

    await page.type('#maintenance-search', codigo);
    await esperarTexto('#maintenance-body', 'S/ 15.50');
    expect(await page.$eval('#maintenance-body', el => el.textContent)).toContain('Trámite <b>E2E</b>');

    await page.click('[data-accion="monto"]');
    await page.type('#m-monto', '18');
    await page.click('#maintenance-save');
    await cerrada();
    await esperarTexto('#maintenance-body', 'S/ 18.00');

    await page.waitForFunction(c => catalog.find(t => t.codigo === c)?.monto === 18, {}, codigo);
    expect(await page.evaluate(c => catalog.find(t => t.codigo === c).requisites, codigo)).toEqual(['Primero', 'Segundo']);

    await page.click('[data-accion="eliminar"]');
    await page.click('#maintenance-save');
    await cerrada();
    await esperarTexto('#maintenance-body', 'No hay registros');

    await page.click('[data-seccion="auditoria"]');
    await esperarTexto('#maintenance-body', `TRAMITE ${codigo}`);
  }, 30000);
});
