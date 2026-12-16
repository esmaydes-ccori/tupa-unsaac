/** Plazo de pago en días hábiles (pruebas UNITARIAS). */
const { calcularVigencia, esHabil } = require('../../backend/src/utils/vigencia');

const feriados = new Set(['2026-12-08', '2026-12-09', '2026-12-25', '2027-01-01']);

test.each([
  ['lunes normal', new Date(2026, 10, 16, 10), '2026-11-17', '2026-11-19 23:59:59'],
  ['viernes: salta el fin de semana', new Date(2026, 10, 20, 22), '2026-11-23', '2026-11-25 23:59:59'],
  ['antes de dos feriados seguidos', new Date(2026, 11, 7, 9), '2026-12-10', '2026-12-14 23:59:59'],
  ['cruza el año', new Date(2026, 11, 30, 9), '2026-12-31', '2027-01-05 23:59:59']
])('%s', (_, registro, inicio, fin) => {
  expect(calcularVigencia(registro, feriados)).toEqual({ inicio, fin });
});

test('sábados, domingos y feriados no son hábiles', () => {
  expect(esHabil(new Date(2026, 10, 21), feriados)).toBe(false);
  expect(esHabil(new Date(2026, 11, 25), feriados)).toBe(false);
  expect(esHabil(new Date(2026, 11, 24), feriados)).toBe(true);
});
