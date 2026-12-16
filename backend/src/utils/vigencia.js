const DIAS_PARA_PAGAR = 3;

const dosDigitos = n => String(n).padStart(2, '0');
const fechaIso = f => `${f.getFullYear()}-${dosDigitos(f.getMonth() + 1)}-${dosDigitos(f.getDate())}`;
const fechaHora = f => `${fechaIso(f)} ${dosDigitos(f.getHours())}:${dosDigitos(f.getMinutes())}:${dosDigitos(f.getSeconds())}`;

const esHabil = (fecha, feriados) => ![0, 6].includes(fecha.getDay()) && !feriados.has(fechaIso(fecha));

function siguienteHabil(desde, feriados) {
  const fecha = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate());
  do fecha.setDate(fecha.getDate() + 1); while (!esHabil(fecha, feriados));
  return fecha;
}

/** Plazo para pagar: empieza el siguiente día hábil y dura tres días hábiles. */
function calcularVigencia(registro, feriados) {
  const inicio = siguienteHabil(registro, feriados);
  let fin = inicio;
  for (let i = 1; i < DIAS_PARA_PAGAR; i += 1) fin = siguienteHabil(fin, feriados);
  return { inicio: fechaIso(inicio), fin: `${fechaIso(fin)} 23:59:59` };
}

module.exports = { calcularVigencia, esHabil, siguienteHabil, fechaIso, fechaHora };
