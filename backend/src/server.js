const app = require('./app');
const env = require('./config/env');
const { iniciarEnvios } = require('./services/notificacionService');

const servidor = app.listen(env.port, env.ip, () => {
  console.log('=======================================================');
  console.log(`🚀 UNSAAC TUPA Platform (API + Web) escuchando en: http://localhost:${env.port}`);
  console.log(`   Entorno: ${env.nodeEnv}`);
  iniciarEnvios();
  console.log('=======================================================');
});

// Al actualizar o reiniciar, termina las peticiones en curso antes de salir.
for (const senal of ['SIGTERM', 'SIGINT']) {
  process.on(senal, () => {
    servidor.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 8000).unref();
  });
}
