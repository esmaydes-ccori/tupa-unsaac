/** Espera a que MySQL acepte conexiones. Si no lo logra en 2 minutos, explica por qué. */
const mysql = require('mysql2/promise');
const { db } = require('../config/env');

const INTENTOS = 60;
const PAUSA_MS = 2000;
const SIN_REMEDIO = new Set(['ER_ACCESS_DENIED_ERROR', 'ER_HOST_NOT_PRIVILEGED']);

async function main() {
  console.log(`Esperando a MySQL en ${db.host}:${db.port}...`);
  for (let i = 1; ; i += 1) {
    try {
      const conexion = await mysql.createConnection({ host: db.host, port: db.port, user: db.user, password: db.password });
      await conexion.end();
      return;
    } catch (error) {
      if (SIN_REMEDIO.has(error.code) || i >= INTENTOS) throw error;
      await new Promise(listo => setTimeout(listo, PAUSA_MS));
    }
  }
}

main().catch(error => {
  console.error(`No se pudo conectar a MySQL (${error.code}). Revisa DB_HOST, DB_PORT, DB_USER y DB_PASSWORD.`);
  process.exit(1);
});
