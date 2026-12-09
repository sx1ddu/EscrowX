import Bull from 'bull';
import { getBullConnection, isRedisHealthy } from '../config/redis.js';
import logger from '../utils/logger.js';

const queues = new Map();
let customAdapter = null;

/**
 * Thrown when a job cannot be handed to Redis. Callers must treat this as
 * "not scheduled": the outbox keeps the event pending, or the caller runs the
 * work inline. It is never safe to treat a missing queue as success.
 */
export class QueueUnavailableError extends Error {
  constructor(queueName) {
    super(`Queue '${queueName}' is unavailable (Redis not connected)`);
    this.name = 'QueueUnavailableError';
    this.code = 'QUEUE_UNAVAILABLE';
    this.retryable = true;
  }
}

export function setQueueAdapter(adapter) {
  customAdapter = adapter;
}

export function getQueueAdapter() {
  return customAdapter;
}

export function getQueue(name) {
  if (customAdapter) {
    return customAdapter.getQueue(name);
  }
  if (!queues.has(name)) {
    const q = new Bull(name, getBullConnection(), {
      defaultJobOptions: {
        removeOnComplete: 100,
        removeOnFail: 500,
      },
    });
    q.on('error', (err) => {
      logger.warn(`[Bull:${name}] queue error (degraded): ${err.message}`);
    });
    queues.set(name, q);
  }
  return queues.get(name);
}

/** True when a job added now would be durably stored (Redis up or a test adapter). */
export function canEnqueue() {
  return Boolean(customAdapter) || isRedisHealthy();
}

/**
 * Adds a job to a Bull queue and resolves only after Redis acknowledged it.
 * Throws QueueUnavailableError when Redis is down, and propagates add() errors,
 * so callers never mistake a dropped job for a scheduled one.
 */
export async function enqueue(queueName, data, opts = {}) {
  if (customAdapter) {
    return customAdapter.enqueue(queueName, data, opts);
  }
  if (!isRedisHealthy()) {
    throw new QueueUnavailableError(queueName);
  }
  return getQueue(queueName).add(data, opts);
}

export async function closeQueues() {
  if (customAdapter && typeof customAdapter.closeAll === 'function') {
    await customAdapter.closeAll();
  }
  const entries = [...queues.values()];
  queues.clear();
  await Promise.allSettled(entries.map((q) => q.close()));
}
