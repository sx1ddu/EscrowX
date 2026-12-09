import OutboxEvent from '../models/outboxEvent.model.js';
import { scheduleAutoRelease } from './escrowRelease.job.js';
import { enqueue, canEnqueue } from './queue.js';
import { handleAiJob } from './ai.job.js';
import {
  handleNotify,
  handleEmail,
  handleAdminAlert,
} from '../services/notification.service.js';
import * as RefundService from '../services/refund.service.js';
import * as PaymentService from '../services/payment.service.js';
import { bumpVersion } from '../services/productCache.js';
import logger from '../utils/logger.js';

const BACKOFF_MS = [10_000, 60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
const MAX_ATTEMPTS = 8;
const LOCK_DURATION_MS = 60_000;

/**
 * Event types that touch money or the payment gateway. They are paused while
 * FINANCIAL_MAINTENANCE=true so migrations see a frozen ledger.
 */
export const FINANCIAL_EVENT_TYPES = Object.freeze(['REFUND_REQUESTED', 'CAPTURE_PAYMENT']);

/**
 * Event types that must be delivered by the process that owns the Socket.IO server.
 * When the worker runs standalone, the API process dispatches only these.
 */
export const SOCKET_EVENT_TYPES = Object.freeze(['NOTIFY', 'ADMIN_ALERT']);

/**
 * Hands a job to Bull when Redis is available; otherwise runs it immediately in
 * this process. Either way the outbox event is only marked done after the work
 * was durably accepted (Redis acknowledged the job) or actually completed.
 * Errors propagate so the outbox retries with back-off.
 */
async function enqueueOrRun(queueName, data, opts, runInline) {
  if (canEnqueue()) {
    await enqueue(queueName, data, opts);
    return;
  }
  await runInline();
}

export const HANDLERS = {
  NOTIFY: (payload) => handleNotify(payload),
  EMAIL: (payload) => handleEmail(payload),
  SCHEDULE_AUTO_RELEASE: ({ orderId, autoReleaseAt, stateVersion }) =>
    scheduleAutoRelease(orderId, autoReleaseAt, stateVersion),
  REFUND_REQUESTED: ({ refundId }) =>
    enqueueOrRun('refunds', { refundId }, { jobId: `refund:${refundId}` }, () =>
      RefundService.submitRefund(refundId)
    ),
  CAPTURE_PAYMENT: ({ attemptId }) =>
    enqueueOrRun(
      'payment-capture',
      { attemptId },
      { jobId: `capture:${attemptId}`, attempts: 5, backoff: { type: 'exponential', delay: 30_000 } },
      () => PaymentService.captureAuthorizedAttempt({ attemptId })
    ),
  AI_GENERATE_DESCRIPTION: ({ productId }) =>
    enqueueOrRun(
      'ai-jobs',
      { kind: 'description', productId },
      { jobId: `ai_desc:${productId}` },
      () => handleAiJob({ kind: 'description', productId })
    ),
  AI_SCORE_DISPUTE: ({ disputeId }) =>
    enqueueOrRun(
      'ai-jobs',
      { kind: 'dispute', disputeId },
      { jobId: `ai_disp:${disputeId}` },
      () => handleAiJob({ kind: 'dispute', disputeId })
    ),
  ADMIN_ALERT: (payload) => handleAdminAlert(payload),
  INVALIDATE_PRODUCT_CACHE: async () => {
    await bumpVersion();
  },
};

function buildClaimFilter({ now, types, excludeTypes }) {
  const filter = { status: 'pending', availableAt: { $lte: now } };
  const exclude = new Set(excludeTypes || []);
  if (process.env.FINANCIAL_MAINTENANCE === 'true') {
    for (const t of FINANCIAL_EVENT_TYPES) exclude.add(t);
  }
  if (types && types.length > 0) {
    filter.type = { $in: types.filter((t) => !exclude.has(t)) };
  } else if (exclude.size > 0) {
    filter.type = { $nin: [...exclude] };
  }
  return filter;
}

/**
 * Claims and dispatches up to `batch` due outbox events, one at a time.
 * `types` limits which event types this process handles; `excludeTypes` skips some.
 */
export async function dispatchBatch({
  batch = 50,
  now = new Date(),
  handlers = HANDLERS,
  types,
  excludeTypes,
} = {}) {
  let processed = 0;
  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < batch; i += 1) {
    const claimed = await OutboxEvent.findOneAndUpdate(
      buildClaimFilter({ now, types, excludeTypes }),
      {
        $set: {
          status: 'processing',
          lockedUntil: new Date(now.getTime() + LOCK_DURATION_MS),
        },
        $inc: { attempts: 1 },
      },
      { sort: { availableAt: 1 }, returnDocument: 'after' }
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

export function startOutboxDispatcher({ intervalMs = 1000, batch = 50, types, excludeTypes } = {}) {
  if (timer) return;
  timer = setInterval(async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      await dispatchBatch({ batch, types, excludeTypes });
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
