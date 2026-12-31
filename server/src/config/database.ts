import mongoose from 'mongoose';
import { env } from './env.js';

/**
 * MongoDB connection lifecycle.
 *
 * The URI is read only from server-side configuration (or an explicit override used by
 * isolated tests). It is never returned by status/readiness helpers and is redacted from
 * connection error messages before they are logged.
 */

export type DatabaseState =
  'disconnected' | 'connected' | 'connecting' | 'disconnecting' | 'uninitialized';

export type DatabaseReadinessDetail =
  'connected' | 'not_connected' | 'not_configured' | 'ping_failed';

export interface DatabaseStatus {
  ready: boolean;
  state: DatabaseState;
  configured: boolean;
}

export interface DatabaseReadiness extends DatabaseStatus {
  detail: DatabaseReadinessDetail;
  latencyMs?: number;
}

export interface DatabaseConnectionOptions {
  uri?: string;
  databaseName?: string;
  serverSelectionTimeoutMS?: number;
}

export class DatabaseConnectionError extends Error {
  constructor(
    message: string,
    readonly code: 'DATABASE_NOT_CONFIGURED' | 'DATABASE_CONNECTION_FAILED',
  ) {
    super(message);
    this.name = 'DatabaseConnectionError';
  }
}

const STATE_BY_READY_STATE: Record<number, DatabaseState> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
  99: 'uninitialized',
};

let configuredByCaller = false;
let pendingConnection: Promise<void> | null = null;
let lastConnectionError: string | null = null;

/**
 * Removes MongoDB URIs (and therefore credentials) from arbitrary error text.
 * The raw URI is reserved for the driver and is never logged.
 */
export function redactMongoConnectionDetails(value: string, uri?: string): string {
  let redacted = value;

  if (uri && uri.length > 0) {
    redacted = redacted.split(uri).join('[redacted MongoDB URI]');
  }

  redacted = redacted.replace(/(mongodb(?:\+srv)?:\/\/)[^@\s/]+@/gi, '$1***@');
  redacted = redacted.replace(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi, '[redacted MongoDB URI]');

  return redacted;
}

function getState(): DatabaseState {
  return STATE_BY_READY_STATE[mongoose.connection.readyState] ?? 'disconnected';
}

export function getDatabaseStatus(): DatabaseStatus {
  const state = getState();

  return {
    ready: state === 'connected',
    state,
    configured: configuredByCaller || env.MONGODB_URI.length > 0,
  };
}

async function performConnect(options: DatabaseConnectionOptions): Promise<void> {
  const uri = (options.uri ?? env.MONGODB_URI).trim();
  const databaseName = (options.databaseName ?? env.MONGODB_DB_NAME).trim();
  const serverSelectionTimeoutMS =
    options.serverSelectionTimeoutMS ?? env.MONGODB_SERVER_SELECTION_TIMEOUT_MS;

  if (uri.length === 0) {
    throw new DatabaseConnectionError(
      'MONGODB_URI is not configured. Set it in the server environment before starting the API.',
      'DATABASE_NOT_CONFIGURED',
    );
  }

  configuredByCaller = true;

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS,
      ...(databaseName.length > 0 ? { dbName: databaseName } : {}),
    });
    lastConnectionError = null;
  } catch (error) {
    const detail = redactMongoConnectionDetails(
      error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      uri,
    );
    lastConnectionError = detail;

    await mongoose.disconnect().catch(() => undefined);

    throw new DatabaseConnectionError(
      `Unable to connect to MongoDB (${detail}). Check that the database is running and MONGODB_URI is valid.`,
      'DATABASE_CONNECTION_FAILED',
    );
  }
}

/**
 * Connects to MongoDB. Calls made while a connection attempt is in flight share that attempt.
 * Connection failures are surfaced as DatabaseConnectionError with credentials redacted.
 */
export async function connectDatabase(options: DatabaseConnectionOptions = {}): Promise<void> {
  if (getState() === 'connected') {
    return;
  }

  if (pendingConnection) {
    return pendingConnection;
  }

  pendingConnection = performConnect(options);

  try {
    await pendingConnection;
  } finally {
    pendingConnection = null;
  }
}

/** Closes the Mongoose connection. Safe to call when no connection is open. */
export async function disconnectDatabase(): Promise<void> {
  if (getState() === 'disconnected') {
    lastConnectionError = null;
    return;
  }

  await mongoose.disconnect();
  lastConnectionError = null;
}

async function pingDatabase(timeoutMs: number): Promise<void> {
  const database = mongoose.connection.db;

  if (!database) {
    throw new Error('MongoDB connection has no active database handle');
  }

  let timer: NodeJS.Timeout | undefined;

  try {
    await Promise.race([
      database.admin().ping(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('MongoDB ping timed out')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Readiness is stricter than the Mongoose readyState alone: it performs a ping so a stale
 * connection is not reported as healthy. No URI or credential is included in the result.
 */
export async function getDatabaseReadiness(): Promise<DatabaseReadiness> {
  const status = getDatabaseStatus();

  if (!status.ready) {
    return {
      ...status,
      detail: status.configured ? 'not_connected' : 'not_configured',
    };
  }

  const startedAt = Date.now();

  try {
    await pingDatabase(Math.min(env.MONGODB_SERVER_SELECTION_TIMEOUT_MS, 2_000));
    return {
      ...status,
      detail: 'connected',
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    lastConnectionError = redactMongoConnectionDetails(
      error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    );

    return {
      ...status,
      ready: false,
      detail: 'ping_failed',
      latencyMs: Date.now() - startedAt,
    };
  }
}

/**
 * Sanitized connection error for startup logging. Never returns the URI.
 */
export function getLastConnectionError(): string | null {
  return lastConnectionError;
}
