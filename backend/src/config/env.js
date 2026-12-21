const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '..', '.env') });

// Los servidores en la nube usan UTC. Con esto, fechas, plazos y reportes salen
// siempre en hora de Perú (que no tiene horario de verano).
process.env.TZ = 'America/Lima';

function required(name, fallback) {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Falta la variable de entorno obligatoria: ${name}`);
  }
  return value;
}

const ejemploJwt = /change-this|cambia/i;

const env = {
  port: Number(process.env.PORT) || 3000,
  // Alwaysdata indica en IP la dirección donde debe escuchar la aplicación.
  ip: process.env.IP || undefined,
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigin: process.env.CORS_ORIGIN || false,
  trustProxy: Number(process.env.TRUST_PROXY) || 0,

  db: {
    host: required('DB_HOST', '127.0.0.1'),
    port: Number(process.env.DB_PORT) || 3306,
    user: required('DB_USER', 'root'),
    password: process.env.DB_PASSWORD || '',
    database: required('DB_NAME', 'tupa_unsaac'),
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,
    zonaHoraria: '-05:00'
  },

  jwt: {
    secret: required('JWT_SECRET'),
    expiresIn: process.env.JWT_EXPIRES_IN || '8h'
  },

  // En las pruebas no se envía correo real, aunque .env tenga uno configurado.
  correo: {
    host: process.env.NODE_ENV === 'test' ? '' : process.env.SMTP_HOST || '',
    // Alternativa por HTTPS, para servidores que bloquean SMTP (como Railway).
    brevoApiKey: process.env.NODE_ENV === 'test' ? '' : process.env.BREVO_API_KEY || '',
    puerto: Number(process.env.SMTP_PORT) || 587,
    usuario: process.env.SMTP_USER || '',
    clave: process.env.SMTP_PASSWORD || '',
    remitente: process.env.MAIL_FROM || process.env.SMTP_FROM || process.env.SMTP_USER || 'no-responder@localhost',
    urlPublica: process.env.APP_URL || ''
  },

  uploads: {
    dir: process.env.UPLOAD_DIR || 'uploads',
    maxSizeBytes: (Number(process.env.MAX_UPLOAD_MB) || 15) * 1024 * 1024
  }
};

if (env.nodeEnv === 'production' && (env.jwt.secret.length < 32 || ejemploJwt.test(env.jwt.secret))) {
  throw new Error('JWT_SECRET debe ser propio, aleatorio y de 32 caracteres o más en producción.');
}

module.exports = env;
