/**
 * Caso de uso: Registrar solicitud de trámite (prueba UNITARIA).
 * Repositorios y transacción simulados: se ejercita la validación.
 */
jest.mock('../../backend/src/repositories/catalogoRepository');
jest.mock('../../backend/src/repositories/solicitudRepository');
jest.mock('../../backend/src/services/notificacionService');
jest.mock('../../backend/src/utils/transaccion', () => ({ enTransaccion: jest.fn(fn => fn('conexion')) }));

const catalogo = require('../../backend/src/repositories/catalogoRepository');
const repo = require('../../backend/src/repositories/solicitudRepository');
const { crear } = require('../../backend/src/services/solicitudService');

const VALIDO = {
  dni: '73456123', nombres: 'María', apellidoPaterno: 'Quispe', apellidoMaterno: 'Huamán', codigoAlumno: '190456',
  correo: 'maria@unsaac.edu.pe', telefono: '984123456', procedureCode: 'PE123299E43', voucher: '0001234567'
};

describe('solicitudService.crear (unitaria)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    catalogo.obtenerPorCodigo.mockResolvedValue({ codigo: 'PE123299E43', denominacion: 'Trámite' });
    catalogo.montoActivo.mockResolvedValue({ id: 10, monto: 25.5 });
    repo.voucherEnUso.mockResolvedValue(false);
    repo.crearSolicitud.mockResolvedValue(999);
    repo.obtenerPorInternalId.mockResolvedValue({
      id: '026PN5', status: 'SOLICITADO', dni: '73456123', email: 'maria@unsaac.edu.pe', phone: '984123456',
      voucher: '0001234567', nombres: 'María', files: []
    });
  });

  test.each([
    ['DNI corto', { dni: '123' }],
    ['DNI que no es texto', { dni: { a: 1 } }],
    ['nombres vacíos', { nombres: ' ' }],
    ['nombres con HTML', { nombres: '<img src=x>' }],
    ['nombres demasiado largos', { nombres: 'N'.repeat(31) }],
    ['apellido paterno vacío', { apellidoPaterno: '' }],
    ['correo inválido', { correo: 'sin-arroba' }],
    ['teléfono inválido', { telefono: 'abc' }],
    ['código de estudiante inválido', { codigoAlumno: '<b>' }],
    ['voucher demasiado largo', { voucher: '12345678901' }],
    ['trámite sin indicar', { procedureCode: '' }],
    ['tipo de solicitante inválido', { tipoSolicitante: 9 }]
  ])('rechaza %s', async (_, cambio) => {
    await expect(crear({ ...VALIDO, ...cambio }, [])).rejects.toMatchObject({ status: 400 });
    expect(repo.crearSolicitud).not.toHaveBeenCalled();
  });

  test('acepta nombres con tildes, eñes, guiones y apóstrofos', async () => {
    await expect(crear({ ...VALIDO, nombres: "José-Íñigo D'Ángelo" }, [])).resolves.toBeDefined();
  });

  test('rechaza un trámite inexistente', async () => {
    catalogo.obtenerPorCodigo.mockResolvedValue(null);
    await expect(crear(VALIDO, [])).rejects.toMatchObject({ status: 404 });
  });

  test('rechaza un trámite sin monto vigente', async () => {
    catalogo.montoActivo.mockResolvedValue(null);
    await expect(crear(VALIDO, [])).rejects.toMatchObject({ status: 409 });
  });

  test('rechaza un voucher ya usado', async () => {
    repo.voucherEnUso.mockResolvedValue(true);
    await expect(crear(VALIDO, [])).rejects.toMatchObject({ status: 409 });
    expect(repo.crearSolicitud).not.toHaveBeenCalled();
  });

  test('registra y responde sin datos personales', async () => {
    const resultado = await crear(VALIDO, []);
    expect(repo.crearSolicitud).toHaveBeenCalledWith('conexion', expect.objectContaining({ dni: '73456123', monto: 25.5 }));
    expect(resultado).toMatchObject({ id: '026PN5', status: 'SOLICITADO' });
    expect(JSON.stringify(resultado)).not.toMatch(/73456123|maria@|984123456|0001234567|María/);
  });
});
