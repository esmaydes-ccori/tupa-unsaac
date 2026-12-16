const jwt = require('jsonwebtoken');
const env = require('../config/env');
const authRepository = require('../repositories/authRepository');
const { cuentaVigente, huellaClave } = require('../utils/cuenta');

/**
 * Verifica el token y consulta la cuenta en cada petición: si se desactivó, o
 * cambió su perfil o su contraseña, el efecto es inmediato.
 */
async function requireAuth(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Se requiere autenticación. Inicia sesión en el panel administrativo.' });
  }

  let datos;
  try {
    datos = jwt.verify(token, env.jwt.secret);
  } catch {
    return res.status(401).json({ error: 'Sesión inválida o expirada. Vuelve a iniciar sesión.' });
  }

  try {
    const cuenta = await authRepository.findLoginByUsername(datos.clogin);
    if (!cuenta || !cuentaVigente(cuenta) || huellaClave(cuenta.ccontrasenia) !== datos.huella) {
      return res.status(401).json({ error: 'Tu sesión ya no es válida. Vuelve a iniciar sesión.' });
    }
    req.user = { clogin: cuenta.clogin, cidtusuario: cuenta.cidtusuario, perfil: cuenta.cdescripcionperfil };
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = { requireAuth };
