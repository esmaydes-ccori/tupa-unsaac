/**
 * Genera expedientes ficticios. Es una función pura: con la misma semilla y
 * fecha produce siempre lo mismo. Nadie de esta lista existe:
 *  - los nombres combinan al azar nombres y apellidos comunes;
 *  - los DNI empiezan en 990, un número muy por encima de los que se emiten hoy;
 *  - no se inventan correos ni teléfonos, para no escribir a nadie por error.
 */
const { ESTADOS, estadoTrasSubsanar } = require('../dominio/estados');
const { esHabil, calcularVigencia } = require('../utils/vigencia');

const NOMBRES = ['Ana', 'Luis', 'María', 'José', 'Rosa', 'Carlos', 'Lucía', 'Jorge', 'Elena', 'Miguel', 'Sofía', 'Pedro', 'Carmen', 'Raúl',
  'Julia', 'Diego', 'Nélida', 'Iván', 'Gloria', 'Óscar', 'Paola', 'Hugo', 'Milagros', 'Edwin', 'Yesenia', 'Fredy', 'Karina', 'Wilber'];
const APELLIDOS = ['Quispe', 'Mamani', 'Huamán', 'Condori', 'Ccoyo', 'Flores', 'Rojas', 'Vargas', 'Choque', 'Huallpa', 'Cusi', 'Salas', 'Torres',
  'Apaza', 'Ramos', 'Díaz', 'Castro', 'Yupanqui', 'Inca', 'Paredes', 'Luna', 'Ortiz', 'Nina', 'Soto', 'Medina', 'Peña', 'Aguilar', 'Zúñiga'];

// Los trámites más comunes pesan más; el resto del catálogo aparece de vez en cuando.
const FRECUENTES = [
  ['SE51008F61', 16], ['SE51004D55', 14], ['SE510018CA', 12], ['SE5100E4E4', 11], ['PA51003F07', 9], ['SE5100DCFE', 8], ['SE5100B580', 7],
  ['SE510057CA', 5], ['PA5100AFC2', 5], ['SE5100CBB9', 4], ['PA51003723', 4], ['PA51008A2B', 4], ['SE510073ED', 4], ['PA51007C22', 3],
  ['PA5100E965', 3], ['PA51001D0B', 2], ['SE5100D179', 3], ['PA5100A9C5', 3]
];
const PESO_RESTO = 12;

const OBSERVACIONES = ['La copia del DNI no se lee con claridad.', 'Falta la firma del solicitante en la solicitud.',
  'La fotografía no cumple las medidas indicadas en el TUPA.', 'Falta adjuntar la ficha de seguimiento académico.',
  'El documento adjunto no corresponde al trámite solicitado.'];
const ANULACIONES = ['El solicitante desistió del trámite.', 'Solicitud duplicada.', 'El solicitante eligió un trámite que no correspondía.'];

const HORA = 3600 * 1000;

function crearAzar(semilla) { // mulberry32
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generarDemo({ tramites, feriados = new Set(), ahora = new Date(), cantidad = 320, dias = 56, personas = 150, semilla = 2026 }) {
  const azar = crearAzar(semilla);
  const entre = (min, max) => min + azar() * (max - min);
  const elegir = lista => lista[Math.floor(azar() * lista.length)];
  const ocurre = p => azar() < p;

  const gente = Array.from({ length: personas }, (_, i) => ({
    dni: `990${String(10000 + i * 7).padStart(5, '0')}`,
    codigoAlumno: String(990000 + i),
    nombres: ocurre(0.4) ? `${elegir(NOMBRES)} ${elegir(NOMBRES)}` : elegir(NOMBRES),
    apellidoPaterno: elegir(APELLIDOS),
    apellidoMaterno: elegir(APELLIDOS)
  }));

  const porCodigo = new Map(tramites.map(t => [t.codigo, t]));
  const frecuentes = FRECUENTES.filter(([codigo]) => porCodigo.has(codigo));
  const pesoTotal = frecuentes.reduce((s, [, peso]) => s + peso, PESO_RESTO);
  const elegirTramite = () => {
    let r = azar() * pesoTotal;
    for (const [codigo, peso] of frecuentes) {
      r -= peso;
      if (r < 0) return porCodigo.get(codigo);
    }
    return elegir(tramites);
  };

  // El personal trabaja de 8:00 a 15:00 en días hábiles.
  const enOficina = momento => {
    const f = new Date(momento);
    if (f.getHours() >= 15) f.setDate(f.getDate() + 1);
    if (f.getHours() >= 15 || f.getHours() < 8) f.setHours(8 + Math.floor(azar() * 6), Math.floor(azar() * 60), Math.floor(azar() * 60));
    while (!esHabil(f, feriados)) f.setDate(f.getDate() + 1);
    return f;
  };
  const despues = (desde, min, max) => new Date(desde.getTime() + entre(min, max) * HORA);

  let voucher = 0;
  const nuevoVoucher = () => `D${String(voucher += 1).padStart(7, '0')}`;

  function crearExpediente() {
    const registro = new Date(ahora.getTime() - entre(0, dias * 24) * HORA);
    registro.setHours(7 + Math.floor(azar() * 14), Math.floor(azar() * 60), Math.floor(azar() * 60));
    if (registro >= ahora) registro.setTime(ahora.getTime() - entre(0.1, 3) * HORA);

    const tramite = elegirTramite();
    const e = {
      persona: elegir(gente), tramite, registro, vigencia: calcularVigencia(registro, feriados),
      estado: ESTADOS.SOLICITADO, voucher: null, fechaVoucher: null, fechaPago: null, archivos: [], historial: []
    };
    let reloj = registro;
    const adjuntar = (n, fecha) => { for (let i = 0; i < n; i += 1) e.archivos.push({ nombre: `demo_requisito_${e.archivos.length + 1}.pdf`, fecha }); };

    // Cada paso ocurre solo si su fecha ya pasó: así quedan expedientes abiertos.
    const paso = (fecha, estado, descripcion, usuario, efecto) => {
      if (fecha > ahora) return false;
      reloj = fecha;
      efecto?.();
      e.estado = typeof estado === 'function' ? estado() : estado;
      e.historial.push({ estado: e.estado, descripcion, usuario: usuario || null, fecha });
      return true;
    };

    const iniciales = ocurre(0.9) ? 1 + Math.floor(azar() * 3) : 0;
    const pagoAlInicio = tramite.monto > 0 && ocurre(0.7);
    paso(registro, ESTADOS.SOLICITADO, `Trámite ingresado mediante portal web. ${iniciales} documento(s) adjunto(s). Monto: S/ ${tramite.monto.toFixed(2)}.`, null, () => {
      adjuntar(iniciales, registro);
      if (pagoAlInicio) { e.voucher = nuevoVoucher(); e.fechaVoucher = registro; }
    });

    if (!paso(enOficina(despues(reloj, 2, 30)), ESTADOS.EN_PROCESO, 'Expediente recibido. Requisitos en revisión por la dependencia responsable.', 'UTD_DEMO')) return e;
    if (ocurre(0.05)) {
      paso(enOficina(despues(reloj, 1, 24)), ESTADOS.ANULADO, elegir(ANULACIONES), 'UTD_DEMO');
      return e;
    }
    if (ocurre(0.22)) {
      if (!paso(enOficina(despues(reloj, 2, 28)), ESTADOS.OBSERVADO, elegir(OBSERVACIONES), 'UTD_DEMO')) return e;
      if (ocurre(0.15)) {
        paso(enOficina(despues(reloj, 10 * 24, 14 * 24)), ESTADOS.ANULADO, 'No se subsanó la observación.', 'UTD_DEMO');
        return e;
      }
      const corregido = despues(reloj, 4, 72);
      if (!paso(corregido, () => estadoTrasSubsanar({ pagado: false }), 'Observación subsanada por el solicitante. 1 archivo(s) nuevo(s).', null, () => adjuntar(1, corregido))) return e;
    }
    if (tramite.monto > 0) {
      if (!e.voucher) {
        const registrado = despues(reloj, 2, 60);
        if (!paso(registrado, ESTADOS.EN_PROCESO, 'El solicitante registró su comprobante de pago. Pendiente de validación.', null, () => {
          e.voucher = nuevoVoucher();
          e.fechaVoucher = registrado;
        })) return e;
      }
      const validado = enOficina(despues(reloj, 2, 40));
      const sinArchivos = !e.archivos.length;
      if (!paso(validado, sinArchivos ? ESTADOS.PAGADO_SIN_ADJUNTO : ESTADOS.PAGADO, 'Pago validado por Tesorería/Caja UNSAAC.', 'CAJA_DEMO', () => { e.fechaPago = validado; })) return e;
    }
    paso(enOficina(despues(reloj, 12, 130)), ESTADOS.CERRADO, 'Procedimiento concluido.', 'UTD_DEMO');
    return e;
  }

  return Array.from({ length: cantidad }, crearExpediente).sort((a, b) => a.registro - b.registro);
}

module.exports = { generarDemo };
