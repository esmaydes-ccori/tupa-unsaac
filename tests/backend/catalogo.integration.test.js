/** Catálogo oficial de la UNSAAC: archivo de datos y su carga (INTEGRACIÓN con MySQL real). */
const pool = require('../../backend/src/config/db');
const tramites = require('../../backend/src/repositories/tramiteRepository');
const { cargar } = require('../../backend/src/scripts/cargarCatalogo');
const datos = require('../../database/tupa_unsaac_2024.json');

describe('archivo tupa_unsaac_2024.json', () => {
  test('tiene los 115 procedimientos y sus 439 requisitos, sin códigos repetidos', () => {
    expect(datos.tramites).toHaveLength(115);
    expect(new Set(datos.tramites.map(t => t.codigo)).size).toBe(115);
    expect(datos.tramites.flatMap(t => t.requisitos)).toHaveLength(439);
  });

  test.each(datos.tramites.map(t => [t.codigo, t]))('%s está completo', (_, t) => {
    expect(t.denominacion.length).toBeGreaterThan(5);
    expect(t.denominacion.length).toBeLessThanOrEqual(200);
    expect(t.descripcion.length).toBeLessThanOrEqual(2000);
    expect(t.monto).toBeGreaterThanOrEqual(0);
    expect(t.oficina).toBeTruthy();
    expect(t.requisitos.length).toBeGreaterThan(0);
    t.requisitos.forEach(r => expect(r.length > 3 && r.length <= 1000).toBe(true));
  });
});

describe('carga', () => {
  const base = `C${Date.now().toString(36).toUpperCase()}`;
  const nuevo = `${base}-N`;
  const oficina = `OFICINA ${base}`;
  const muestra = {
    fuente: 'prueba',
    tramites: [{ codigo: nuevo, denominacion: 'Trámite nuevo', descripcion: 'x', monto: 7.5, oficina, requisitos: ['B', 'A'] }]
  };

  afterAll(async () => {
    await tramites.eliminar(pool, nuevo);
    await pool.query('DELETE FROM tunidadorganizativa WHERE cnombreunidadorganizativa = ?', [oficina]);
    await pool.query("DELETE FROM tauditoria WHERE clogin = 'SISTEMA' AND cdetalle LIKE 'Fuente: prueba%'");
    await pool.end();
  });

  test('crea los trámites con requisitos, monto y oficina', async () => {
    expect(await cargar(muestra)).toEqual({ nuevos: 1 });
    expect(await tramites.obtener(nuevo)).toMatchObject({ activo: true, monto: 7.5, requisitos: ['B', 'A'], unidades: [{ nombre: oficina }] });
  });

  test('repetirla respeta lo que editó el administrador', async () => {
    await tramites.reemplazarRequisitos(pool, nuevo, ['Editado']);
    expect(await cargar(muestra)).toEqual({ nuevos: 0 });
    expect((await tramites.obtener(nuevo)).requisitos).toEqual(['Editado']);
  });
});
