/** Envío por la API de Brevo (pruebas UNITARIAS: no sale nada a Internet). */
const { crear, separarRemitente } = require('../../backend/src/utils/correo');

const correo = crear({ brevoApiKey: 'clave-de-prueba', remitente: 'TUPA UNSAAC <tupa@example.com>' });
const mensaje = { para: 'ana@example.com', asunto: 'Asunto', texto: 'Texto con tildes: ñandú' };
afterEach(() => jest.restoreAllMocks());

test('envía el mensaje con la clave en la cabecera', async () => {
  const fetchFalso = jest.spyOn(global, 'fetch').mockResolvedValue(new Response('{"messageId":"1"}', { status: 201 }));
  await correo.enviar(mensaje);
  const [url, opciones] = fetchFalso.mock.calls[0];
  expect(url).toBe('https://api.brevo.com/v3/smtp/email');
  expect(opciones.headers['api-key']).toBe('clave-de-prueba');
  expect(JSON.parse(opciones.body)).toEqual({
    sender: { name: 'TUPA UNSAAC', email: 'tupa@example.com' }, to: [{ email: 'ana@example.com' }],
    subject: 'Asunto', textContent: 'Texto con tildes: ñandú'
  });
});

test.each([
  [new Response('{"message":"Key not found"}', { status: 401 }), 'Brevo respondió 401: Key not found'],
  [new Response('<html>', { status: 502 }), 'Brevo respondió 502: sin detalle']
])('un rechazo se informa sin revelar la clave', async (respuesta, esperado) => {
  jest.spyOn(global, 'fetch').mockResolvedValue(respuesta);
  await expect(correo.enviar(mensaje)).rejects.toThrow(esperado);
});

test.each([
  ['tupa@example.com', { email: 'tupa@example.com' }],
  ['"TUPA, Cusco" <a@example.com>', { name: 'TUPA, Cusco', email: 'a@example.com' }],
  ['<a@example.com>', { name: undefined, email: 'a@example.com' }]
])('separa el remitente %s', (remitente, esperado) => {
  expect(separarRemitente(remitente)).toEqual(esperado);
});
