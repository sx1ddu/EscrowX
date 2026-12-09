import OutboxEvent from '../models/outboxEvent.model.js';
import { scheduleAutoRelease } from './escrowRelease.job.js';
import { enqueue } from './queue.js';
import {
  handleNotify,
  handleEmail,
  handleAdminAlert,
} from '../services/notification.service.js';
import { bumpVersion } from '../services/productCache.js';
import logger from '../utils/logger.js';

const BACKOFF_MS = [10_000, 60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
const MAX_ATTEMPTS = 8;
const LOCK_DURATION_MS = 60_000;

export const HANDLERS = {
  NOTIFY: (payload) => handleNotify(payload),
  EMAIL: (payload) => handleEmail(payload),
  SCHEDULE_AUTO_RELEASE: ({ orderId, autoReleaseAt, stateVersion }) =>
    scheduleAutoRelease(orderId, autoReleaseAt, stateVersion),
  REFUND_REQUESTED: ({ refundId }) =>
    enqueue('refunds', { refundId }, { jobId: `refund:${refundId}` }),
  CAPTURE_PAYMENT: ({ attemptId }) =>
    enqueue('payment-capture', { attemptId }, { jobId: `capture:${attemptId}` }),
  AI_GENERATE_DESCRIPTION: ({ productId }) =>
    enqueue('ai-jobs', { kind: 'description', productId }, { jobId: `ai_desc:${productId}` }),
  AI_SCORE_DISPUTE: ({ disputeId }) =>
    enqueue('ai-jobs', { kind: 'dispute', disputeId }, { jobId: `ai_disp:${disputeId}` }),
  ADMIN_ALERT: (payload) => handleAdminAlert(payload),
  INVALIDATE_PRODUCT_CACHE: async () => {
    await bumpVersion();
  },
};

export async function dispatchBatch({ batch = 50, now = new Date(), handlers = HANDLERS } = {}) {
  let processed = 0;
  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < batch; i += 1) {
    const claimed = await OutboxEvent.findOneAndUpdate(
      { status: 'pending', availableAt: { $lte: now } },
      {
        $set: {
          status: 'processing',
          lockedUntil: new Date(now.getTime() + LOCK_DURATION_MS),
        },
        $inc: { attempts: 1 },
      },
      { sort: { availableAt: 1 }, new: true }
    );

    if (!claimed) break;
    processed += 1;

    const handler = handlers[claimed.type];
    if (!handler) {
      await OutboxEvent.updateOne(
        { _id: claimed._id },
        {
          $set: {
            status: 'failed',
            lockedUntil: null,
            lastError: `Unknown outbox type: ${claimed.type}`,
          },
        }
      );
      failed += 1;
      continue;
    }

    try {
      await handler(claimed.payload);
      await OutboxEvent.updateOne(
        { _id: claimed._id },
        {
          $set: {
            status: 'done',
            doneAt: new Date(),
            lockedUntil: null,
            lastError: null,
          },
        }
      );
      succeeded += 1;
    } catch (err) {
      const msg = String(err?.message || err).slice(0, 500);
      if (claimed.attempts >= MAX_ATTEMPTS) {
        await OutboxEvent.updateOne(
          { _id: claimed._id },
          {
            $set: {
              status: 'failed',
              lockedUntil: null,
              lastError: msg,
            },
          }
        );
        logger.error(`[Outbox] Event ${claimed._id} (${claimed.type}) permanently failed: ${msg}`);
        if (claimed.type !== 'ADMIN_ALERT') {
          await handleAdminAlert({
            kind: 'OUTBOX_FAILED',
            refs: { outboxEventId: claimed._id.toString(), type: claimed.type },
            message: msg,
          }).catch(() => {});
        }
      } else {
        const delayMs = BACKOFF_MS[Math.min(claimed.attempts - 1, BACKOFF_MS.length - 1)];
        await OutboxEvent.updateOne(
          { _id: claimed._id },
          {
            $set: {
              status: 'pending',
              availableAt: new Date(now.getTime() + delayMs),
              lockedUntil: null,
              lastError: msg,
            },
          }
        );
      }
      failed += 1;
    }
  }

  return { processed, succeeded, failed };
}

export async function reclaimStuckOutbox({ now = new Date(), limit = 100 } = {}) {
  const stuck = await OutboxEvent.find({
    status: 'processing',
    lockedUntil: { $lt: now },
  })
    .select('_id')
    .limit(limit)
    .lean();

  if (stuck.length === 0) return { reclaimed: 0 };

  const res = await OutboxEvent.updateMany(
    { _id: { $in: stuck.map((s) => s._id) }, status: 'processing', lockedUntil: { $lt: now } },
    { $set: { status: 'pending', lockedUntil: null, availableAt: now } }
  );
  return { reclaimed: res.modifiedCount || 0 };
}

let timer = null;
let inFlight = false;

export function startOutboxDispatcher({ intervalMs = 1000, batch = 50 } = {}) {
  if (timer) return;
  timer = setInterval(async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      await dispatchBatch({ batch });
    } catch (err) {
      logger.error(`[OutboxDispatcher] ${err.message}`);
    } finally {
      inFlight = false;
    }
  }, intervalMs);
  timer.unref?.();
}

export function stopOutboxDispatcher() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
