const express = require('express');
const { tramites, oficinas, usuarios, auditoria, notificaciones } = require('../controllers/mantenimientoController');
const { requireAuth } = require('../middleware/auth');
const { requirePermiso } = require('../middleware/rbac');

const router = express.Router();

// Todo el mantenimiento es exclusivo del administrador.
router.use(requireAuth, requirePermiso('MANTENIMIENTO'));

router.get('/tramites', tramites.listar);
router.post('/tramites', tramites.crear);
router.put('/tramites/:codigo', tramites.actualizar);
router.post('/tramites/:codigo/montos', tramites.cambiarMonto);
router.delete('/tramites/:codigo', tramites.eliminar);

router.get('/oficinas', oficinas.listar);
router.post('/oficinas', oficinas.crear);
router.put('/oficinas/:id', oficinas.actualizar);
router.delete('/oficinas/:id', oficinas.eliminar);

router.get('/usuarios', usuarios.listar);
router.post('/usuarios', usuarios.crear);
router.put('/usuarios/:usuario', usuarios.actualizar);
router.post('/usuarios/:usuario/desactivar', usuarios.desactivar);
router.put('/usuarios/:usuario/clave', usuarios.cambiarClave);

router.get('/auditoria', auditoria.listar);

router.get('/notificaciones', notificaciones.listar);
router.post('/notificaciones/:id/reenviar', notificaciones.reenviar);

module.exports = router;
