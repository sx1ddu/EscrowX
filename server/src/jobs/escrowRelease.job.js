import logger from '../utils/logger.js';
import EscrowService from '../services/escrow.service.js';
import { getQueue, enqueue, canEnqueue } from './queue.js';

export const ESCROW_RELEASE_QUEUE = 'escrow-release';
let registered = false;

export function registerEscrowReleaseConsumer() {
  if (registered) return getQueue(ESCROW_RELEASE_QUEUE);
  const q = getQueue(ESCROW_RELEASE_QUEUE);
  q.process(async (job) => {
    const { orderId } = job.data;
    logger.info(`[Bull Worker] Processing auto-release job for Order #${orderId}`);
    return EscrowService.releaseDueOrder({ orderId });
  });
  q.on('failed', (job, err) => {
    logger.error(`Escrow release job failed [${job?.id}]: ${err.message}`);
  });
  registered = true;
  return q;
}

/**
 * Schedules a delayed Bull job for an order's auto-release. The persisted
 * Order.autoReleaseAt deadline is the source of truth: the releaseDue sweeper
 * releases due orders even if this job never runs. So when Redis is down we
 * report "not scheduled" instead of failing the outbox event; any other
 * enqueue error is thrown so the outbox retries it.
 */
export async function scheduleAutoRelease(orderId, autoReleaseAt, stateVersion = 0, now = new Date()) {
  const targetMs = new Date(autoReleaseAt).getTime();
  const delay = Math.max(0, targetMs - new Date(now).getTime());
  const jobId = `release:${orderId}:${stateVersion}`;
  if (!canEnqueue()) {
    logger.info(`Auto-release ${jobId} left to the releaseDue sweeper (Redis unavailable)`);
    return { scheduled: false, reason: 'queue_unavailable' };
  }
  await enqueue(
    ESCROW_RELEASE_QUEUE,
    { orderId: String(orderId) },
    {
      jobId,
      delay,
      attempts: 5,
      backoff: { type: 'exponential', delay: 60_000 },
    }
  );
  logger.info(`Scheduled auto-release ${jobId} in ${Math.round(delay / 3600000)}h`);
  return { scheduled: true, jobId };
}
