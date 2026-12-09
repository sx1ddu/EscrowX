import Order from '../models/order.model.js';
import User from '../models/user.model.js';
import Dispute from '../models/dispute.model.js';
import PaymentAttempt from '../models/paymentAttempt.model.js';
import { getBusinessConfig } from '../config/business.js';
import { ESCROW_STATES } from './escrowStateMachine.js';
import { transitionOrder } from './escrowTransition.js';
import LedgerService from './ledger.service.js';
import * as RefundService from './refund.service.js';
import * as ProductService from './product.service.js';
import { writeAudit } from './audit.service.js';
import { enqueueOutbox } from './outbox.service.js';
import { runInTransaction } from '../db/transaction.js';
import { Errors } from '../utils/errors.js';
import { assertObjectId } from '../utils/ids.js';
import logger from '../utils/logger.js';
import { isFinancialMaintenance } from '../middlewares/maintenance.js';

export { ESCROW_STATES };

/**
 * Inside transaction: transitions pending -> funded (E-01) and posts FUND journal entry.
 * Returns null if order is not pending (caller routes late capture to orphan refund).
 */
export async function fundFromCapture({ orderId, attempt, now = new Date() }, session) {
  if (!session) {
    throw new Error('fundFromCapture requires a MongoDB session');
  }
  assertObjectId(orderId, 'orderId');
  const cfg = getBusinessConfig();
  const shipByAt = new Date(now.getTime() + cfg.shipByMs);

  const transitioned = await transitionOrder({
    orderId: String(orderId),
    transitionId: 'E-01',
    actor: { kind: 'system', job: 'recordCapture' },
    set: {
      fundedAt: now,
      shipByAt,
      fundedPaymentAttempt: attempt?._id,
      'payment.razorpayPaymentId': attempt?.razorpayPaymentId,
      'payment.status': 'paid',
    },
    message: 'Payment received and secured in EscrowX.',
    now,
    session,
    returnNullOnConflict: true,
  });

  if (!transitioned) {
    return null;
  }

  await LedgerService.postJournalEntry(
    LedgerService.entries.fund({ order: transitioned, attempt }),
    session
  );

  await writeAudit(
    {
      action: 'ESCROW_FUNDED',
      actor: { kind: 'system', job: 'recordCapture' },
      target: { type: 'order', id: String(transitioned._id) },
      before: { escrowStatus: ESCROW_STATES.PENDING },
      after: {
        escrowStatus: ESCROW_STATES.FUNDED,
        amountInPaise: transitioned.amountInPaise,
      },
    },
    session
  );

  await enqueueOutbox(
    [
      {
        type: 'NOTIFY',
        payload: {
          userIds: [String(transitioned.buyer), String(transitioned.seller)],
          event: 'ORDER_FUNDED',
          data: { orderId: String(transitioned._id), status: 'funded' },
        },
        dedupeKey: `notify:order_funded:${transitioned._id}`,
      },
      {
        type: 'EMAIL',
        payload: {
          toUserId: String(transitioned.buyer),
          template: 'orderPlaced',
          data: {
            _id: String(transitioned._id),
            amountInPaise: transitioned.amountInPaise,
          },
        },
        dedupeKey: `email:order_funded:${transitioned._id}`,
      },
    ],
    session
  );

  return transitioned;
}

/**
 * Inside transaction: posts RELEASE journal entry, increments buyer/seller counters,
 * writes audit log, and enqueues buyer/seller notifications and email.
 * Caller must have already transitioned the order to 'released'.
 */
export async function applyRelease(order, actor, session) {
  if (!session) {
    throw new Error('applyRelease requires a MongoDB session');
  }

  await LedgerService.postJournalEntry(
    LedgerService.entries.release({ order, actor }),
    session
  );

  await Promise.all([
    User.updateOne({ _id: order.seller }, { $inc: { totalSales: 1 } }, { session }),
    User.updateOne({ _id: order.buyer }, { $inc: { totalPurchases: 1 } }, { session }),
  ]);

  await writeAudit(
    {
      action: 'ESCROW_RELEASED',
      actor,
      target: { type: 'order', id: String(order._id) },
      after: {
        escrowStatus: ESCROW_STATES.RELEASED,
        amountInPaise: order.amountInPaise,
        feeInPaise: order.feeInPaise,
        sellerAmountInPaise: order.sellerAmountInPaise,
      },
    },
    session
  );

  await enqueueOutbox(
    [
      {
        type: 'NOTIFY',
        payload: {
          userIds: [String(order.buyer), String(order.seller)],
          event: 'ORDER_RELEASED',
          data: { orderId: String(order._id), status: 'released' },
        },
        dedupeKey: `notify:order_released:${order._id}`,
      },
      {
        type: 'NOTIFY',
        payload: {
          userIds: [String(order.seller)],
          event: 'FUNDS_RELEASED',
          data: {
            orderId: String(order._id),
            status: 'released',
            amountInPaise: order.sellerAmountInPaise,
          },
        },
        dedupeKey: `notify:funds_released:${order._id}`,
      },
      {
        type: 'EMAIL',
        payload: {
          toUserId: String(order.seller),
          template: 'fundsReleased',
          data: {
            orderId: String(order._id),
            amountInPaise: order.sellerAmountInPaise,
          },
        },
        dedupeKey: `email:funds_released:${order._id}`,
      },
    ],
    session
  );
}

/**
 * Inside transaction: creates Refund intent, posts REFUND_DECISION, updates product
 * availability to configured post-refund status (DEC-11), writes audit + outbox.
 * Caller must have already transitioned the order to 'refunded'.
 */
export async function applyRefundDecision(order, refundReason, actor, session) {
  if (!session) {
    throw new Error('applyRefundDecision requires a MongoDB session');
  }

  let attempt = null;
  if (order.fundedPaymentAttempt) {
    attempt = await PaymentAttempt.findById(order.fundedPaymentAttempt).session(session).lean();
  }
  if (!attempt) {
    attempt = await PaymentAttempt.findOne({
      order: order._id,
      status: 'captured',
    })
      .sort({ createdAt: -1 })
      .session(session)
      .lean();
  }

  // Migrated v1 orders may only carry the payment id on the order itself. If no
  // payment id exists at all the refund is still recorded (the liability is real)
  // but it cannot be sent to the gateway: submitRefund fails it for manual handling.
  const razorpayPaymentId =
    attempt?.razorpayPaymentId ||
    order.payment?.razorpayPaymentId ||
    `missing_payment_${order._id}`;
  const refund = await RefundService.createIntent(
    {
      orderId: order._id,
      paymentAttemptId: attempt?._id,
      buyerId: order.buyer,
      razorpayPaymentId,
      amountInPaise: order.amountInPaise,
      reason: refundReason,
      idempotencyKey: `refund:${order._id}`,
    },
    session
  );

  await LedgerService.postJournalEntry(
    LedgerService.entries.refundDecision({ order, refund, actor }),
    session
  );

  const cfg = getBusinessConfig();
  await ProductService.setAvailability(
    {
      productId: order.product,
      to: cfg.postRefundProductStatus,
      expectedFrom: ['sold'],
    },
    session
  );

  await writeAudit(
    {
      action: 'REFUND_DECIDED',
      actor,
      target: { type: 'order', id: String(order._id) },
      after: {
        escrowStatus: ESCROW_STATES.REFUNDED,
        amountInPaise: order.amountInPaise,
        reason: refundReason,
      },
    },
    session
  );

  await enqueueOutbox(
    [
      {
        type: 'NOTIFY',
        payload: {
          userIds: [String(order.buyer), String(order.seller)],
          event: 'ORDER_REFUNDED',
          data: {
            orderId: String(order._id),
            status: 'refunded',
            refundId: String(refund._id),
            amountInPaise: order.amountInPaise,
          },
        },
        dedupeKey: `notify:order_refunded:${order._id}`,
      },
      {
        type: 'EMAIL',
        payload: {
          toUserId: String(order.buyer),
          template: 'buyerRefunded',
          data: {
            orderId: String(order._id),
            amountInPaise: order.amountInPaise,
          },
        },
        dedupeKey: `email:buyer_refunded:${order._id}`,
      },
    ],
    session
  );

  return refund;
}

/**
 * Buyer confirms delivery (E-05 if funded, E-06 if delivered).
 * Releasing an already-released order by the same buyer returns idempotent replay.
 */
export async function confirmDelivery({ orderId, buyerId, now = new Date() }) {
  assertObjectId(orderId, 'orderId');
  assertObjectId(buyerId, 'buyerId');

  const result = await runInTransaction(async (session) => {
    const existing = await Order.findById(orderId).session(session);
    if (!existing) throw Errors.notFound('Order');

    if (existing.buyer.toString() !== String(buyerId)) {
      throw Errors.forbidden('Only the purchasing buyer can confirm delivery.');
    }

    if (existing.escrowStatus === ESCROW_STATES.RELEASED) {
      return { idempotentReplay: true, order: existing };
    }

    if (
      existing.escrowStatus !== ESCROW_STATES.FUNDED &&
      existing.escrowStatus !== ESCROW_STATES.DELIVERED
    ) {
      throw Errors.invalidTransition(existing.escrowStatus);
    }

    const transitionId =
      existing.escrowStatus === ESCROW_STATES.FUNDED ? 'E-05' : 'E-06';
    const releaseReason =
      existing.escrowStatus === ESCROW_STATES.FUNDED
        ? 'buyer_confirmed_early'
        : 'buyer_confirmed';
    const actor = { kind: 'user', userId: String(buyerId), role: 'buyer' };

    const transitioned = await transitionOrder({
      orderId: existing._id.toString(),
      transitionId,
      actor,
      set: {
        releasedAt: now,
        releaseReason,
      },
      message: 'Buyer confirmed delivery. Funds released to seller wallet.',
      now,
      session,
      returnNullOnConflict: true,
    });

    if (!transitioned) {
      const latest = await Order.findById(orderId).session(session);
      if (latest?.escrowStatus === ESCROW_STATES.RELEASED) {
        return { idempotentReplay: true, order: latest };
      }
      throw Errors.invalidTransition(latest?.escrowStatus || existing.escrowStatus);
    }

    await applyRelease(transitioned, actor, session);
    return { idempotentReplay: false, order: transitioned };
  });

  return result;
}

/**
 * Releases a delivered order whose review window has expired (E-07).
 * Never throws on conflict; returns { released: boolean }.
 */
export async function releaseDueOrder({ orderId, now = new Date() }) {
  assertObjectId(orderId, 'orderId');
  if (isFinancialMaintenance()) {
    // The persisted autoReleaseAt deadline is kept; the sweeper releases it later.
    return { released: false, skipped: true, reason: 'maintenance' };
  }

  const released = await runInTransaction(async (session) => {
    const openDispute = await Dispute.findOne({
      order: orderId,
      status: { $in: ['open', 'under_review'] },
    })
      .session(session)
      .lean();
    if (openDispute) return null;

    const actor = { kind: 'system', job: 'escrowRelease' };
    const updated = await transitionOrder({
      orderId: String(orderId),
      transitionId: 'E-07',
      actor,
      set: {
        releasedAt: now,
        releaseReason: 'auto_release',
      },
      message: 'Funds auto-released by EscrowX after inspection period.',
      now,
      session,
      returnNullOnConflict: true,
    });

    if (!updated) return null;
    await applyRelease(updated, actor, session);
    return updated;
  });

  if (!released) {
    return { released: false, skipped: true };
  }
  return { released: true, order: released };
}

/**
 * Sweeper: releases due delivered orders in bounded batches.
 */
export async function releaseDueOrders({ now = new Date(), limit = 100 } = {}) {
  const candidates = await Order.find({
    escrowStatus: ESCROW_STATES.DELIVERED,
    autoReleaseAt: { $lte: now },
  })
    .select('_id')
    .limit(limit)
    .lean();

  let released = 0;
  let failed = 0;
  for (const candidate of candidates) {
    // One bad order must not block the rest of the batch.
    try {
      const res = await releaseDueOrder({ orderId: String(candidate._id), now });
      if (res.released) released += 1;
    } catch (err) {
      failed += 1;
      logger.error(`[releaseDue] order ${candidate._id} failed: ${err.message}`);
    }
  }
  return { checked: candidates.length, released, failed };
}

/**
 * Buyer requests refund on funded order after shipByAt has elapsed (E-12).
 */
export async function refundUnshipped({ orderId, buyerId, now = new Date() }) {
  assertObjectId(orderId, 'orderId');
  assertObjectId(buyerId, 'buyerId');

  const result = await runInTransaction(async (session) => {
    const existing = await Order.findById(orderId).session(session);
    if (!existing) throw Errors.notFound('Order');

    if (existing.buyer.toString() !== String(buyerId)) {
      throw Errors.forbidden('Only the purchasing buyer can request an unshipped refund.');
    }

    if (existing.escrowStatus !== ESCROW_STATES.FUNDED) {
      throw Errors.invalidTransition(existing.escrowStatus);
    }

    if (!existing.shipByAt || existing.shipByAt > now) {
      throw Errors.conflict(
        'PRECONDITION_FAILED',
        'Seller shipping window has not elapsed yet.',
        { shipByAt: existing.shipByAt }
      );
    }

    const actor = { kind: 'user', userId: String(buyerId), role: 'buyer' };
    const updated = await transitionOrder({
      orderId: existing._id.toString(),
      transitionId: 'E-12',
      actor,
      set: {
        refundedAt: now,
        refundReason: 'seller_no_show_buyer_request',
      },
      message: 'Refunded to buyer after seller missed shipping deadline.',
      now,
      session,
    });

    const refund = await applyRefundDecision(updated, 'seller_no_show_buyer_request', actor, session);
    return { order: updated, refund };
  });

  return result;
}

/**
 * Sweeper: auto-refunds funded orders past shipByAt + noShowGraceMs (E-13).
 */
export async function refundNoShowOrders({ now = new Date(), limit = 100 } = {}) {
  const cfg = getBusinessConfig();
  const cutoff = new Date(now.getTime() - cfg.noShowGraceMs);

  const candidates = await Order.find({
    escrowStatus: ESCROW_STATES.FUNDED,
    shipByAt: { $lte: cutoff },
  })
    .select('_id')
    .limit(limit)
    .lean();

  let refunded = 0;
  let failed = 0;
  for (const candidate of candidates) {
    let didRefund = false;
    try {
      didRefund = await runInTransaction(async (session) => {
      const actor = { kind: 'system', job: 'refundNoShow' };
      const updated = await transitionOrder({
        orderId: String(candidate._id),
        transitionId: 'E-13',
        actor,
        set: {
          refundedAt: now,
          refundReason: 'seller_no_show_auto',
        },
        message: 'Auto-refunded after seller failed to ship within grace window.',
        now,
        session,
        returnNullOnConflict: true,
        config: cfg,
      });

      if (!updated) return false;
      await applyRefundDecision(updated, 'seller_no_show_auto', actor, session);
      return true;
      });
    } catch (err) {
      failed += 1;
      logger.error(`[refundNoShow] order ${candidate._id} failed: ${err.message}`);
    }

    if (didRefund) refunded += 1;
  }

  return { checked: candidates.length, refunded, failed };
}

/**
 * Seller cancels a funded order before shipping and triggers full refund to buyer (E-14).
 */
export async function sellerCancelFunded({ orderId, sellerId, reason, now = new Date() }) {
  assertObjectId(orderId, 'orderId');
  assertObjectId(sellerId, 'sellerId');

  const result = await runInTransaction(async (session) => {
    const existing = await Order.findById(orderId).session(session);
    if (!existing) throw Errors.notFound('Order');

    if (existing.seller.toString() !== String(sellerId)) {
      throw Errors.forbidden('Only the selling party can cancel this funded order.');
    }

    const actor = { kind: 'user', userId: String(sellerId), role: 'seller' };
    const updated = await transitionOrder({
      orderId: existing._id.toString(),
      transitionId: 'E-14',
      actor,
      set: {
        refundedAt: now,
        refundReason: 'seller_cancelled_after_payment',
      },
      message: reason
        ? `Seller cancelled funded order (${reason}). Full refund initiated.`
        : 'Seller cancelled funded order. Full refund initiated.',
      now,
      session,
    });

    const refund = await applyRefundDecision(
      updated,
      'seller_cancelled_after_payment',
      actor,
      session
    );
    return { order: updated, refund };
  });

  return result;
}

export default {
  ESCROW_STATES,
  fundFromCapture,
  applyRelease,
  applyRefundDecision,
  confirmDelivery,
  releaseDueOrder,
  releaseDueOrders,
  refundUnshipped,
  refundNoShowOrders,
  sellerCancelFunded,
};
