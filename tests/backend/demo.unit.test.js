/** Generador de datos ficticios (pruebas UNITARIAS). */
const { generarDemo } = require('../../backend/src/scripts/demo.generador');
const { TRANSICIONES } = require('../../backend/src/dominio/estados');
const catalogo = require('../../database/tupa_unsaac_2024.json').tramites;

const ahora = new Date(2026, 11, 15, 16);
const feriados = new Set(['2026-12-08', '2026-12-09']);
const crear = extra => generarDemo({ tramites: catalogo, feriados, ahora, ...extra });
const expedientes = crear();

test('es repetible con la misma semilla y cambia con otra', () => {
  expect(crear()).toEqual(expedientes);
  expect(crear({ semilla: 7 })).not.toEqual(expedientes);
});

test('cada recorrido respeta el autómata y el orden en el tiempo', () => {
  // Volver de OBSERVADO a un estado de pago también es válido; registrar el voucher no cambia el estado.
  expedientes.forEach(e => {
    expect(e.historial[0].estado).toBe('SOLICITADO');
    expect(e.historial.at(-1).estado).toBe(e.estado);
    e.historial.slice(1).forEach((h, i) => {
      const previo = e.historial[i];
      expect(h.fecha.getTime()).toBeGreaterThanOrEqual(previo.fecha.getTime());
      const permitidos = [...TRANSICIONES[previo.estado], previo.estado, ...(TRANSICIONES[previo.estado].includes('PAGADO') ? ['PAGADO SIN ADJUNTO'] : [])];
      expect(permitidos).toContain(h.estado);
    });
    expect(e.historial.at(-1).fecha <= ahora).toBe(true);
  });
});

test('los pagos son coherentes', () => {
  expedientes.forEach(e => {
    if (e.fechaPago) {
      expect(e.tramite.monto).toBeGreaterThan(0);
      expect(e.voucher).toBeTruthy();
      expect(e.fechaPago >= e.fechaVoucher).toBe(true);
    }
    if (e.estado === 'CERRADO' && e.tramite.monto > 0) expect(e.fechaPago).toBeTruthy();
    if (e.estado === 'PAGADO') expect(e.archivos.length).toBeGreaterThan(0);
    if (e.estado === 'PAGADO SIN ADJUNTO') expect(e.archivos).toHaveLength(0);
  });
  const vouchers = expedientes.map(e => e.voucher).filter(Boolean);
  expect(new Set(vouchers).size).toBe(vouchers.length);
});

test('el personal solo actúa en días hábiles y horario de oficina', () => {
  expedientes.flatMap(e => e.historial).filter(h => h.usuario).forEach(({ fecha }) => {
    expect([0, 6]).not.toContain(fecha.getDay());
    expect(fecha.getHours()).toBeGreaterThanOrEqual(8);
    expect(fecha.getHours()).toBeLessThan(15);
  });
});

test('hay expedientes en todos los estados principales', () => {
  const estados = new Set(expedientes.map(e => e.estado));
  ['SOLICITADO', 'EN PROCESO', 'OBSERVADO', 'PAGADO', 'CERRADO', 'ANULADO'].forEach(e => expect(estados).toContain(e));
});

test('todas las personas son ficticias y sin datos de contacto', () => {
  expedientes.forEach(({ persona }) => {
    expect(persona.dni).toMatch(/^990\d{5}$/);
    expect(persona).not.toHaveProperty('correo');
    expect(persona).not.toHaveProperty('telefono');
  });
});
