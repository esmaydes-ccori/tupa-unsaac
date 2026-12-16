/**
 * Crea las cuentas ficticias del panel, una por perfil, o renueva su
 * contraseña. Las contraseñas se leen de .env: nunca se escriben en el código
 * ni en el README, y no se muestran en pantalla.
 */
const bcrypt = require('bcryptjs');
const pool = require('../config/db');

const CUENTAS = [
  { usuario: 'ADMIN', perfil: 'ADMINISTRADOR', apellido: 'SISTEMA', variable: 'SEED_ADMIN_PASSWORD' },
  { usuario: 'UTD_DEMO', perfil: 'OPERADOR UTD', apellido: 'UTD', variable: 'SEED_DEMO_PASSWORD' },
  { usuario: 'CAJA_DEMO', perfil: 'USUARIO DE RECAUDACION', apellido: 'CAJA', variable: 'SEED_DEMO_PASSWORD' },
  { usuario: 'TESOR_DEMO', perfil: 'COORDINADOR DE TESORERIA', apellido: 'TESORERIA', variable: 'SEED_DEMO_PASSWORD' },
  { usuario: 'OTI_DEMO', perfil: 'OPERADOR DE OTI', apellido: 'OTI', variable: 'SEED_DEMO_PASSWORD' }
];

function leerClave(variable) {
  const clave = process.env[variable] || '';
  if (clave.length < 8) throw new Error(`Define ${variable} en tu archivo .env con 8 caracteres o más.`);
  return clave;
}

async function main() {
  const cuentas = CUENTAS.map(c => ({ ...c, clave: leerClave(c.variable) }));
  for (const { usuario, perfil, apellido, variable, clave } of cuentas) {
    await pool.query(
      "INSERT IGNORE INTO tusuario (cidtusuario, cnombres, cpaterno) VALUES (?, 'CUENTA', ?)", [usuario, apellido]
    );
    const [r] = await pool.query(
      `INSERT INTO tlogin (clogin, cidtusuario, nidtperfil, dfechainicio, ccontrasenia)
       SELECT ?, ?, nidtperfil, NOW(), ? FROM tperfil WHERE cdescripcionperfil = ?
       ON DUPLICATE KEY UPDATE ccontrasenia = VALUES(ccontrasenia)`,
      [usuario, usuario, await bcrypt.hash(clave, 10), perfil]
    );
    if (!r.affectedRows) throw new Error(`No existe el perfil ${perfil}.`);
    console.log(`Cuenta ${usuario} lista (contraseña de ${variable}).`);
  }
  await pool.end();
}

main().catch(error => {
  console.error('Error preparando las cuentas:', error.message);
  process.exit(1);
});
