const express = require('express');

const pool = require('../config/db');
const { esDemostracion } = require('../repositories/auditoriaRepository');

const router = express.Router();

// Lo usa el servidor de despliegue para saber si la aplicación responde.
router.get('/salud', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ estado: 'ok' });
  } catch {
    res.status(503).json({ estado: 'sin conexión a la base de datos' });
  }
});

router.use('/auth', require('./auth.routes'));
router.use('/catalogo', require('./catalogo.routes'));
router.use('/unidades', require('./unidades.routes'));
router.use('/solicitudes', require('./solicitudes.routes'));
router.use('/mantenimiento', require('./mantenimiento.routes'));
router.use('/reportes', require('./reportes.routes'));
// La página lo consulta para advertir que los datos son ficticios.
router.get('/demostracion', async (req, res, next) => {
  try {
    res.json({ demostracion: await esDemostracion() });
  } catch (error) {
    next(error);
  }
});
router.use('/dashboard', require('./dashboard.routes'));

module.exports = router;
