const express = require('express');
const reporteController = require('../controllers/reporteController');
const { requireAuth } = require('../middleware/auth');
const { requirePermiso } = require('../middleware/rbac');

const router = express.Router();

router.use(requireAuth, requirePermiso('EXPORTAR_REPORTES'));

// Filtros opcionales: ?desde=&hasta=&officeId=&estado=
router.get('/', reporteController.resumen);
router.get('/exportar/:formato', reporteController.exportar);

module.exports = router;
