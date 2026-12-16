/**
 * Código inyectado y resolución de expedientes en el panel (E2E con Chrome).
 * Los datos maliciosos se escriben directo en MySQL: se comprueba que la
 * página los muestre como texto aunque ya estuvieran en la base.
 */
const { startTestEnv, stopTestEnv } = require('./helpers/testEnv');
const { pool, registrar, voucherAleatorio } = require('../backend/helpers/api');
const { escapeHtml } = require('../../public/js/utils');

const ATAQUE = '<img src=x onerror=xss=1>';

test('escapeHtml neutraliza etiquetas y comillas', () => {
  expect(escapeHtml(`<a b="c" d='e'>&`)).toBe('&lt;a b=&quot;c&quot; d=&#39;e&#39;&gt;&amp;');
  expect(escapeHtml(null)).toBe('');
});

describe('panel administrativo (integración E2E)', () => {
  let env; let page; let expediente;

  beforeAll(async () => {
    expediente = await registrar({ voucher: voucherAleatorio(), archivos: 1 });
    await pool.query('UPDATE tsolicitante SET cnombres = ? WHERE ccodigosolicitante = ?', [ATAQUE, expediente.dni]);
    await pool.query(
      'UPDATE tsolicitudarchivo a JOIN tsolicitudtramite s USING (nidtsolicitudtramite) SET a.cnombreoriginal = ? WHERE s.cidtsolicitudtramite = ?',
      [ATAQUE, expediente.id]
    );
    env = await startTestEnv();
    page = await env.browser.newPage();
    page.on('dialog', dialogo => dialogo.accept());
    await page.goto(env.baseUrl, { waitUntil: 'networkidle0' });
  }, 30000);

  afterAll(async () => {
    await pool.query("UPDATE tsolicitante SET cnombres = 'Prueba' WHERE ccodigosolicitante = ?", [expediente.dni]);
    await page.close();
    await stopTestEnv(env);
  });

  test('muestra el ataque como texto y permite anular solo con motivo', async () => {
    await page.click('#btn-admin-view');
    await page.type('#admin-login-user', 'ADMIN');
    await page.type('#admin-login-password', process.env.SEED_ADMIN_PASSWORD);
    await page.click('#admin-login-form button[type="submit"]');
    await page.waitForSelector('#admin-dashboard.active');
    await page.click('[data-tab="admin-requests"]');
    await page.type('#admin-table-search', expediente.id);
    await page.waitForFunction(() => document.querySelectorAll('#admin-table-body .btn-action-icon').length === 1);
    expect(await page.$eval('#admin-table-body', el => el.textContent)).toContain(ATAQUE);

    await page.click('#admin-table-body .btn-action-icon');
    expect(await page.$eval('#admin-modal-files', el => el.textContent)).toContain(ATAQUE);
    expect(await page.$$eval('#admin-change-status option', os => os.map(o => o.value))).toEqual(['EN PROCESO', 'PAGADO', 'ANULADO']);

    await page.select('#admin-change-status', 'ANULADO');
    await page.click('#btn-save-resolution');
    await page.waitForFunction(() => document.getElementById('admin-resolution-error').textContent.includes('motivo'));
    await page.type('#admin-observation', 'Documento ilegible');
    await page.click('#btn-save-resolution');
    await page.waitForFunction(() => document.querySelector('#admin-table-body .status-badge')?.textContent.trim() === 'ANULADO');
    expect(await page.evaluate(() => window.xss)).toBeUndefined();
  }, 30000);
});
