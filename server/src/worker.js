import './config/loadEnv.js';
import { pathToFileURL } from 'node:url';
import { connectDB, disconnectDB } from './config/db.js';
import { connectRedis, disconnectRedis, onRedisReady, waitForRedis } from './config/redis.js';
import { loadConfig } from './config/env.js';
import { registerEscrowReleaseConsumer } from './jobs/escrowRelease.job.js';
import { registerPaymentEventConsumer } from './jobs/paymentEvents.job.js';
import { registerPaymentCaptureConsumer } from './jobs/paymentCapture.job.js';
import { registerRefundConsumer } from './jobs/refunds.job.js';
import { registerAiConsumer } from './jobs/ai.job.js';
import {
  startOutboxDispatcher,
  stopOutboxDispatcher,
  SOCKET_EVENT_TYPES,
} from './jobs/outboxDispatcher.js';
import { startScheduler, stopScheduler } from './jobs/scheduler.js';
import { closeQueues } from './jobs/queue.js';
import logger from './utils/logger.js';

let started = false;
let consumersRegistered = false;
let unsubscribeRedis = null;

function registerConsumersOnce() {
  if (consumersRegistered) return;
  consumersRegistered = true;
  registerEscrowReleaseConsumer();
  registerPaymentEventConsumer();
  registerPaymentCaptureConsumer();
  registerRefundConsumer();
  registerAiConsumer();
  logger.info('[Worker] Bull consumers registered');
}

/**
 * Starts background processing in this process.
 *
 * - Bull consumers are registered as soon as Redis becomes ready (now or later),
 *   so a worker that boots while Redis is down starts consuming when it recovers.
 * - The MongoDB outbox dispatcher and the deadline sweepers always run; they are
 *   the durable path and keep the system correct without Redis.
 * - `standalone` means no Socket.IO server lives in this process, so socket-bound
 *   events (NOTIFY, ADMIN_ALERT) are left for the API process to dispatch.
 */
export function startWorkers({
  runSweepers = process.env.RUN_SWEEPERS !== 'false',
  standalone = false,
} = {}) {
  if (started) return;
  started = true;

  unsubscribeRedis = onRedisReady(registerConsumersOnce);

  startOutboxDispatcher({
    intervalMs: 1000,
    batch: 50,
    excludeTypes: standalone ? SOCKET_EVENT_TYPES : undefined,
  });
  if (runSweepers) {
    startScheduler();
  }
  logger.info(
    `[Worker] Background workers started (sweepers: ${runSweepers ? 'on' : 'off'}, mode: ${
      standalone ? 'standalone' : 'embedded'
    })`
  );
}

export async function stopWorkers() {
  if (!started) return;
  started = false;
  unsubscribeRedis?.();
  unsubscribeRedis = null;
  stopOutboxDispatcher();
  stopScheduler();
  await closeQueues();
  consumersRegistered = false;
  logger.info('[Worker] Background workers stopped');
}

async function runStandaloneWorker() {
  const cfg = loadConfig();
  await connectDB({ uri: cfg.mongoUri, dbName: cfg.dbName });
  connectRedis(cfg.redisUrl);
  const redisUp = await waitForRedis(3000);
  if (!redisUp) {
    logger.warn('[Worker] Redis not reachable yet; using MongoDB outbox + sweepers until it connects');
  }

  startWorkers({ runSweepers: cfg.flags.runSweepers, standalone: true });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`[Worker] Received ${signal}, shutting down cleanly...`);
    const forceTimer = setTimeout(() => process.exit(1), 15_000);
    forceTimer.unref?.();
    await stopWorkers();
    await disconnectRedis();
    await disconnectDB();
    clearTimeout(forceTimer);
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runStandaloneWorker().catch((err) => {
    logger.error(`[Worker] Fatal startup error: ${err.stack || err.message}`);
    process.exit(1);
  });
}
