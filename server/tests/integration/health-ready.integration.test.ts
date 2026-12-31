import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { disconnectDatabase } from '../../src/config/database.js';
import { startTestDatabase, stopTestDatabase } from '../support/mongo.js';

let mongo: MongoMemoryServer;
const app = createApp();

beforeAll(async () => {
  mongo = await startTestDatabase();
});

afterAll(async () => {
  await stopTestDatabase(mongo);
});

describe('GET /api/v1/health/ready', () => {
  it('reports ready while the database answers a ping', async () => {
    const response = await request(app).get('/api/v1/health/ready');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      data: {
        status: 'ready',
        checks: { database: 'up' },
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('mongodb');
  });

  it('returns 503 when the database connection is unavailable', async () => {
    await disconnectDatabase();

    const readiness = await request(app).get('/api/v1/health/ready');
    const liveness = await request(app).get('/api/v1/health');

    expect(readiness.status).toBe(503);
    expect(readiness.body).toMatchObject({
      success: false,
      error: {
        code: 'NOT_READY',
        details: { checks: { database: 'down' } },
      },
    });

    expect(liveness.status).toBe(200);
    expect(liveness.body).toMatchObject({ success: true, data: { status: 'ok' } });
  });
});
