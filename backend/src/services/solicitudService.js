const solicitudRepository = require('../repositories/solicitudRepository');
const catalogoRepository = require('../repositories/catalogoRepository');
const notificaciones = require('./notificacionService');
const { enTransaccion } = require('../utils/transaccion');
const { validarContenido } = require('../utils/archivos');
const { ESTADOS, ESTADO_INICIAL, ESTADOS_SOLICITABLES, transicionesDesde, estadoTrasSubsanar } = require('../dominio/estados');
const { puedeAsignarEstado } = require('../dominio/permisos');
const AppError = require('../utils/AppError');

const TIPOS_SOLICITANTE_VALIDOS = [1, 2, 3];
const BLOQUEO_REGISTRO = 'tupa_registro';
const BLOQUEO_PAGO = 'tupa_pago';
const MENSAJE_NO_ENCONTRADO = 'No encontramos un expediente con ese código y DNI.';

const DESCRIPCIONES = {
  [ESTADOS.EN_PROCESO]: 'Expediente recibido. Requisitos en revisión por la dependencia responsable.',
  [ESTADOS.PAGADO]: 'Pago validado por Tesorería/Caja UNSAAC.',
  [ESTADOS.PAGADO_SIN_ADJUNTO]: 'Pago validado por Tesorería/Caja UNSAAC. El expediente no tiene documentos adjuntos.',
  [ESTADOS.CERRADO]: 'Procedimiento concluido.'
};

const texto = valor => (typeof valor === 'string' || typeof valor === 'number' ? String(valor).trim() : '');

function validarNombre(valor, etiqueta, obligatorio = true) {
  const limpio = texto(valor);
  if (!limpio) {
    if (obligatorio) throw new AppError(400, `${etiqueta}: dato obligatorio.`);
    return '';
  }
  if (limpio.length > 30) throw new AppError(400, `${etiqueta}: máximo 30 caracteres.`);
  if (!/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u.test(limpio)) {
    throw new AppError(400, `${etiqueta}: solo se permiten letras, espacios, guiones y apóstrofos.`);
  }
  return limpio;
}

function validarDni(valor) {
  const dni = texto(valor);
  if (!/^\d{8}$/.test(dni)) throw new AppError(400, 'El DNI debe tener 8 dígitos.');
  return dni;
}

function validarVoucher(valor) {
  const voucher = texto(valor).toUpperCase();
  if (voucher && !/^[A-Z0-9-]{4,10}$/.test(voucher)) {
    throw new AppError(400, 'El número de voucher debe tener de 4 a 10 letras o números.');
  }
  return voucher;
}

function validarContacto({ codigoAlumno, correo, telefono }) {
  const contacto = { codigoAlumno: texto(codigoAlumno), correo: texto(correo), telefono: texto(telefono) };
  if (contacto.codigoAlumno && !/^[A-Za-z0-9-]{1,15}$/.test(contacto.codigoAlumno)) {
    throw new AppError(400, 'El código de estudiante no es válido.');
  }
  if (contacto.correo && (contacto.correo.length > 100 || !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(contacto.correo))) {
    throw new AppError(400, 'El correo electrónico no es válido.');
  }
  if (contacto.telefono && !/^\+?[\d ]{6,15}$/.test(contacto.telefono)) {
    throw new AppError(400, 'El teléfono no es válido.');
  }
  return contacto;
}

const aRegistrosDeArchivo = files => (files || []).map(file => ({
  nombreOriginal: file.originalname.slice(0, 255),
  archivo: file.filename,
  mime: file.mimetype,
  tamanio: file.size
}));

/**
 * Lo único que se muestra sin iniciar sesión. Nunca incluye DNI, correo,
 * teléfono, voucher ni archivos.
 */
function vistaPublica(solicitud) {
  return {
    id: solicitud.id,
    numeroTramite: solicitud.numeroTramite,
    status: solicitud.status,
    fechaRegistro: solicitud.fechaRegistro,
    procedureCode: solicitud.procedureCode,
    procedureName: solicitud.procedureName,
    monto: solicitud.monto,
    office: solicitud.office,
    pagoRegistrado: Boolean(solicitud.voucher)
  };
}

function vistaPanel(solicitud, usuario) {
  return {
    ...solicitud,
    transiciones: transicionesDesde(solicitud.status, solicitud.monto)
      .filter(estado => puedeAsignarEstado(usuario.perfil, estado))
  };
}

async function exigirVoucherLibre(conexion, voucher, exceptoId) {
  if (voucher && await solicitudRepository.voucherEnUso(conexion, voucher, exceptoId)) {
    throw new AppError(409, 'Ese número de voucher ya está registrado en otro expediente.');
  }
}

async function crear(payload = {}, files = []) {
  const dni = validarDni(payload.dni);
  const nombres = validarNombre(payload.nombres, 'Nombres');
  const apellidoPaterno = validarNombre(payload.apellidoPaterno, 'Apellido paterno');
  const apellidoMaterno = validarNombre(payload.apellidoMaterno, 'Apellido materno', false);
  const contacto = validarContacto(payload);
  const voucher = validarVoucher(payload.voucher);
  const procedureCode = texto(payload.procedureCode);
  if (!procedureCode) throw new AppError(400, 'Debes seleccionar un trámite del catálogo.');

  const tipoSolicitante = Number(payload.tipoSolicitante ?? 1);
  if (!TIPOS_SOLICITANTE_VALIDOS.includes(tipoSolicitante)) throw new AppError(400, 'Tipo de solicitante inválido.');

  const tramite = await catalogoRepository.obtenerPorCodigo(procedureCode);
  if (!tramite) throw new AppError(404, 'El trámite seleccionado no existe en el catálogo.');
  const montoInfo = await catalogoRepository.montoActivo(procedureCode);
  if (!montoInfo) throw new AppError(409, 'El trámite seleccionado no tiene un monto vigente configurado.');

  await validarContenido(files);
  const archivos = aRegistrosDeArchivo(files);

  // Solicitante, solicitud, archivos e historial se guardan juntos o no se guardan.
  const internalId = await enTransaccion(async conexion => {
    await exigirVoucherLibre(conexion, voucher);
    const id = await solicitudRepository.crearSolicitud(conexion, {
      dni, nombres, apellidoPaterno, apellidoMaterno, contacto, voucher, tipoSolicitante,
      ccodigo: procedureCode,
      nidtmontotramite: montoInfo.id,
      denominacion: tramite.denominacion,
      monto: montoInfo.monto
    });
    await solicitudRepository.insertarArchivos(conexion, id, archivos);
    await solicitudRepository.insertarHistorial(
      conexion, id, ESTADO_INICIAL,
      `Trámite ingresado mediante portal web. ${archivos.length} documento(s) adjunto(s). Monto: S/ ${Number(montoInfo.monto).toFixed(2)}.`
    );
    await notificaciones.encolar(conexion, { internalId: id, estado: ESTADO_INICIAL });
    return id;
  }, { bloqueo: BLOQUEO_REGISTRO });

  return vistaPublica(await solicitudRepository.obtenerPorInternalId(internalId));
}

async function registrarPago(codigo, payload = {}, files = []) {
  const dni = validarDni(payload.dni);
  const voucher = validarVoucher(payload.voucher);
  if (!voucher) throw new AppError(400, 'Ingresa el número de voucher.');

  const solicitud = await solicitudRepository.obtenerPorCodigoYDni(texto(codigo), dni);
  if (!solicitud) throw new AppError(404, MENSAJE_NO_ENCONTRADO);
  if (solicitud.monto === 0) throw new AppError(409, 'Este trámite es gratuito; no requiere pago.');

  await validarContenido(files);
  const archivos = aRegistrosDeArchivo(files);

  // Mismo bloqueo que el registro: así dos personas no usan el mismo voucher a la vez.
  await enTransaccion(async conexion => {
    const actual = await solicitudRepository.bloquearSolicitud(conexion, solicitud.internalId);
    if (![ESTADOS.SOLICITADO, ESTADOS.EN_PROCESO, ESTADOS.OBSERVADO].includes(actual.estado)) {
      throw new AppError(409, `El expediente está en estado ${actual.estado} y ya no admite registrar un pago.`);
    }
    if (actual.voucher) {
      throw new AppError(409, 'Este expediente ya tiene un voucher registrado. Para corregirlo, acude a la oficina.');
    }
    await exigirVoucherLibre(conexion, voucher);
    await solicitudRepository.guardarVoucher(conexion, solicitud.internalId, voucher);
    await solicitudRepository.insertarArchivos(conexion, solicitud.internalId, archivos);
    await solicitudRepository.insertarHistorial(
      conexion, solicitud.internalId, actual.estado,
      'El solicitante registró su comprobante de pago. Pendiente de validación.'
    );
  }, { bloqueo: BLOQUEO_REGISTRO });

  return vistaPublica(await solicitudRepository.obtenerPorInternalId(solicitud.internalId));
}

/**
 * El solicitante responde a una observación con archivos, una explicación o,
 * si el pago aún no está validado, un voucher corregido.
 */
async function subsanar(codigo, payload = {}, files = []) {
  const dni = validarDni(payload.dni);
  const voucher = validarVoucher(payload.voucher);
  const comentario = texto(payload.comentario);
  if (comentario.length > 400) throw new AppError(400, 'La explicación admite 400 caracteres como máximo.');
  if (!comentario && !voucher && !files.length) {
    throw new AppError(400, 'Adjunta un archivo, corrige el voucher o escribe una explicación.');
  }

  const solicitud = await solicitudRepository.obtenerPorCodigoYDni(texto(codigo), dni);
  if (!solicitud) throw new AppError(404, MENSAJE_NO_ENCONTRADO);

  await validarContenido(files);
  const archivos = aRegistrosDeArchivo(files);

  await enTransaccion(async conexion => {
    const actual = await solicitudRepository.bloquearSolicitud(conexion, solicitud.internalId);
    if (actual.estado !== ESTADOS.OBSERVADO) {
      throw new AppError(409, `El expediente está en estado ${actual.estado}; no tiene observaciones por subsanar.`);
    }
    if (voucher) {
      if (actual.pagado) throw new AppError(409, 'El pago ya fue validado; no se puede cambiar el voucher.');
      if (actual.monto === 0) throw new AppError(409, 'Este trámite es gratuito; no requiere voucher.');
      await exigirVoucherLibre(conexion, voucher, solicitud.internalId);
      await solicitudRepository.guardarVoucher(conexion, solicitud.internalId, voucher);
    }
    await solicitudRepository.insertarArchivos(conexion, solicitud.internalId, archivos);

    const estado = estadoTrasSubsanar({ pagado: actual.pagado, tieneArchivos: actual.tieneArchivos || archivos.length > 0 });
    await solicitudRepository.actualizarEstado(conexion, solicitud.internalId, estado);
    const resumen = `Observación subsanada por el solicitante. ${archivos.length} archivo(s) nuevo(s)${voucher ? '; voucher corregido' : ''}.`;
    await solicitudRepository.insertarHistorial(
      conexion, solicitud.internalId, estado, comentario ? `${resumen} ${comentario}` : resumen
    );
    await notificaciones.encolar(conexion, {
      internalId: solicitud.internalId, estado, detalle: 'Recibimos tu subsanación; la oficina la revisará.'
    });
  }, { bloqueo: BLOQUEO_REGISTRO });

  return vistaPublica(await solicitudRepository.obtenerPorInternalId(solicitud.internalId));
}

/** Exige código y DNI juntos: el DNI solo no basta para ver un expediente. */
async function rastrear(codigo, dni) {
  const codigoLimpio = texto(codigo);
  if (!codigoLimpio) throw new AppError(400, 'Ingresa el código de trámite.');
  const solicitud = await solicitudRepository.obtenerPorCodigoYDni(codigoLimpio, validarDni(dni));
  if (!solicitud) throw new AppError(404, MENSAJE_NO_ENCONTRADO);
  return { ...vistaPublica(solicitud), history: await solicitudRepository.historial(solicitud.internalId) };
}

async function listarBandeja(filtros, usuario) {
  const pagina = Math.max(1, Math.floor(Number(filtros.pagina)) || 1);
  const porPagina = Math.min(100, Math.max(1, Math.floor(Number(filtros.porPagina)) || 20));
  const { filas, total } = await solicitudRepository.listar({
    estado: texto(filtros.estado),
    officeId: texto(filtros.officeId),
    search: texto(filtros.search),
    pagina,
    porPagina
  });
  return {
    resultados: filas.map(fila => vistaPanel(fila, usuario)),
    total,
    pagina,
    porPagina,
    paginas: Math.max(1, Math.ceil(total / porPagina))
  };
}

/**
 * Aplica una transición del autómata. `estadoEsperado` es el estado que la
 * persona veía en pantalla: si otro operador ya lo cambió, se rechaza.
 */
async function cambiarEstado(codigo, datos, usuario) {
  const { estado, observacion, estadoEsperado } = datos || {};
  if (!ESTADOS_SOLICITABLES.includes(estado)) {
    throw new AppError(400, `Estado inválido. Debe ser uno de: ${ESTADOS_SOLICITABLES.join(', ')}.`);
  }
  if (!puedeAsignarEstado(usuario.perfil, estado)) {
    throw new AppError(403, `Tu perfil (${usuario.perfil}) no puede marcar un expediente como ${estado}.`);
  }
  const motivo = texto(observacion);
  if (motivo.length > 500) throw new AppError(400, 'La observación admite 500 caracteres como máximo.');
  if ([ESTADOS.ANULADO, ESTADOS.OBSERVADO].includes(estado) && !motivo) {
    throw new AppError(400, `Escribe el motivo para ${estado === ESTADOS.ANULADO ? 'anular' : 'observar'} el expediente.`);
  }

  const internalId = await solicitudRepository.obtenerInternalIdPorCodigo(texto(codigo));
  if (!internalId) throw new AppError(404, 'No se encontró el expediente.');

  await enTransaccion(async conexion => {
    const actual = await solicitudRepository.bloquearSolicitud(conexion, internalId);
    if (estadoEsperado && estadoEsperado !== actual.estado) {
      throw new AppError(409, `Otra persona ya cambió este expediente a ${actual.estado}. Actualiza la bandeja.`);
    }
    if (!transicionesDesde(actual.estado, actual.monto).includes(estado)) {
      throw new AppError(409, `No se puede pasar de ${actual.estado} a ${estado}.`);
    }

    const levantada = actual.estado === ESTADOS.OBSERVADO && estado === ESTADOS.EN_PROCESO;
    let estadoFinal = estado;
    if (estado === ESTADOS.PAGADO) {
      if (!actual.voucher) {
        throw new AppError(409, 'El expediente no tiene voucher registrado; no se puede validar el pago.');
      }
      if (!actual.tieneArchivos) estadoFinal = ESTADOS.PAGADO_SIN_ADJUNTO;
      await solicitudRepository.validarPago(conexion, internalId, estadoFinal);
    } else {
      if (levantada) estadoFinal = estadoTrasSubsanar(actual);
      await solicitudRepository.actualizarEstado(conexion, internalId, estadoFinal);
    }

    // El historial guarda el estado que realmente quedó en la base.
    await solicitudRepository.insertarHistorial(
      conexion, internalId, estadoFinal,
      motivo || (levantada ? 'La oficina levantó la observación.' : DESCRIPCIONES[estadoFinal]), usuario.cidtusuario
    );
    await notificaciones.encolar(conexion, { internalId, estado: estadoFinal, detalle: motivo });
  }, estado === ESTADOS.PAGADO ? { bloqueo: BLOQUEO_PAGO } : undefined);

  return vistaPanel(await solicitudRepository.obtenerPorInternalId(internalId), usuario);
}

async function obtenerHistorial(codigo) {
  const internalId = await solicitudRepository.obtenerInternalIdPorCodigo(texto(codigo));
  if (!internalId) throw new AppError(404, 'No se encontró el expediente.');
  return solicitudRepository.historialInterno(internalId);
}

async function obtenerArchivo(codigo, nombre) {
  const internalId = await solicitudRepository.obtenerInternalIdPorCodigo(texto(codigo));
  const archivo = internalId && await solicitudRepository.buscarArchivo(internalId, texto(nombre));
  if (!archivo) throw new AppError(404, 'No se encontró el archivo.');
  return archivo;
}

module.exports = { crear, registrarPago, subsanar, obtenerHistorial, rastrear, listarBandeja, cambiarEstado, obtenerArchivo };
