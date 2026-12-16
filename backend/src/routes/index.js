const express = require('express');

const { esDemostracion } = require('../repositories/auditoriaRepository');

const router = express.Router();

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
