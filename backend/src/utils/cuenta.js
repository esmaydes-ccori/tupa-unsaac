const crypto = require('crypto');

function cuentaVigente({ dfechainicio, dfechafin }, ahora = new Date()) {
  return !(dfechainicio && ahora < new Date(dfechainicio)) && !(dfechafin && ahora > new Date(dfechafin));
}

/** Cambia cuando cambia la contraseña, sin revelarla: invalida los tokens anteriores. */
const huellaClave = hash => crypto.createHash('sha256').update(String(hash)).digest('hex').slice(0, 16);

module.exports = { cuentaVigente, huellaClave };
