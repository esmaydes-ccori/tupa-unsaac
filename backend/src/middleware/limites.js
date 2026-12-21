const { rateLimit } = require('express-rate-limit');

const QUINCE_MINUTOS = 15 * 60 * 1000;

function crearLimite({ limit, mensaje, soloFallidos, omitir }) {
  return rateLimit({
    skip: omitir,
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

// Cuenta todos los registros: protege el disco si el enlace llega a otras personas.
// Alcanza para un aula entera que comparte la red de la universidad.
const limiteRegistro = crearLimite({
  limit: Number(process.env.LIMITE_REGISTROS) || 60,
  mensaje: 'Se registraron demasiados trámites desde esta red. Espera 15 minutos.',
  omitir: () => process.env.NODE_ENV === 'test'
});

module.exports = { limiteLogin, limiteConsulta, limiteRegistro };
