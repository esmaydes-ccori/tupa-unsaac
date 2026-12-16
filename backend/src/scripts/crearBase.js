/** Crea la base de datos con la estructura de database/esquema.sql, si está vacía. */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const env = require('../config/env');

const ESQUEMA = path.join(__dirname, '..', '..', '..', 'database', 'esquema.sql');

async function main() {
  const { host, port, user, password, database } = env.db;
  const conexion = await mysql.createConnection({ host, port, user, password, charset: 'utf8mb4', multipleStatements: true });
  try {
    await conexion.query(`CREATE DATABASE IF NOT EXISTS ${mysql.escapeId(database)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conexion.changeUser({ database });

    const [tablas] = await conexion.query('SHOW TABLES');
    const nombres = tablas.map(t => Object.values(t)[0].toLowerCase());
    if (nombres.includes('talumno')) {
      throw new Error(`"${database}" es la base anterior, de otra universidad. Pon otro nombre en DB_NAME, por ejemplo tupa_unsaac.`);
    }
    if (nombres.length) {
      console.log(`La base "${database}" ya tiene tablas; no se modificó.`);
      return;
    }
    await conexion.query(fs.readFileSync(ESQUEMA, 'utf8'));
    console.log(`Base "${database}" creada.`);
  } finally {
    await conexion.end();
  }
}

main().catch(error => {
  console.error('Error creando la base:', error.message);
  process.exit(1);
});
