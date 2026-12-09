import Bull from 'bull';
import { getBullConnection, isRedisHealthy } from '../config/redis.js';
import logger from '../utils/logger.js';

const queues = new Map();
let customAdapter = null;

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

export async function enqueue(queueName, data, opts = {}) {
  if (customAdapter) {
    return customAdapter.enqueue(queueName, data, opts);
  }
  if (!isRedisHealthy()) {
    logger.warn(`[Queue:${queueName}] Redis unavailable — skipping immediate enqueue; sweeper/outbox will recover.`);
    return null;
  }
  const q = getQueue(queueName);
  return q.add(data, opts);
}

export async function closeQueues() {
  if (customAdapter && typeof customAdapter.closeAll === 'function') {
    await customAdapter.closeAll();
  }
  const entries = [...queues.values()];
  queues.clear();
  await Promise.allSettled(entries.map((q) => q.close()));
}
