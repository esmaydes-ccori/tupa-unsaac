const tramites = require('../services/tramiteService');
const oficinas = require('../services/oficinaService');
const usuarios = require('../services/usuarioService');
const notificaciones = require('../services/notificacionService');
const auditoria = require('../repositories/auditoriaRepository');

/** Convierte una acción en manejador: responde su resultado o pasa el error. */
const manejar = (accion, estado = 200) => async (req, res, next) => {
  try {
    const resultado = await accion(req);
    if (resultado === undefined) res.status(204).end();
    else res.status(estado).json(resultado);
  } catch (error) {
    next(error);
  }
};

async function paginar(listar, solicitada) {
  const pagina = Math.max(1, Math.floor(Number(solicitada)) || 1);
  const porPagina = 20;
  const { filas, total } = await listar({ pagina, porPagina });
  return { registros: filas, total, pagina, paginas: Math.max(1, Math.ceil(total / porPagina)) };
}

module.exports = {
  tramites: {
    listar: manejar(async () => ({ tramites: await tramites.listar() })),
    crear: manejar(req => tramites.crear(req.body, req.user), 201),
    actualizar: manejar(req => tramites.actualizar(req.params.codigo, req.body, req.user)),
    cambiarMonto: manejar(req => tramites.cambiarMonto(req.params.codigo, req.body, req.user), 201),
    eliminar: manejar(req => tramites.eliminar(req.params.codigo, req.user))
  },
  oficinas: {
    listar: manejar(async () => ({ oficinas: await oficinas.listar() })),
    crear: manejar(req => oficinas.crear(req.body, req.user), 201),
    actualizar: manejar(req => oficinas.actualizar(req.params.id, req.body, req.user)),
    eliminar: manejar(req => oficinas.eliminar(req.params.id, req.user))
  },
  usuarios: {
    listar: manejar(async () => ({ usuarios: await usuarios.listar(), perfiles: await usuarios.listarPerfiles() })),
    crear: manejar(req => usuarios.crear(req.body, req.user), 201),
    actualizar: manejar(req => usuarios.actualizar(req.params.usuario, req.body, req.user)),
    desactivar: manejar(req => usuarios.desactivar(req.params.usuario, req.user)),
    cambiarClave: manejar(req => usuarios.cambiarClave(req.params.usuario, req.body, req.user))
  },
  auditoria: {
    listar: manejar(req => paginar(auditoria.listar, req.query.pagina))
  },
  notificaciones: {
    listar: manejar(async req => ({
      ...await paginar(notificaciones.listar, req.query.pagina), configurado: notificaciones.correoConfigurado()
    })),
    reenviar: manejar(req => notificaciones.reenviar(req.params.id))
  }
};
