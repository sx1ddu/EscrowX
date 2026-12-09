import PaymentEvent from '../models/paymentEvent.model.js';
import PaymentAttempt from '../models/paymentAttempt.model.js';
import * as razorpayGateway from './razorpayGateway.js';
import * as PaymentService from './payment.service.js';
import * as RefundService from './refund.service.js';
import { writeAudit } from './audit.service.js';
import { enqueueOutbox } from './outbox.service.js';
import { runInTransaction } from '../db/transaction.js';
import { enqueue } from '../jobs/queue.js';
import { AppError } from '../utils/errors.js';
import logger from '../utils/logger.js';

const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 60 * 60_000, 24 * 60 * 60_000];
const MAX_ATTEMPTS = 6;
const LOCK_DURATION_MS = 2 * 60_000;

function extractEntities(eventType, payload) {
  const payment = payload?.payload?.payment?.entity;
  const refund = payload?.payload?.refund?.entity;
  const order = payload?.payload?.order?.entity;
  return {
    payment,
    refund,
    razorpayPaymentId: payment?.id || refund?.payment_id,
    razorpayOrderId: payment?.order_id || order?.id,
    razorpayRefundId: refund?.id,
    entityId: payment?.id || refund?.id || order?.id || 'unknown',
    createdAt: payload?.created_at || 0,
    eventType,
  };
}

/**
 * Verifies raw Razorpay webhook HMAC, deduplicates by event ID, and persists before responding.
 */
export async function receiveWebhook({ rawBody, signature, eventIdHeader, now = new Date() }) {
  const sigValid = razorpayGateway.verifyWebhookSignature(rawBody, signature);
  if (!sigValid) {
    throw new AppError(400, 'INVALID_WEBHOOK_SIGNATURE', 'Invalid webhook signature.');
  }

  let parsed;
  try {
    const str = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
    parsed = JSON.parse(str);
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', 'Malformed webhook JSON payload.');
  }

  const eventType = String(parsed.event || 'unknown');
  const meta = extractEntities(eventType, parsed);
  const providerEventId = eventIdHeader
    ? String(eventIdHeader)
    : `${eventType}:${meta.entityId}:${meta.createdAt}`;

  let doc;
  try {
    doc = await PaymentEvent.create({
      provider: 'razorpay',
      providerEventId,
      eventType,
      razorpayPaymentId: meta.razorpayPaymentId,
      razorpayOrderId: meta.razorpayOrderId,
      razorpayRefundId: meta.razorpayRefundId,
      payload: parsed,
      status: 'received',
      nextAttemptAt: now,
    });
  } catch (err) {
    if (err?.code === 11000) {
      return { stored: false, duplicate: true };
    }
    throw err;
  }

  // The event is already durable in MongoDB. The queue only speeds processing up;
  // if Redis is down (or the add fails) the retryPaymentEvents sweeper picks the
  // event up, so the webhook is still acknowledged with 200.
  let queued = false;
  if (process.env.FINANCIAL_MAINTENANCE !== 'true') {
    try {
      await enqueue('payment-event', { eventId: String(doc._id) }, { jobId: `pe:${doc._id}` });
      queued = true;
    } catch (err) {
      logger.warn(`[Webhook] Event ${doc._id} stored; queue unavailable (${err.message}), processing in-process`);
    }
  }

  return { stored: true, duplicate: false, eventId: String(doc._id), queued };
}

/**
 * Claims and processes a persisted webhook event idempotently, marking processed only after commit.
 */
export async function processEvent(eventId, { now = new Date() } = {}) {
  if (process.env.FINANCIAL_MAINTENANCE === 'true') {
    return { skipped: true, reason: 'maintenance' };
  }

  const claimed = await PaymentEvent.findOneAndUpdate(
    {
      _id: eventId,
      status: { $in: ['received', 'retry_pending'] },
      nextAttemptAt: { $lte: now },
    },
    {
      $set: {
        status: 'processing',
        lockedUntil: new Date(now.getTime() + LOCK_DURATION_MS),
      },
      $inc: { attempts: 1 },
    },
    { returnDocument: 'after' }
  );

  if (!claimed) {
    return { skipped: true };
  }

  try {
    const { payment, refund, eventType } = extractEntities(claimed.eventType, claimed.payload);
    const outcome = { status: 'processed' };

    if (eventType === 'payment.captured' && payment) {
      await PaymentService.recordCapture({
        source: 'webhook',
        razorpayOrderId: payment.order_id,
        razorpayPaymentId: payment.id,
        amountInPaise: payment.amount,
        currency: payment.currency || 'INR',
        now,
      });
    } else if (eventType === 'payment.authorized' && payment) {
      const updated = await PaymentAttempt.findOneAndUpdate(
        { razorpayOrderId: payment.order_id, status: { $in: ['created', 'cancelled'] } },
        { $set: { status: 'authorized', razorpayPaymentId: payment.id } },
        { returnDocument: 'after' }
      );
      if (updated && process.env.RAZORPAY_AUTO_CAPTURE === 'false') {
        await runInTransaction((session) =>
          enqueueOutbox(
            [
              {
                type: 'CAPTURE_PAYMENT',
                payload: { attemptId: String(updated._id) },
                dedupeKey: `capture:${updated._id}:${payment.id}`,
              },
            ],
            session
          )
        );
      }
    } else if (eventType === 'payment.failed' && payment) {
      await PaymentService.recordFailure({
        razorpayOrderId: payment.order_id,
        razorpayPaymentId: payment.id,
        errorCode: payment.error_code,
        errorDescription: payment.error_description,
        now,
      });
    } else if (eventType === 'refund.processed' && refund) {
      await RefundService.markProcessed({ razorpayRefundId: refund.id, now });
    } else if (eventType === 'refund.failed' && refund) {
      await RefundService.markFailed({
        razorpayRefundId: refund.id,
        reason: refund.error_reason || 'Gateway reported refund failure',
        now,
      });
    } else {
      await PaymentEvent.updateOne(
        { _id: claimed._id },
        { $set: { status: 'ignored', processedAt: now, lockedUntil: null, lastError: null } }
      );
      return { status: 'ignored' };
    }

    await PaymentEvent.updateOne(
      { _id: claimed._id },
      { $set: { status: 'processed', processedAt: now, lockedUntil: null, lastError: null } }
    );
    return outcome;
  } catch (err) {
    const msg = String(err?.message || err).slice(0, 500);
    if (claimed.attempts >= MAX_ATTEMPTS) {
      await PaymentEvent.updateOne(
        { _id: claimed._id },
        { $set: { status: 'failed', lockedUntil: null, lastError: msg } }
      );
      await runInTransaction(async (session) => {
        await writeAudit(
          {
            action: 'PAYMENT_EVENT_FAILED',
            actor: { kind: 'system', job: 'webhookProcess' },
            target: { type: 'payment', id: String(claimed._id) },
            after: { providerEventId: claimed.providerEventId, reason: msg },
          },
          session
        );
        await enqueueOutbox(
          [
            {
              type: 'ADMIN_ALERT',
              payload: {
                kind: 'PAYMENT_EVENT_FAILED',
                refs: { eventId: String(claimed._id), providerEventId: claimed.providerEventId },
                message: msg,
              },
              dedupeKey: `pe_fail:${claimed._id}`,
            },
          ],
          session
        );
      });
      logger.error(`[Webhook] Event ${claimed._id} permanently failed: ${msg}`);
      return { status: 'failed', lastError: msg };
    }

    const delayMs = BACKOFF_MS[Math.min(claimed.attempts - 1, BACKOFF_MS.length - 1)];
    await PaymentEvent.updateOne(
      { _id: claimed._id },
      {
        $set: {
          status: 'retry_pending',
          nextAttemptAt: new Date(now.getTime() + delayMs),
          lockedUntil: null,
          lastError: msg,
        },
      }
    );
    return { status: 'retry_pending', lastError: msg };
  }
}

/**
 * Sweeper: reclaims stuck processing events and processes due received/retry_pending events.
 */
export async function claimDueEvents({ now = new Date(), limit = 50 } = {}) {
  await PaymentEvent.updateMany(
    { status: 'processing', lockedUntil: { $lt: now } },
    { $set: { status: 'retry_pending', lockedUntil: null, nextAttemptAt: now } }
  );

  const due = await PaymentEvent.find({
    status: { $in: ['received', 'retry_pending'] },
    nextAttemptAt: { $lte: now },
  })
    .select('_id')
    .limit(limit)
    .lean();

  let processed = 0;
  for (const ev of due) {
    const res = await processEvent(ev._id, { now });
    if (res?.status === 'processed' || res?.status === 'ignored') {
      processed += 1;
    }
  }
  return { checked: due.length, processed };
}

export default {
  receiveWebhook,
  processEvent,
  claimDueEvents,
};
