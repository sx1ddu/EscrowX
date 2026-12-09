import './config/loadEnv.js';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { connectRedis, disconnectRedis, waitForRedis } from './config/redis.js';
import { initSocket, getIO } from './sockets/index.js';
import { startWorkers, stopWorkers } from './worker.js';
import {
  startOutboxDispatcher,
  stopOutboxDispatcher,
  SOCKET_EVENT_TYPES,
} from './jobs/outboxDispatcher.js';
import logger from './utils/logger.js';

export async function bootstrap() {
  const cfg = loadConfig();
  await connectDB({ uri: cfg.mongoUri, dbName: cfg.dbName });

  connectRedis(cfg.redisUrl);
  const redisUp = await waitForRedis(3000);
  if (!redisUp) {
    logger.warn(
      `Redis not reachable at boot (${cfg.redisUrl}); continuing in degraded mode (no cache, inline jobs)`
    );
  }

  let shuttingDown = false;
  const app = createApp({ getShuttingDown: () => shuttingDown });
  const server = http.createServer(app);
  initSocket(server);

  if (cfg.flags.runWorkerInApi) {
    startWorkers({ runSweepers: cfg.flags.runSweepers, standalone: false });
  } else {
    // A standalone worker cannot reach this process's Socket.IO clients, so the
    // API dispatches socket-bound outbox events itself.
    startOutboxDispatcher({ intervalMs: 1000, batch: 50, types: SOCKET_EVENT_TYPES });
    logger.info('Background workers disabled in API (RUN_WORKER_IN_API=false); run `npm run worker`');
  }

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(cfg.port, () => {
      server.off('error', reject);
      logger.info(`Server running on port ${cfg.port} in ${cfg.nodeEnv} mode`);
      resolve();
    });
  });

  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`[Server] Received ${signal}, draining connections...`);

    const forceTimer = setTimeout(() => {
      logger.error('[Server] Forced exit after shutdown timeout');
      process.exit(1);
    }, 15_000);
    forceTimer.unref?.();

    await stopWorkers();
    stopOutboxDispatcher();
    // io.close() disconnects Socket.IO clients and closes the HTTP server.
    await new Promise((resolve) => {
      const io = getIO();
      if (io) io.close(() => resolve());
      else server.close(() => resolve());
    });
    await disconnectRedis();
    await disconnectDB();
    clearTimeout(forceTimer);
    logger.info('[Server] Shutdown complete');
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  return { app, server, shutdown };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  bootstrap().catch((err) => {
    logger.error(`Fatal boot error: ${err.stack || err.message}`);
    process.exit(1);
  });
}
