import mongoose from 'mongoose';
import Order from '../models/order.model.js';
import PaymentAttempt from '../models/paymentAttempt.model.js';
import { getBusinessConfig } from '../config/business.js';
import * as razorpayGateway from './razorpayGateway.js';
import * as EscrowService from './escrow.service.js';
import { toOrderDto } from './orderDto.js';
import * as RefundService from './refund.service.js';
import LedgerService from './ledger.service.js';
import { writeAudit } from './audit.service.js';
import { enqueueOutbox } from './outbox.service.js';
import { runInTransaction } from '../db/transaction.js';
import { AppError, Errors, ProviderError } from '../utils/errors.js';
import { assertObjectId } from '../utils/ids.js';
import { isFinancialMaintenance } from '../middlewares/maintenance.js';
import logger from '../utils/logger.js';

/**
 * Cancels any open (created/authorized) payment attempts for an order inside a transaction.
 */
export async function cancelOpenAttempts(orderId, session) {
  if (!session) {
    throw new Error('cancelOpenAttempts requires a MongoDB session');
  }
  await PaymentAttempt.updateMany(
    { order: orderId, status: { $in: ['created', 'authorized'] } },
    { $set: { status: 'cancelled' } },
    { session }
  );
}

/**
 * Creates or reuses an open PaymentAttempt and Razorpay order (calls Razorpay outside any txn).
 */
export async function createPaymentAttempt({ orderId, buyerId, now = new Date() }) {
  assertObjectId(orderId, 'orderId');
  assertObjectId(buyerId, 'buyerId');

  const order = await Order.findById(orderId).lean();
  if (!order) throw Errors.notFound('Order');
  if (String(order.buyer) !== String(buyerId)) {
    throw Errors.forbidden('Not your order.');
  }
  if (order.escrowStatus !== 'pending') {
    throw Errors.invalidTransition(order.escrowStatus);
  }
  if (order.reservedUntil && new Date(order.reservedUntil) <= now) {
    throw Errors.conflict('RESERVATION_EXPIRED', 'Order reservation has expired.');
  }

  const cfg = getBusinessConfig();
  const existingOpen = await PaymentAttempt.findOne({ order: order._id, status: 'created' }).lean();
  if (existingOpen) {
    const ageMs = now.getTime() - new Date(existingOpen.createdAt).getTime();
    if (ageMs < cfg.reservationTtlMs) {
      return {
        attemptId: existingOpen._id,
        razorpayOrderId: existingOpen.razorpayOrderId,
        amountInPaise: existingOpen.amountInPaise,
        currency: existingOpen.currency,
        keyId: process.env.RAZORPAY_KEY_ID,
      };
    }
    await PaymentAttempt.updateOne(
      { _id: existingOpen._id, status: 'created' },
      { $set: { status: 'cancelled' } }
    );
  }

  const attemptId = new mongoose.Types.ObjectId();
  let rzpOrder;
  try {
    rzpOrder = await razorpayGateway.createOrder({
      amount: order.amountInPaise,
      currency: 'INR',
      receipt: `att_${attemptId}`,
      notes: { orderId: String(order._id), attemptId: String(attemptId) },
    });
  } catch (err) {
    throw Errors.provider(err.message || 'Failed to create Razorpay payment order.');
  }

  try {
    const attempt = await PaymentAttempt.create({
      _id: attemptId,
      order: order._id,
      buyer: buyerId,
      razorpayOrderId: rzpOrder.id,
      amountInPaise: order.amountInPaise,
      currency: 'INR',
      status: 'created',
      createdAt: now,
    });

    return {
      attemptId: attempt._id,
      razorpayOrderId: attempt.razorpayOrderId,
      amountInPaise: attempt.amountInPaise,
      currency: attempt.currency,
      keyId: process.env.RAZORPAY_KEY_ID,
    };
  } catch (err) {
    if (err?.code === 11000) {
      const winner = await PaymentAttempt.findOne({ order: order._id, status: 'created' }).lean();
      if (winner) {
        return {
          attemptId: winner._id,
          razorpayOrderId: winner.razorpayOrderId,
          amountInPaise: winner.amountInPaise,
          currency: winner.currency,
          keyId: process.env.RAZORPAY_KEY_ID,
        };
      }
    }
    throw err;
  }
}

/**
 * Verifies Razorpay checkout callback signature + live gateway status before funding.
 */
export async function verifyCheckoutPayment({
  razorpayOrderId,
  razorpayPaymentId,
  signature,
  buyerId,
  now = new Date(),
}) {
  assertObjectId(buyerId, 'buyerId');

  const attempt = await PaymentAttempt.findOne({ razorpayOrderId }).lean();
  if (!attempt) {
    throw Errors.notFound('PaymentAttempt');
  }
  if (String(attempt.buyer) !== String(buyerId)) {
    throw Errors.forbidden('Not your payment attempt.');
  }

  const order = await Order.findById(attempt.order).lean();
  if (!order) {
    throw Errors.notFound('Order');
  }

  if (
    attempt.status === 'captured' &&
    attempt.razorpayPaymentId === razorpayPaymentId &&
    order.escrowStatus === 'funded'
  ) {
    return {
      status: 'funded',
      order: toOrderDto(order),
      idempotentReplay: true,
    };
  }

  const sigValid = razorpayGateway.verifyCheckoutSignature({
    razorpay_order_id: razorpayOrderId,
    razorpay_payment_id: razorpayPaymentId,
    razorpay_signature: signature,
  });

  if (!sigValid) {
    await runInTransaction((session) =>
      writeAudit(
        {
          action: 'PAYMENT_SIGNATURE_INVALID',
          actor: { kind: 'user', userId: String(buyerId), role: 'buyer' },
          target: { type: 'payment', id: String(attempt._id) },
          after: { razorpayPaymentId, reason: 'Invalid checkout HMAC signature' },
        },
        session
      )
    );
    throw new AppError(400, 'PAYMENT_VERIFICATION_FAILED', 'Invalid payment signature.');
  }

  let payment;
  try {
    payment = await razorpayGateway.fetchPayment(razorpayPaymentId);
  } catch (err) {
    if (err instanceof ProviderError && err.retryable) {
      return { status: 'pending_confirmation' };
    }
    throw Errors.provider(err.message || 'Unable to verify payment with gateway.');
  }

  const orderMatches = !payment.order_id || payment.order_id === razorpayOrderId;
  const amountMatches = payment.amount === attempt.amountInPaise;
  const currencyMatches = payment.currency === 'INR';

  if (!orderMatches || !amountMatches || !currencyMatches) {
    await runInTransaction((session) =>
      writeAudit(
        {
          action: 'PAYMENT_VERIFICATION_MISMATCH',
          actor: { kind: 'user', userId: String(buyerId), role: 'buyer' },
          target: { type: 'payment', id: String(attempt._id) },
          after: {
            razorpayPaymentId,
            amountInPaise: payment.amount,
            reason: 'Gateway payment order/amount/currency mismatch',
          },
        },
        session
      )
    );
    throw new AppError(400, 'PAYMENT_VERIFICATION_FAILED', 'Payment verification details mismatch.');
  }

  if (payment.status === 'captured') {
    const captureRes = await recordCapture({
      source: 'verify',
      razorpayOrderId,
      razorpayPaymentId,
      amountInPaise: payment.amount,
      currency: payment.currency,
      now,
    });
    const refreshedOrder = await Order.findById(attempt.order).lean();
    return {
      status: captureRes.outcome === 'orphan_refund' ? 'refund_initiated' : 'funded',
      outcome: captureRes.outcome,
      order: toOrderDto(refreshedOrder),
    };
  }

  if (payment.status === 'authorized') {
    await runInTransaction(async (session) => {
      await PaymentAttempt.findOneAndUpdate(
        { _id: attempt._id, status: { $in: ['created', 'cancelled'] } },
        { $set: { status: 'authorized', razorpayPaymentId } },
        { session }
      );
      if (process.env.RAZORPAY_AUTO_CAPTURE === 'false') {
        await enqueueOutbox(
          [
            {
              type: 'CAPTURE_PAYMENT',
              payload: { attemptId: String(attempt._id) },
              dedupeKey: `capture:${attempt._id}:${razorpayPaymentId}`,
            },
          ],
          session
        );
      }
    });
    return { status: 'awaiting_capture' };
  }

  if (payment.status === 'failed') {
    await recordFailure({
      razorpayOrderId,
      razorpayPaymentId,
      errorCode: payment.error_code,
      errorDescription: payment.error_description,
      now,
    });
    throw new AppError(400, 'PAYMENT_FAILED', payment.error_description || 'Payment failed.');
  }

  return { status: 'pending_confirmation' };
}

/**
 * Records a captured payment atomically: funds pending order or books orphan refund (EX-006).
 */
export async function recordCapture({
  source,
  razorpayOrderId,
  razorpayPaymentId,
  amountInPaise,
  currency = 'INR',
  now = new Date(),
}) {
  try {
    return await runInTransaction(async (session) => {
      const attempt = await PaymentAttempt.findOne({ razorpayOrderId }).session(session);

      if (!attempt) {
        await writeAudit(
          {
            action: 'UNMATCHED_CAPTURE',
            actor: { kind: 'system', job: 'recordCapture' },
            target: { type: 'payment', id: String(razorpayPaymentId) },
            after: { razorpayPaymentId, amountInPaise },
          },
          session
        );
        await enqueueOutbox(
          [
            {
              type: 'ADMIN_ALERT',
              payload: {
                kind: 'UNMATCHED_CAPTURE',
                refs: { razorpayOrderId, razorpayPaymentId, amountInPaise },
                message: `Captured payment ${razorpayPaymentId} has no matching PaymentAttempt.`,
              },
              dedupeKey: `unmatched:${razorpayPaymentId}`,
            },
          ],
          session
        );
        return { outcome: 'unmatched' };
      }

      if (attempt.status === 'captured' && attempt.razorpayPaymentId === razorpayPaymentId) {
        return { outcome: 'already_recorded' };
      }

      const fundable =
        amountInPaise === attempt.amountInPaise &&
        currency === 'INR' &&
        attempt.status !== 'captured';

      let updatedAttempt = attempt;
      if (fundable) {
        const claimedAttempt = await PaymentAttempt.findOneAndUpdate(
          {
            _id: attempt._id,
            status: { $in: ['created', 'authorized', 'cancelled', 'failed'] },
          },
          {
            $set: {
              status: 'captured',
              razorpayPaymentId,
              capturedAt: now,
              captureSource: source,
            },
          },
          { returnDocument: 'after', session }
        );

        if (claimedAttempt) {
          updatedAttempt = claimedAttempt;
          const fundedOrder = await EscrowService.fundFromCapture(
            { orderId: attempt.order, attempt: updatedAttempt, now },
            session
          );
          if (fundedOrder) {
            return { outcome: 'funded', order: fundedOrder };
          }
        }
      }

      // Orphan path: mismatched amount/currency, second capture, or non-pending order
      const refund = await RefundService.createIntent(
        {
          orderId: attempt.order,
          paymentAttemptId: attempt._id,
          buyerId: attempt.buyer,
          razorpayPaymentId,
          amountInPaise,
          reason: 'orphan_capture',
          idempotencyKey: `orphan_refund:${razorpayPaymentId}`,
        },
        session
      );

      await LedgerService.postJournalEntry(
        LedgerService.entries.orphanCapture({ attempt, refund, amountInPaise }),
        session
      );

      await writeAudit(
        {
          action: 'ORPHAN_CAPTURE',
          actor: { kind: 'system', job: 'recordCapture' },
          target: { type: 'refund', id: String(refund._id) },
          after: {
            razorpayPaymentId,
            amountInPaise,
            orderId: String(attempt.order),
          },
        },
        session
      );

      await enqueueOutbox(
        [
          {
            type: 'NOTIFY',
            payload: {
              userIds: [String(attempt.buyer)],
              event: 'PAYMENT_REFUND_INITIATED',
              data: {
                orderId: String(attempt.order),
                refundId: String(refund._id),
                amountInPaise,
              },
            },
            dedupeKey: `notify:orphan:${razorpayPaymentId}`,
          },
          {
            type: 'EMAIL',
            payload: {
              toUserId: String(attempt.buyer),
              template: 'paymentRefundInitiated',
              data: { amountInPaise },
            },
            dedupeKey: `email:orphan:${razorpayPaymentId}`,
          },
        ],
        session
      );

      return { outcome: 'orphan_refund', refund };
    });
  } catch (err) {
    if (err?.code === 'DUPLICATE_REQUEST' || err?.code === 11000) {
      return { outcome: 'already_recorded' };
    }
    throw err;
  }
}

/**
 * Captures an authorized payment when RAZORPAY_AUTO_CAPTURE=false (manual capture mode).
 * Runs from the CAPTURE_PAYMENT outbox event / 'payment-capture' queue.
 *
 * The Razorpay capture call happens outside any MongoDB transaction; only after
 * the gateway confirms the capture do we record it with recordCapture(), which
 * funds the order (or books an orphan refund if the order closed meanwhile).
 * Retryable gateway errors are re-thrown so the outbox/queue retries with back-off.
 */
export async function captureAuthorizedAttempt({ attemptId, now = new Date() }) {
  assertObjectId(attemptId, 'attemptId');
  if (isFinancialMaintenance()) {
    // Left authorized; the captureAuthorized sweeper retries after maintenance.
    return { skipped: true, reason: 'maintenance' };
  }
  const attempt = await PaymentAttempt.findById(attemptId).lean();
  if (!attempt) return { skipped: true, reason: 'attempt_not_found' };
  if (attempt.status === 'captured') return { skipped: true, reason: 'already_captured' };
  if (attempt.status !== 'authorized' || !attempt.razorpayPaymentId) {
    return { skipped: true, reason: `attempt_${attempt.status}` };
  }

  const order = await Order.findById(attempt.order).select('escrowStatus').lean();
  if (!order || order.escrowStatus !== 'pending') {
    // Do not take money for an order that can no longer be funded. Razorpay
    // automatically voids authorizations that are never captured, so the
    // attempt is closed here and drops out of the capture sweeper.
    await PaymentAttempt.updateOne(
      { _id: attempt._id, status: 'authorized' },
      { $set: { status: 'cancelled' } }
    );
    return { skipped: true, reason: 'order_not_pending' };
  }

  const captured = await razorpayGateway.capturePayment(
    attempt.razorpayPaymentId,
    attempt.amountInPaise,
    attempt.currency || 'INR'
  );
  if (captured?.status !== 'captured') {
    throw new ProviderError(`Capture not confirmed (status: ${captured?.status || 'unknown'})`, {
      retryable: true,
    });
  }

  const result = await recordCapture({
    source: 'capture_job',
    razorpayOrderId: attempt.razorpayOrderId,
    razorpayPaymentId: attempt.razorpayPaymentId,
    amountInPaise: captured.amount ?? attempt.amountInPaise,
    currency: captured.currency || 'INR',
    now,
  });
  return { captured: true, outcome: result.outcome };
}

/**
 * Sweeper backstop for manual-capture mode: captures authorized attempts whose
 * order is still pending, in case the CAPTURE_PAYMENT job was delayed or lost.
 */
export async function captureAuthorizedAttempts({ now = new Date(), limit = 20 } = {}) {
  if (process.env.RAZORPAY_AUTO_CAPTURE !== 'false') return { checked: 0, captured: 0 };
  const candidates = await PaymentAttempt.find({ status: 'authorized' })
    .select('_id')
    .sort({ updatedAt: 1 })
    .limit(limit)
    .lean();
  let captured = 0;
  for (const c of candidates) {
    try {
      const res = await captureAuthorizedAttempt({ attemptId: String(c._id), now });
      if (res.captured) captured += 1;
    } catch (err) {
      logger.warn(`[captureAuthorized] attempt ${c._id} not captured yet: ${err.message}`);
    }
  }
  return { checked: candidates.length, captured };
}

/**
 * Records a failed gateway attempt without touching an already captured attempt or funded order.
 */
export async function recordFailure({
  razorpayOrderId,
  razorpayPaymentId,
  errorCode,
  errorDescription,
  now = new Date(),
}) {
  const updated = await PaymentAttempt.findOneAndUpdate(
    { razorpayOrderId, status: { $in: ['created', 'authorized'] } },
    {
      $set: {
        status: 'failed',
        ...(razorpayPaymentId ? { razorpayPaymentId } : {}),
        failureCode: String(errorCode || '').slice(0, 100),
        failureDescription: String(errorDescription || 'Payment failed').slice(0, 300),
      },
    },
    { returnDocument: 'after' }
  );

  if (updated) {
    await runInTransaction((session) =>
      enqueueOutbox(
        [
          {
            type: 'NOTIFY',
            payload: {
              userIds: [String(updated.buyer)],
              event: 'PAYMENT_FAILED',
              data: {
                orderId: String(updated.order),
                attemptId: String(updated._id),
                reason: updated.failureDescription,
              },
            },
            dedupeKey: `notify:payment_failed:${updated._id}:${now.getTime()}`,
          },
        ],
        session
      )
    );
  }

  return updated;
}

export default {
  cancelOpenAttempts,
  createPaymentAttempt,
  verifyCheckoutPayment,
  recordCapture,
  captureAuthorizedAttempt,
  captureAuthorizedAttempts,
  recordFailure,
};
