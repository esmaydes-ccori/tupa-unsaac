/** El registro público tiene un tope por red (prueba UNITARIA). */
const express = require('express');
const request = require('supertest');

test('al superar el tope responde 429 con un mensaje claro', async () => {
  jest.resetModules();
  const anterior = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  process.env.LIMITE_REGISTROS = '2';
  const { limiteRegistro } = require('../../backend/src/middleware/limites');
  const app = express().post('/', limiteRegistro, (req, res) => res.status(201).end());
  try {
    expect((await request(app).post('/')).status).toBe(201);
    expect((await request(app).post('/')).status).toBe(201);
    const bloqueada = await request(app).post('/');
    expect(bloqueada.status).toBe(429);
    expect(bloqueada.body.error).toMatch(/Espera 15 minutos/);
  } finally {
    process.env.NODE_ENV = anterior;
    delete process.env.LIMITE_REGISTROS;
  }
});
