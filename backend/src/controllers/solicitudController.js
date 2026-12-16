const solicitudService = require('../services/solicitudService');
const { UPLOAD_ROOT } = require('../middleware/upload');
const { borrarArchivos } = require('../utils/archivos');
const AppError = require('../utils/AppError');

async function crear(req, res, next) {
  try {
    const solicitud = await solicitudService.crear(req.body, req.files);
    res.status(201).json(solicitud);
  } catch (error) {
    await borrarArchivos(req.files);
    next(error);
  }
}

async function registrarPago(req, res, next) {
  try {
    const solicitud = await solicitudService.registrarPago(req.params.id, req.body, req.files);
    res.status(201).json(solicitud);
  } catch (error) {
    await borrarArchivos(req.files);
    next(error);
  }
}

async function subsanar(req, res, next) {
  try {
    res.status(201).json(await solicitudService.subsanar(req.params.id, req.body, req.files));
  } catch (error) {
    await borrarArchivos(req.files);
    next(error);
  }
}

async function historial(req, res, next) {
  try {
    res.json({ historial: await solicitudService.obtenerHistorial(req.params.id) });
  } catch (error) {
    next(error);
  }
}

async function rastrear(req, res, next) {
  try {
    res.json(await solicitudService.rastrear(req.query.codigo, req.query.dni));
  } catch (error) {
    next(error);
  }
}

async function listar(req, res, next) {
  try {
    res.json(await solicitudService.listarBandeja(req.query, req.user));
  } catch (error) {
    next(error);
  }
}

async function cambiarEstado(req, res, next) {
  try {
    res.json(await solicitudService.cambiarEstado(req.params.id, req.body, req.user));
  } catch (error) {
    next(error);
  }
}

async function descargarArchivo(req, res, next) {
  try {
    const archivo = await solicitudService.obtenerArchivo(req.params.id, req.params.archivo);
    res.setHeader('Cache-Control', 'private, no-store');
    res.type(archivo.mime);
    res.sendFile(archivo.archivo, { root: UPLOAD_ROOT, cacheControl: false }, error => {
      if (error && !res.headersSent) next(new AppError(404, 'El archivo ya no está disponible en el servidor.'));
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { crear, registrarPago, subsanar, historial, rastrear, listar, cambiarEstado, descargarArchivo };
