const nodemailer = require('nodemailer');
const env = require('../config/env');
const repo = require('../repositories/notificacionRepository');
const { enTransaccion } = require('../utils/transaccion');
const { ESTADOS } = require('../dominio/estados');
const AppError = require('../utils/AppError');

const MAX_INTENTOS = 5;
const MAX_REGISTROS_POR_HORA = 5;

const TEXTOS = {
  [ESTADOS.SOLICITADO]: 'Recibimos tu solicitud. Conserva el código: lo necesitarás, junto con tu DNI, para hacer seguimiento.',
  [ESTADOS.EN_PROCESO]: 'Tu expediente está en revisión.',
  [ESTADOS.OBSERVADO]: 'Tu expediente tiene una observación. Corrígela desde la opción "Trazabilidad / Rastro" para que continúe el trámite.',
  [ESTADOS.PAGADO]: 'Tu pago fue validado.',
  [ESTADOS.PAGADO_SIN_ADJUNTO]: 'Tu pago fue validado.',
  [ESTADOS.CERRADO]: 'Tu trámite ha concluido.',
  [ESTADOS.ANULADO]: 'Tu expediente fue anulado.'
};

const correoConfigurado = () => Boolean(env.correo.host);

/** No incluye nombre ni DNI: el correo lo escribe quien registra y podría no ser del titular. */
function redactar({ codigo, tramite, estado, detalle }) {
  return {
    asunto: `[TUPA UNSAAC] Expediente ${codigo}: ${estado}`,
    mensaje: [
      'Hola:',
      TEXTOS[estado],
      [`Expediente: ${codigo}`, `Trámite: ${tramite}`, `Estado: ${estado}`, detalle && `Detalle: ${detalle}`].filter(Boolean).join('\n'),
      env.correo.urlPublica && `Consulta tu expediente en: ${env.correo.urlPublica}`,
      'Este es un mensaje automático; no lo respondas.'
    ].filter(Boolean).join('\n\n')
  };
}

/** Deja el aviso en la cola, dentro de la transacción del cambio. */
async function encolar(conexion, { internalId, estado, detalle }) {
  const { codigo, correo, tramite } = await repo.datosDelExpediente(conexion, internalId);
  if (!correo) return;

  let motivo = correoConfigurado() ? null : 'El servidor de correo no estaba configurado.';
  // Evita que alguien inunde un correo ajeno registrando solicitudes en serie.
  if (estado === ESTADOS.SOLICITADO && await repo.contarRegistrosRecientes(conexion, correo) >= MAX_REGISTROS_POR_HORA) {
    motivo = 'Demasiados registros en una hora para este correo.';
  }
  await repo.insertar(conexion, {
    internalId, correo, estadoTramite: estado, ...redactar({ codigo, tramite, estado, detalle }),
    estado: motivo ? 'OMITIDA' : 'PENDIENTE', error: motivo
  });
}

function crearTransporte() {
  const { host, puerto, usuario, clave } = env.correo;
  return nodemailer.createTransport({
    host,
    port: puerto,
    secure: puerto === 465,
    auth: usuario ? { user: usuario, pass: clave } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000
  });
}

/**
 * Envía los avisos pendientes. Si uno falla, se reintenta a los 2, 4, 8 y 16
 * minutos; tras 5 intentos queda como FALLIDA para que el administrador decida.
 */
async function procesarPendientes({ id } = {}) {
  if (!correoConfigurado()) return 0;
  const avisos = await enTransaccion(conexion => repo.tomarPendientes(conexion, { id, limite: 20 }));
  if (!avisos.length) return 0;

  const transporte = crearTransporte();
  try {
    for (const aviso of avisos) {
      try {
        await transporte.sendMail({
          from: env.correo.remitente, to: { name: '', address: aviso.correo }, subject: aviso.asunto, text: aviso.mensaje
        });
        await repo.marcarEnviada(aviso.id);
      } catch (error) {
        await repo.marcarError(aviso.id, error.message, aviso.intentos < MAX_INTENTOS ? 2 ** aviso.intentos : 0);
      }
    }
  } finally {
    transporte.close();
  }
  return avisos.length;
}

/** Revisa la cola cada 15 segundos, sin solapar una ronda con otra. */
function iniciarEnvios() {
  if (!correoConfigurado()) {
    console.log('   Correo: sin configurar (define SMTP_HOST para enviar notificaciones)');
    return null;
  }
  console.log(`   Correo: ${env.correo.host}:${env.correo.puerto}`);
  let ocupado = false;
  const ronda = async () => {
    if (ocupado) return;
    ocupado = true;
    try {
      await procesarPendientes();
    } catch (error) {
      console.error('Error enviando notificaciones:', error.message);
    } finally {
      ocupado = false;
    }
  };
  ronda();
  return setInterval(ronda, 15000);
}

async function reenviar(id) {
  if (!correoConfigurado()) throw new AppError(409, 'El servidor de correo no está configurado.');
  const numero = Number(id) || 0;
  if (!await repo.reactivar(numero)) throw new AppError(404, 'La notificación no existe o ya fue enviada.');
  await procesarPendientes({ id: numero });
  return repo.obtener(numero);
}

module.exports = { encolar, procesarPendientes, iniciarEnvios, reenviar, listar: repo.listar, correoConfigurado, redactar };
