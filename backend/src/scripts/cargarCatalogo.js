/**
 * Carga el catálogo oficial del TUPA de la UNSAAC (database/tupa_unsaac_2024.json).
 *
 * Se puede repetir: los trámites que ya existen no se tocan, así que no se
 * pierde lo que haya editado el administrador.
 */
const tramites = require('../repositories/tramiteRepository');
const oficinas = require('../repositories/oficinaRepository');
const auditoria = require('../repositories/auditoriaRepository');
const { enTransaccion } = require('../utils/transaccion');

async function obtenerOficina(conexion, nombre, conocidas) {
  const clave = nombre.toUpperCase();
  if (!conocidas.has(clave)) conocidas.set(clave, await oficinas.insertar(conexion, clave));
  return conocidas.get(clave);
}

async function cargar({ fuente, tramites: lista }) {
  return enTransaccion(async conexion => {
    const conocidas = new Map((await oficinas.listar(conexion)).map(o => [o.nombre.toUpperCase(), o.id]));
    let nuevos = 0;
    for (const t of lista) {
      if (await tramites.obtener(t.codigo, conexion)) continue;
      await tramites.insertar(conexion, { ...t, codigoBanco: '', activo: true });
      await tramites.reemplazarRequisitos(conexion, t.codigo, t.requisitos);
      await tramites.reemplazarUnidades(conexion, t.codigo, [await obtenerOficina(conexion, t.oficina, conocidas)]);
      await tramites.cambiarMonto(conexion, t.codigo, t.monto, 'PAGO POR DERECHO DE TRAMITE');
      nuevos += 1;
    }
    if (!nuevos) return { nuevos: 0 };

    await auditoria.registrar(conexion, {
      clogin: 'SISTEMA', accion: 'CARGAR', entidad: 'CATALOGO', identificador: `${nuevos} trámites`,
      detalle: `Fuente: ${fuente}.`
    });
    return { nuevos };
  }, { bloqueo: 'tupa_catalogo' });
}

async function main() {
  const pool = require('../config/db');
  const { nuevos } = await cargar(require('../../../database/tupa_unsaac_2024.json'));
  console.log(nuevos
    ? `Catálogo de la UNSAAC: ${nuevos} trámites cargados.`
    : 'El catálogo de la UNSAAC ya estaba cargado; no se hicieron cambios.');
  await pool.end();
}

if (require.main === module) {
  main().catch(error => {
    console.error('Error cargando el catálogo:', error.message);
    process.exit(1);
  });
}

module.exports = { cargar };
