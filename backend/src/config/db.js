const mysql = require('mysql2/promise');
const env = require('./env');

const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  connectionLimit: env.db.connectionLimit,
  waitForConnections: true,
  dateStrings: true
});

// Es la primera consulta de cada conexión: NOW() devuelve la hora de Perú.
pool.pool.on('connection', conexion => {
  conexion.query('SET time_zone = ?', [env.db.zonaHoraria]);
});

module.exports = pool;
