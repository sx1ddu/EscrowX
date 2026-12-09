import 'dotenv/config';
import { connectDB, disconnectDB } from './config/db.js';
import { connectRedis, disconnectRedis, isRedisHealthy } from './config/redis.js';
import { loadConfig } from './config/env.js';
import { registerEscrowReleaseConsumer } from './jobs/escrowRelease.job.js';
import { registerPaymentEventConsumer } from './jobs/paymentEvents.job.js';
import { registerRefundConsumer } from './jobs/refunds.job.js';
import { registerAiConsumer } from './jobs/ai.job.js';
import { startOutboxDispatcher, stopOutboxDispatcher } from './jobs/outboxDispatcher.js';
import { startScheduler, stopScheduler } from './jobs/scheduler.js';
import { closeQueues } from './jobs/queue.js';
import logger from './utils/logger.js';

let started = false;

export function startWorkers({ runSweepers = process.env.RUN_SWEEPERS !== 'false' } = {}) {
  if (started) return;
  started = true;

  if (isRedisHealthy()) {
    registerEscrowReleaseConsumer();
    registerPaymentEventConsumer();
    registerRefundConsumer();
    registerAiConsumer();
  } else {
    logger.warn('[Worker] Redis unavailable; running DB-backed outbox dispatcher and sweepers only');
  }

  startOutboxDispatcher({ intervalMs: 1000, batch: 50 });
  if (runSweepers) {
    startScheduler();
  }
  logger.info('[Worker] Background workers started');
}

export async function stopWorkers() {
  if (!started) return;
  started = false;
  stopOutboxDispatcher();
  stopScheduler();
  await closeQueues();
  logger.info('[Worker] Background workers stopped');
}

async function runStandaloneWorker() {
  const cfg = loadConfig();
  await connectDB({ uri: cfg.MONGO_URI, dbName: cfg.DB_NAME });
  try {
    connectRedis(cfg.REDIS_URL);
  } catch (err) {
    logger.warn(`[Worker] Redis unavailable at boot: ${err.message}`);
  }

  startWorkers({ runSweepers: cfg.RUN_SWEEPERS !== 'false' });

  const shutdown = async (signal) => {
    logger.info(`[Worker] Received ${signal}, shutting down cleanly...`);
    await stopWorkers();
    await disconnectRedis();
    await disconnectDB();
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}`) {
  runStandaloneWorker().catch((err) => {
    logger.error(`[Worker] Fatal startup error: ${err.stack || err.message}`);
    process.exit(1);
  });
}
