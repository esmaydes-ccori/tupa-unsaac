const { tienePermiso } = require('../dominio/permisos');

/** Exige que el perfil de la sesión tenga el permiso indicado (ver dominio/permisos.js). */
function requirePermiso(permiso) {
  return function rbacMiddleware(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Se requiere autenticación.' });
    }
    if (!tienePermiso(req.user.perfil, permiso)) {
      return res.status(403).json({ error: `Tu perfil (${req.user.perfil}) no tiene permiso para realizar esta acción.` });
    }
    return next();
  };
}

module.exports = { requirePermiso };
