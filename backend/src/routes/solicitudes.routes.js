const express = require('express');
const solicitudController = require('../controllers/solicitudController');
const { requireAuth } = require('../middleware/auth');
const { requirePermiso } = require('../middleware/rbac');
const { limiteConsulta, limiteRegistro } = require('../middleware/limites');
const { upload } = require('../middleware/upload');

const router = express.Router();

// Rutas públicas (portal del estudiante)
router.post('/', limiteRegistro, upload.array('files', 5), solicitudController.crear);
router.get('/rastreo', limiteConsulta, solicitudController.rastrear);
router.post('/:id/pago', limiteConsulta, upload.array('files', 2), solicitudController.registrarPago);
router.post('/:id/subsanacion', limiteConsulta, upload.array('files', 5), solicitudController.subsanar);

// Rutas del panel administrativo (requieren sesión y permiso)
router.get('/', requireAuth, requirePermiso('VER_BANDEJA'), solicitudController.listar);
router.get('/:id/historial', requireAuth, requirePermiso('VER_BANDEJA'), solicitudController.historial);
router.patch('/:id/estado', requireAuth, requirePermiso('CAMBIAR_ESTADO'), solicitudController.cambiarEstado);
router.get('/:id/archivos/:archivo', requireAuth, requirePermiso('VER_ARCHIVOS'), solicitudController.descargarArchivo);

module.exports = router;
