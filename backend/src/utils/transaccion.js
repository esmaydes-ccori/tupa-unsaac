const pool = require('../config/db');
const AppError = require('./AppError');

const ERRORES_REINTENTABLES = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);
const MAX_INTENTOS = 3;

async function ejecutar(conexion, operacion, bloqueo) {
  let bloqueado = false;
  try {
    if (bloqueo) {
      // Bloqueo con nombre en MySQL: pone en fila las operaciones que calculan
      // un correlativo con MAX()+1 y evita números repetidos e interbloqueos.
      const [[fila]] = await conexion.query('SELECT GET_LOCK(?, 10) AS obtenido', [bloqueo]);
      if (fila.obtenido !== 1) {
        throw new AppError(503, 'El sistema está ocupado. Intenta de nuevo en unos segundos.');
      }
      bloqueado = true;
    }
    await conexion.beginTransaction();
    const resultado = await operacion(conexion);
    await conexion.commit();
    return resultado;
  } catch (error) {
    await conexion.rollback().catch(() => {});
    throw error;
  } finally {
    if (bloqueado) await conexion.query('SELECT RELEASE_LOCK(?)', [bloqueo]).catch(() => {});
  }
}

/**
 * Ejecuta la operación en una transacción: se guarda todo o no se guarda nada.
 * Si MySQL la cancela por interbloqueo, se reintenta.
 */
async function enTransaccion(operacion, { bloqueo } = {}) {
  for (let intento = 1; ; intento += 1) {
    const conexion = await pool.getConnection();
    try {
      return await ejecutar(conexion, operacion, bloqueo);
    } catch (error) {
      if (!ERRORES_REINTENTABLES.has(error.code) || intento >= MAX_INTENTOS) throw error;
    } finally {
      conexion.release();
    }
  }
}

module.exports = { enTransaccion };
