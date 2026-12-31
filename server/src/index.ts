import { createServer } from 'node:http';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { env } from './config/env.js';
import { createRealtimeServer } from './realtime/socket.js';

async function start(): Promise<void> {
  if (env.MONGODB_URI.length > 0) {
    try {
      await connectDatabase();
      console.log('[database] connected to MongoDB');
    } catch (error) {
      console.error(
        '[database] initial connection failed',
        error instanceof Error ? error.message : error,
      );
      process.exitCode = 1;
      return;
    }
  } else {
    console.warn(
      '[database] MONGODB_URI is not configured; starting without a database. Readiness will report not_configured.',
    );
  }

  const server = createServer(createApp());
  const realtime = createRealtimeServer(server);
  let shuttingDown = false;

  server.listen(env.PORT, '0.0.0.0', () => {
    console.log(`[${env.APP_NAME}] listening on http://localhost:${env.PORT}`);
    console.log(`[${env.APP_NAME}] liveness check: http://localhost:${env.PORT}/api/v1/health`);
    console.log(
      `[${env.APP_NAME}] readiness check: http://localhost:${env.PORT}/api/v1/health/ready`,
    );
  });

  async function shutdown(signal: NodeJS.Signals): Promise<void> {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[${env.APP_NAME}] received ${signal}, shutting down`);

    const forceExitTimer = setTimeout(() => {
      console.error('[shutdown] forced exit after timeout');
      process.exit(1);
    }, 10_000);
    forceExitTimer.unref();

    await new Promise<void>((resolve) => {
      realtime.close((error) => {
        if (error) {
          console.error('[shutdown] failed to close realtime server', error);
          process.exitCode = 1;
        }
        resolve();
      });
    });

    try {
      await disconnectDatabase();
    } catch (error) {
      console.error(
        '[shutdown] failed to close MongoDB connection',
        error instanceof Error ? error.message : error,
      );
      process.exitCode = 1;
    }

    clearTimeout(forceExitTimer);
    process.exitCode ??= 0;
  }

  process.on('SIGTERM', (signal) => void shutdown(signal));
  process.on('SIGINT', (signal) => void shutdown(signal));
}

start().catch((error: unknown) => {
  console.error(
    '[startup] failed to start the API',
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});
