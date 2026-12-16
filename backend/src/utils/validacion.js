const AppError = require('./AppError');

const texto = valor => (typeof valor === 'string' || typeof valor === 'number' ? String(valor).trim() : '');

/** Texto libre con longitud máxima. */
function validarTexto(valor, etiqueta, { max, obligatorio = true } = {}) {
  const limpio = texto(valor).replace(/\s+/g, ' ');
  if (!limpio && obligatorio) throw new AppError(400, `${etiqueta}: dato obligatorio.`);
  if (limpio.length > max) throw new AppError(400, `${etiqueta}: máximo ${max} caracteres.`);
  return limpio;
}

function validarBooleano(valor, etiqueta) {
  if (typeof valor !== 'boolean') throw new AppError(400, `${etiqueta}: debe ser verdadero o falso.`);
  return valor;
}

function validarMonto(valor) {
  const limpio = texto(valor);
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(limpio)) {
    throw new AppError(400, 'Monto: escribe un número de 0 a 999999.99, con dos decimales como máximo.');
  }
  return Number(limpio);
}

/** Fecha AAAA-MM-DD que exista en el calendario. */
function validarFecha(valor, etiqueta) {
  const limpio = texto(valor);
  if (!limpio) return null;
  const fecha = new Date(`${limpio}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(limpio) || Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== limpio) {
    throw new AppError(400, `${etiqueta}: la fecha no es válida.`);
  }
  return limpio;
}

module.exports = { texto, validarTexto, validarBooleano, validarMonto, validarFecha };
