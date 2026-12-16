/**
 * Caso de uso: Cambiar estado del expediente (prueba UNITARIA).
 * Repositorio y transacción simulados: solo se ejercita la regla de negocio.
 */
jest.mock('../../backend/src/repositories/solicitudRepository');
jest.mock('../../backend/src/services/notificacionService');
jest.mock('../../backend/src/utils/transaccion', () => ({ enTransaccion: jest.fn(fn => fn('conexion')) }));

const repo = require('../../backend/src/repositories/solicitudRepository');
const notificaciones = require('../../backend/src/services/notificacionService');
const { cambiarEstado } = require('../../backend/src/services/solicitudService');

const ADMIN = { perfil: 'ADMINISTRADOR', cidtusuario: 'ADMIN' };
const CAJA = { perfil: 'USUARIO DE RECAUDACION', cidtusuario: 'CAJA' };
const expediente = (datos = {}) => ({ estado: 'SOLICITADO', voucher: 'V1234', monto: 50, tieneArchivos: true, ...datos });

describe('solicitudService.cambiarEstado (unitaria)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    repo.obtenerInternalIdPorCodigo.mockResolvedValue(42);
    repo.bloquearSolicitud.mockResolvedValue(expediente());
    repo.obtenerPorInternalId.mockResolvedValue({ id: '026PN5', status: 'EN PROCESO', monto: 50 });
  });

  const esperaRechazo = async (promesa, status) => {
    await expect(promesa).rejects.toMatchObject({ status });
    expect(repo.actualizarEstado).not.toHaveBeenCalled();
    expect(repo.validarPago).not.toHaveBeenCalled();
    expect(repo.insertarHistorial).not.toHaveBeenCalled();
  };

  test.each(['ESTADO-INVENTADO', 'SOLICITADO', 'PAGADO SIN ADJUNTO', undefined])('rechaza pedir el estado %s', estado =>
    esperaRechazo(cambiarEstado('X', { estado }, ADMIN), 400));

  test('rechaza cuando el expediente no existe', () => {
    repo.obtenerInternalIdPorCodigo.mockResolvedValue(null);
    return esperaRechazo(cambiarEstado('X', { estado: 'EN PROCESO' }, ADMIN), 404);
  });

  test('rechaza un estado que no corresponde al perfil', () =>
    esperaRechazo(cambiarEstado('X', { estado: 'EN PROCESO' }, CAJA), 403));

  test('rechaza reabrir un expediente cerrado', () => {
    repo.bloquearSolicitud.mockResolvedValue(expediente({ estado: 'CERRADO' }));
    return esperaRechazo(cambiarEstado('X', { estado: 'EN PROCESO' }, ADMIN), 409);
  });

  test('rechaza cerrar sin pago un trámite con costo', () => {
    repo.bloquearSolicitud.mockResolvedValue(expediente({ estado: 'EN PROCESO' }));
    return esperaRechazo(cambiarEstado('X', { estado: 'CERRADO' }, ADMIN), 409);
  });

  test('rechaza si otro operador ya cambió el estado', () =>
    esperaRechazo(cambiarEstado('X', { estado: 'ANULADO', observacion: 'x', estadoEsperado: 'EN PROCESO' }, ADMIN), 409));

  test.each(['ANULADO', 'OBSERVADO'])('exige motivo para pasar a %s', estado =>
    esperaRechazo(cambiarEstado('X', { estado, observacion: '  ' }, ADMIN), 400));

  test('rechaza validar el pago si no hay voucher', () => {
    repo.bloquearSolicitud.mockResolvedValue(expediente({ voucher: '' }));
    return esperaRechazo(cambiarEstado('X', { estado: 'PAGADO' }, ADMIN), 409);
  });

  test('EN PROCESO actualiza el estado y registra el historial en la misma transacción', async () => {
    await cambiarEstado('X', { estado: 'EN PROCESO' }, ADMIN);
    expect(repo.actualizarEstado).toHaveBeenCalledWith('conexion', 42, 'EN PROCESO');
    expect(repo.insertarHistorial).toHaveBeenCalledWith('conexion', 42, 'EN PROCESO', expect.any(String), 'ADMIN');
  });

  test.each([[true, 'PAGADO'], [false, 'PAGADO SIN ADJUNTO']])(
    'al pagar con archivos=%s, estado e historial quedan en %s', async (tieneArchivos, final) => {
      repo.bloquearSolicitud.mockResolvedValue(expediente({ tieneArchivos }));
      await cambiarEstado('X', { estado: 'PAGADO' }, CAJA);
      expect(repo.validarPago).toHaveBeenCalledWith('conexion', 42, final);
      expect(repo.insertarHistorial).toHaveBeenCalledWith('conexion', 42, final, expect.any(String), 'CAJA');
    });

  test('guarda la observación escrita por el operador', async () => {
    await cambiarEstado('X', { estado: 'ANULADO', observacion: 'Voucher ilegible' }, ADMIN);
    expect(repo.insertarHistorial).toHaveBeenCalledWith('conexion', 42, 'ANULADO', 'Voucher ilegible', 'ADMIN');
    expect(notificaciones.encolar).toHaveBeenCalledWith('conexion', { internalId: 42, estado: 'ANULADO', detalle: 'Voucher ilegible' });
  });
});
