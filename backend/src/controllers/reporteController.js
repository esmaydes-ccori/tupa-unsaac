const reporteService = require('../services/reporteService');

async function resumen(req, res, next) {
  try {
    res.json(await reporteService.generar(req.query));
  } catch (error) {
    next(error);
  }
}

async function exportar(req, res, next) {
  try {
    const { contenido, mime, nombre } = await reporteService.exportar(req.params.formato, req.query, req.user);
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(contenido);
  } catch (error) {
    next(error);
  }
}

module.exports = { resumen, exportar };
