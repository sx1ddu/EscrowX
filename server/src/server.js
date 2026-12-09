import 'dotenv/config';
import http from 'http';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { connectRedis, disconnectRedis } from './config/redis.js';
import { initSocket } from './sockets/index.js';
import { startWorkers, stopWorkers } from './worker.js';
import logger from './utils/logger.js';

export async function bootstrap() {
  const cfg = loadConfig();
  await connectDB({ uri: cfg.MONGO_URI, dbName: cfg.DB_NAME });

  try {
    connectRedis(cfg.REDIS_URL);
  } catch (err) {
    logger.warn(`Redis connection failed at boot (continuing degraded): ${err.message}`);
  }

  let shuttingDown = false;
  const app = createApp({ getShuttingDown: () => shuttingDown });
  const server = http.createServer(app);
  initSocket(server);

  if (cfg.RUN_WORKER_IN_API !== 'false') {
    startWorkers({ runSweepers: cfg.RUN_SWEEPERS !== 'false' });
  }

  const PORT = cfg.PORT || 5000;
  await new Promise((resolve) => {
    server.listen(PORT, () => {
      logger.info(`Server running on port ${PORT} in ${cfg.NODE_ENV} mode`);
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
    await new Promise((resolve) => server.close(() => resolve()));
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

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}`) {
  bootstrap().catch((err) => {
    logger.error(`Fatal boot error: ${err.stack || err.message}`);
    process.exit(1);
  });
}
