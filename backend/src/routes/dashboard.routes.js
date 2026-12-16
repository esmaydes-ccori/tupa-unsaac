const express = require('express');
const dashboardController = require('../controllers/dashboardController');
const { requireAuth } = require('../middleware/auth');
const { requirePermiso } = require('../middleware/rbac');

const router = express.Router();

router.get('/stats', requireAuth, requirePermiso('VER_ESTADISTICAS'), dashboardController.estadisticas);

module.exports = router;
