import { afterEach, describe, expect, it } from 'vitest';
import {
  DatabaseConnectionError,
  connectDatabase,
  disconnectDatabase,
  getDatabaseReadiness,
  getDatabaseStatus,
  getLastConnectionError,
  redactMongoConnectionDetails,
} from '../../src/config/database.js';

afterEach(async () => {
  await disconnectDatabase();
});

describe('database configuration', () => {
  it('refuses to connect when MONGODB_URI is empty', async () => {
    let caught: unknown;

    try {
      await connectDatabase({ uri: '   ' });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(DatabaseConnectionError);
    expect(caught).toMatchObject({ code: 'DATABASE_NOT_CONFIGURED' });
    expect(getDatabaseStatus()).toMatchObject({ ready: false, configured: false });
    expect((await getDatabaseReadiness()).detail).toBe('not_configured');
  });

  it('reports a clear failure without exposing credentials', async () => {
    const username = 'jhf-test-user';
    const password = 'super-secret-password';
    const uri = `mongodb://${username}:${password}@127.0.0.1:1/jhf_test`;

    let caught: unknown;

    try {
      await connectDatabase({ uri, serverSelectionTimeoutMS: 200 });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(DatabaseConnectionError);
    expect(caught).toMatchObject({ code: 'DATABASE_CONNECTION_FAILED' });

    const message = caught instanceof Error ? caught.message : String(caught);
    expect(message).not.toContain(username);
    expect(message).not.toContain(password);
    expect(message).not.toContain(uri);

    expect(getLastConnectionError() ?? '').not.toContain(username);
    expect(getLastConnectionError() ?? '').not.toContain(password);
    expect(getDatabaseStatus()).toMatchObject({ ready: false, configured: true });
    expect((await getDatabaseReadiness()).detail).toBe('not_connected');
  });

  it('redacts MongoDB URIs from driver text', () => {
    const uri = 'mongodb+srv://user:password@cluster.example.com/jhf';
    const redacted = redactMongoConnectionDetails(
      `failed to connect to ${uri}; retry mongodb://user:password@localhost:27017/jhf`,
      uri,
    );

    expect(redacted).not.toContain('password');
    expect(redacted).toContain('[redacted MongoDB URI]');
  });
});
