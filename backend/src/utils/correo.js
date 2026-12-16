/** Formas de enviar un correo: por HTTPS con la API de Brevo o por SMTP. */
const nodemailer = require('nodemailer');

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

/** Separa "Nombre <correo@dominio>" en sus partes. */
function separarRemitente(remitente) {
  const partes = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(remitente);
  return partes ? { name: partes[1] || undefined, email: partes[2] } : { email: remitente.trim() };
}

function crearBrevo({ brevoApiKey, remitente }) {
  return {
    async enviar({ para, asunto, texto }) {
      const res = await fetch(BREVO_URL, {
        method: 'POST',
        headers: { 'api-key': brevoApiKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: separarRemitente(remitente), to: [{ email: para }], subject: asunto, textContent: texto }),
        signal: AbortSignal.timeout(15000)
      });
      if (!res.ok) {
        const detalle = await res.json().catch(() => ({}));
        throw new Error(`Brevo respondió ${res.status}: ${detalle.message || 'sin detalle'}`);
      }
    },
    cerrar() {}
  };
}

function crearSmtp({ host, puerto, usuario, clave, remitente }) {
  const transporte = nodemailer.createTransport({
    host,
    port: puerto,
    secure: puerto === 465,
    auth: usuario ? { user: usuario, pass: clave } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000
  });
  return {
    enviar: ({ para, asunto, texto }) => transporte.sendMail({
      from: remitente, to: { name: '', address: para }, subject: asunto, text: texto
    }),
    cerrar: () => transporte.close()
  };
}

const crear = config => (config.brevoApiKey ? crearBrevo(config) : crearSmtp(config));

module.exports = { crear, separarRemitente };
