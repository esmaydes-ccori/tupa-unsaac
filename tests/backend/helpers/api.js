/** Utilidades compartidas por las pruebas de integración del backend. */
const request = require('supertest');
const app = require('../../../backend/src/app');
const pool = require('../../../backend/src/config/db');

const PDF = Buffer.from('%PDF-1.4 contenido de prueba');

// Prefijo 79: distingue los registros creados por las pruebas.
const dniAleatorio = () => `79${String(Math.floor(100000 + Math.random() * 899999))}`;
const voucherAleatorio = () => `V${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;

async function login(clogin) {
  const clave = clogin === 'ADMIN' ? process.env.SEED_ADMIN_PASSWORD : process.env.SEED_DEMO_PASSWORD;
  const res = await request(app).post('/api/auth/login').send({ clogin, password: clave });
  if (res.status !== 200) throw new Error(`No se pudo iniciar sesión con ${clogin}. Revisa SEED_* en .env y ejecuta npm run db:seed.`);
  return res.body.token;
}

async function buscarTramite(conCosto = true) {
  const res = await request(app).get('/api/catalogo');
  return res.body.catalog.find(t => (conCosto ? t.monto > 0 : t.monto === 0));
}

async function registrar({ archivos = 0, conCosto = true, ...campos } = {}) {
  const tramite = await buscarTramite(conCosto);
  const datos = { dni: dniAleatorio(), nombres: 'Carlos', apellidoPaterno: 'Mamani', procedureCode: tramite.codigo, ...campos };
  const peticion = request(app).post('/api/solicitudes');
  Object.entries(datos).forEach(([campo, valor]) => peticion.field(campo, valor));
  for (let i = 1; i <= archivos; i += 1) {
    peticion.attach('files', PDF, { filename: `documento_requisito_numero_${i}.pdf`, contentType: 'application/pdf' });
  }
  const res = await peticion;
  return { res, id: res.body.id, dni: datos.dni };
}

const cambiarEstado = (token, id, cuerpo) => request(app)
  .patch(`/api/solicitudes/${id}/estado`).set('Authorization', `Bearer ${token}`).send(cuerpo);

const rastrear = (codigo, dni) => request(app).get('/api/solicitudes/rastreo').query({ codigo, dni });

async function verEnBandeja(token, id) {
  const res = await request(app).get('/api/solicitudes').query({ search: id }).set('Authorization', `Bearer ${token}`);
  return res.body.resultados.find(r => r.id === id);
}

module.exports = { app, pool, request, PDF, dniAleatorio, voucherAleatorio, login, buscarTramite, registrar, cambiarEstado, rastrear, verEnBandeja };
