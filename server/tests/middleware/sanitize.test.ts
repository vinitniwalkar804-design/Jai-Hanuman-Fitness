import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

const app = createApp();

describe('request sanitisation', () => {
  it('rejects Mongo operator keys in JSON bodies', async () => {
    const response = await request(app)
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Injection Attempt',
        email: { $ne: null },
        password: 'Password123',
      });

    expect(response.status).toBe(400);
    expect(response.body.error).toEqual({
      code: 'INVALID_REQUEST',
      message: 'The request contains unsupported fields.',
    });
  });

  it('rejects dotted, operator and prototype keys in nested payloads and queries', async () => {
    const nested = await request(app)
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Injection Attempt',
        email: { profile: { $ne: null } },
        password: 'Password123',
      });

    expect(nested.status).toBe(400);
    expect(nested.body.error.code).toBe('INVALID_REQUEST');

    const query = await request(app).get('/api/v1/health?filter[$ne]=active');
    expect(query.status).toBe(400);
    expect(query.body.error.code).toBe('INVALID_REQUEST');

    const prototype = await request(app)
      .post('/api/v1/auth/register')
      .set('Content-Type', 'application/json')
      .send(
        '{"fullName":"Injection Attempt","email":"member@example.com","password":"Password123","__proto__":{"polluted":true}}',
      );

    expect(prototype.status).toBe(400);
    expect(prototype.body.error.code).toBe('INVALID_REQUEST');
  });

  it('leaves legitimate dotted and at-sign string values untouched', async () => {
    const response = await request(app).get('/api/v1/health?email=member@example.com');

    expect(response.status).toBe(200);
  });

  it('adds a safe request ID and replaces unsafe caller values', async () => {
    const supplied = await request(app)
      .get('/api/v1/health')
      .set('X-Request-Id', 'support-case-1234');

    expect(supplied.headers['x-request-id']).toBe('support-case-1234');

    const unsafe = await request(app)
      .get('/api/v1/health')
      .set('X-Request-Id', 'bad id with spaces');

    expect(unsafe.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});
