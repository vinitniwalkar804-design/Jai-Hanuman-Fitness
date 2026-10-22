import { createServer } from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';

const server = createServer(createApp());

server.listen(env.PORT, () => {
  console.log(`[${env.APP_NAME}] listening on http://localhost:${env.PORT}`);
  console.log(`[${env.APP_NAME}] health check: http://localhost:${env.PORT}/api/v1/health`);
});

function shutdown(signal: NodeJS.Signals): void {
  console.log(`[${env.APP_NAME}] received ${signal}, shutting down`);

  server.close((error) => {
    if (error) {
      console.error('[shutdown] failed to close HTTP server', error);
      process.exitCode = 1;
      return;
    }
    process.exitCode = 0;
  });

  setTimeout(() => {
    console.error('[shutdown] forced exit after timeout');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
