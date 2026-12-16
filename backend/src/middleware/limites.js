const { rateLimit } = require('express-rate-limit');

const QUINCE_MINUTOS = 15 * 60 * 1000;

function crearLimite({ limit, mensaje, soloFallidos }) {
  return rateLimit({
    windowMs: QUINCE_MINUTOS,
    limit,
    skipSuccessfulRequests: soloFallidos,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: mensaje }
  });
}

// Solo cuentan los intentos fallidos: un uso normal nunca llega al límite.
const limiteLogin = crearLimite({
  limit: 10, soloFallidos: true, mensaje: 'Demasiados intentos fallidos. Espera 15 minutos.'
});
const limiteConsulta = crearLimite({
  limit: 30, soloFallidos: true, mensaje: 'Demasiadas consultas sin resultado. Espera 15 minutos.'
});

module.exports = { limiteLogin, limiteConsulta };
