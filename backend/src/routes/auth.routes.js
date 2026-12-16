const express = require('express');
const authController = require('../controllers/authController');
const { requireAuth } = require('../middleware/auth');
const { limiteLogin } = require('../middleware/limites');

const router = express.Router();

router.post('/login', limiteLogin, authController.login);
router.get('/me', requireAuth, authController.me);

module.exports = router;
