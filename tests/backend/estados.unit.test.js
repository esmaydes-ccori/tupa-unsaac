/** Autómata de estados y matriz de permisos (pruebas UNITARIAS). */
const { ESTADOS, ESTADOS_FINALES, TRANSICIONES, transicionesDesde, estadoTrasSubsanar } = require('../../backend/src/dominio/estados');
const { tienePermiso, puedeAsignarEstado } = require('../../backend/src/dominio/permisos');

describe('autómata de estados', () => {
  test.each([
    ['SOLICITADO', 50, ['EN PROCESO', 'PAGADO', 'ANULADO']],
    ['SOLICITADO', 0, ['EN PROCESO', 'ANULADO']],
    ['EN PROCESO', 50, ['PAGADO', 'OBSERVADO', 'ANULADO']],
    ['EN PROCESO', 0, ['OBSERVADO', 'CERRADO', 'ANULADO']],
    ['PAGADO', 50, ['OBSERVADO', 'CERRADO', 'ANULADO']],
    ['PAGADO SIN ADJUNTO', 50, ['OBSERVADO', 'CERRADO', 'ANULADO']],
    ['OBSERVADO', 50, ['EN PROCESO', 'ANULADO']],
    ['CERRADO', 50, []],
    ['ANULADO', 50, []],
    ['INVENTADO', 50, []]
  ])('desde %s con monto %d permite %j', (estado, monto, esperado) => {
    expect(transicionesDesde(estado, monto)).toEqual(esperado);
  });

  test('todos los estados están definidos y los finales no tienen salida', () => {
    expect(Object.keys(TRANSICIONES).sort()).toEqual(Object.values(ESTADOS).sort());
    ESTADOS_FINALES.forEach(estado => expect(TRANSICIONES[estado]).toEqual([]));
  });

  test('desde cualquier estado no final se puede llegar a uno final', () => {
    Object.values(ESTADOS).filter(e => !ESTADOS_FINALES.includes(e)).forEach(estado => {
      expect(TRANSICIONES[estado].some(destino => ESTADOS_FINALES.includes(destino))).toBe(true);
    });
  });
});

test.each([
  [false, false, 'EN PROCESO'], [false, true, 'EN PROCESO'], [true, true, 'PAGADO'], [true, false, 'PAGADO SIN ADJUNTO']
])('tras subsanar con pagado=%s y archivos=%s vuelve a %s', (pagado, tieneArchivos, esperado) => {
  expect(estadoTrasSubsanar({ pagado, tieneArchivos })).toBe(esperado);
});

describe('permisos por perfil', () => {
  test.each([
    ['ADMINISTRADOR', 'CERRADO', true],
    ['OPERADOR UTD', 'EN PROCESO', true],
    ['OPERADOR UTD', 'PAGADO', false],
    ['OPERADOR UTD', 'OBSERVADO', true],
    ['USUARIO DE RECAUDACION', 'OBSERVADO', false],
    ['USUARIO DE RECAUDACIÓN', 'PAGADO', true],
    ['USUARIO DE RECAUDACION', 'CERRADO', false],
    ['OPERADOR DE OTI', 'EN PROCESO', false],
    [undefined, 'EN PROCESO', false]
  ])('%s asigna %s: %s', (perfil, estado, esperado) => {
    expect(puedeAsignarEstado(perfil, estado)).toBe(esperado);
  });

  test('un permiso desconocido se deniega', () => {
    expect(tienePermiso('ADMINISTRADOR', 'NO_EXISTE')).toBe(false);
  });
});
