import Refund from '../models/refund.model.js';
import LedgerService from './ledger.service.js';
import * as razorpayGateway from './razorpayGateway.js';
import { enqueueOutbox } from './outbox.service.js';
import { writeAudit } from './audit.service.js';
import { runInTransaction } from '../db/transaction.js';
import { Errors } from '../utils/errors.js';
import { cursorQuery, toPage } from '../utils/pagination.js';
import { assertObjectId } from '../utils/ids.js';

const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 60 * 60_000, 24 * 60 * 60_000];
const MAX_ATTEMPTS = 6;
const LOCK_DURATION_MS = 2 * 60_000;

export async function createIntent(
  { orderId, paymentAttemptId, buyerId, razorpayPaymentId, amountInPaise, reason, idempotencyKey },
  session
) {
  if (!session) {
    throw new Error('RefundService.createIntent requires a MongoDB session');
  }

  const [refund] = await Refund.create(
    [
      {
        order: orderId || undefined,
        paymentAttempt: paymentAttemptId || undefined,
        buyer: buyerId,
        razorpayPaymentId,
        amountInPaise,
        reason,
        status: 'pending',
        idempotencyKey,
        nextAttemptAt: new Date(),
      },
    ],
    { session }
  );

  if (reason !== 'legacy_wallet_credit') {
    await enqueueOutbox(
      [
        {
          type: 'REFUND_REQUESTED',
          payload: { refundId: String(refund._id) },
          dedupeKey: `refund_req:${refund._id}`,
        },
      ],
      session
    );
  }

  return refund;
}

export async function submitRefund(refundId, { now = new Date() } = {}) {
  // No gateway calls while the ledger is frozen for migration/maintenance;
  // the pending refund stays pending and the sweeper submits it afterwards.
  if (process.env.FINANCIAL_MAINTENANCE === 'true') {
    return { skipped: true, reason: 'maintenance' };
  }
  const claimed = await Refund.findOneAndUpdate(
    {
      _id: refundId,
      status: 'pending',
      reason: { $ne: 'legacy_wallet_credit' },
      $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }],
    },
    {
      $set: { lockedUntil: new Date(now.getTime() + LOCK_DURATION_MS) },
      $inc: { attempts: 1 },
    },
    { returnDocument: 'after' }
  );

  if (!claimed) {
    return { skipped: true };
  }

  try {
    let providerRefund = null;

    // Lookup-before-create (08 §7.3, IA-04)
    // A provider refund that already *failed* must not be reused: after an admin
    // retry we need a fresh refund at the gateway, otherwise the retry can never
    // succeed. Pending/processed ones are reused so we never refund twice.
    const listed = await razorpayGateway.listRefunds(claimed.razorpayPaymentId);
    const items = listed?.items || [];
    providerRefund = items.find(
      (r) =>
        r?.notes?.refundKey &&
        r.notes.refundKey === claimed.idempotencyKey &&
        r.status !== 'failed'
    );

    if (!providerRefund) {
      providerRefund = await razorpayGateway.createRefund(claimed.razorpayPaymentId, {
        amount: claimed.amountInPaise,
        receipt: String(claimed._id),
        notes: {
          refundKey: claimed.idempotencyKey,
          ...(claimed.order ? { orderId: String(claimed.order) } : {}),
        },
      });
    }

    const updated = await Refund.findOneAndUpdate(
      { _id: claimed._id, status: 'pending' },
      {
        $set: {
          status: 'processing',
          razorpayRefundId: providerRefund.id,
          submittedAt: now,
          lockedUntil: null,
        },
      },
      { returnDocument: 'after' }
    );
    if (!updated) {
      // Should be impossible while we hold the lock (manual settlement refuses
      // locked refunds), but if it happens money may have moved twice: alert.
      await runInTransaction((session) =>
        enqueueOutbox(
          [
            {
              type: 'ADMIN_ALERT',
              payload: {
                kind: 'REFUND_STATE_CONFLICT',
                refs: { refundId: String(claimed._id), razorpayRefundId: providerRefund.id },
                message: 'Gateway refund created but refund record was no longer pending.',
              },
              dedupeKey: `refund_conflict:${claimed._id}:${providerRefund.id}`,
            },
          ],
          session
        )
      );
      return { status: 'conflict', razorpayRefundId: providerRefund.id };
    }

    if (providerRefund.status === 'processed') {
      return markProcessed({ razorpayRefundId: providerRefund.id, now });
    }

    return { status: updated?.status || 'processing', razorpayRefundId: providerRefund.id };
  } catch (err) {
    const isRetryable = Boolean(err?.retryable);
    const msg = String(err?.message || err).slice(0, 300);

    if (isRetryable && claimed.attempts < MAX_ATTEMPTS) {
      const delay = BACKOFF_MS[Math.min(claimed.attempts - 1, BACKOFF_MS.length - 1)];
      await Refund.updateOne(
        { _id: claimed._id, status: 'pending' },
        {
          $set: {
            lockedUntil: null,
            nextAttemptAt: new Date(now.getTime() + delay),
            failureReason: msg,
          },
        }
      );
      return { status: 'retry_scheduled', error: msg };
    }

    const failureReason =
      err?.providerCode === 'LIST_UNAVAILABLE'
        ? 'UNABLE_TO_CONFIRM_PROVIDER_STATE'
        : msg;

    await runInTransaction(async (session) => {
      await Refund.updateOne(
        { _id: claimed._id, status: 'pending' },
        {
          $set: {
            status: 'failed',
            lockedUntil: null,
            failureReason,
          },
        },
        { session }
      );
      await writeAudit(
        {
          action: 'REFUND_FAILED',
          actor: { kind: 'system', job: 'submitRefund' },
          target: { type: 'refund', id: String(claimed._id) },
          after: { status: 'failed', failureReason },
        },
        session
      );
      await enqueueOutbox(
        [
          {
            type: 'ADMIN_ALERT',
            payload: {
              kind: 'REFUND_FAILED',
              refs: { refundId: String(claimed._id), orderId: claimed.order ? String(claimed.order) : undefined },
              message: failureReason,
            },
          },
          {
            type: 'NOTIFY',
            payload: {
              userIds: [String(claimed.buyer)],
              event: 'PAYMENT_REFUND_INITIATED',
              data: {
                refundId: String(claimed._id),
                orderId: claimed.order ? String(claimed.order) : undefined,
                message: 'We are processing your refund manually.',
              },
            },
          },
        ],
        session
      );
    });

    return { status: 'failed', failureReason };
  }
}

export async function markProcessed({ razorpayRefundId, now = new Date() }) {
  return runInTransaction(async (session) => {
    const updated = await Refund.findOneAndUpdate(
      { razorpayRefundId, status: { $in: ['processing', 'pending', 'failed'] } },
      { $set: { status: 'processed', processedAt: now, lockedUntil: null } },
      { returnDocument: 'after', session }
    );

    if (!updated) {
      const existing = await Refund.findOne({ razorpayRefundId }).session(session).lean();
      if (!existing) throw Errors.notFound('Refund');
      return { refund: existing, idempotentReplay: true };
    }

    try {
      await LedgerService.postJournalEntry(
        LedgerService.entries.refundSettled({ refund: updated }),
        session
      );
    } catch (err) {
      if (err?.code !== 'DUPLICATE_REQUEST') throw err;
    }

    await writeAudit(
      {
        action: 'REFUND_PROCESSED',
        actor: { kind: 'system', job: 'markProcessed' },
        target: { type: 'refund', id: String(updated._id) },
        after: { status: 'processed', razorpayRefundId },
      },
      session
    );

    await enqueueOutbox(
      [
        {
          type: 'NOTIFY',
          payload: {
            userIds: [String(updated.buyer)],
            event: 'REFUND_PROCESSED',
            data: {
              refundId: String(updated._id),
              orderId: updated.order ? String(updated.order) : undefined,
              amountInPaise: updated.amountInPaise,
            },
          },
          dedupeKey: `notify:REFUND_PROCESSED:${updated._id}`,
        },
        {
          type: 'EMAIL',
          payload: {
            toUserId: String(updated.buyer),
            template: 'refundProcessed',
            data: {
              refundId: String(updated._id),
              amountInPaise: updated.amountInPaise,
            },
          },
          dedupeKey: `email:REFUND_PROCESSED:${updated._id}`,
        },
      ],
      session
    );

    return { refund: updated, idempotentReplay: false };
  });
}

export async function markFailed({ razorpayRefundId, reason, now: _now = new Date() }) {
  return runInTransaction(async (session) => {
    const updated = await Refund.findOneAndUpdate(
      { razorpayRefundId, status: 'processing' },
      { $set: { status: 'failed', failureReason: String(reason || 'Provider failed').slice(0, 300), lockedUntil: null } },
      { returnDocument: 'after', session }
    );

    if (!updated) return { skipped: true };

    await writeAudit(
      {
        action: 'REFUND_FAILED',
        actor: { kind: 'system', job: 'markFailed' },
        target: { type: 'refund', id: String(updated._id) },
        after: { status: 'failed', failureReason: updated.failureReason },
      },
      session
    );

    await enqueueOutbox(
      [
        {
          type: 'ADMIN_ALERT',
          payload: {
            kind: 'REFUND_FAILED',
            refs: { refundId: String(updated._id), razorpayRefundId },
            message: updated.failureReason,
          },
        },
      ],
      session
    );

    return { refund: updated };
  });
}

export async function retry({ refundId, adminId, now = new Date() }) {
  assertObjectId(refundId, 'refundId');
  assertObjectId(adminId, 'adminId');

  return runInTransaction(async (session) => {
    const updated = await Refund.findOneAndUpdate(
      { _id: refundId, status: 'failed' },
      { $set: { status: 'pending', nextAttemptAt: now, lockedUntil: null, failureReason: null } },
      { returnDocument: 'after', session }
    );
    if (!updated) {
      const exists = await Refund.findById(refundId).session(session).lean();
      if (!exists) throw Errors.notFound('Refund');
      throw Errors.invalidTransition(exists.status);
    }

    await writeAudit(
      {
        action: 'REFUND_RETRIED',
        actor: { kind: 'user', userId: String(adminId), role: 'admin' },
        target: { type: 'refund', id: String(updated._id) },
        after: { status: 'pending' },
      },
      session
    );

    await enqueueOutbox(
      [
        {
          type: 'REFUND_REQUESTED',
          payload: { refundId: String(updated._id) },
        },
      ],
      session
    );

    return updated;
  });
}

export async function markManualSettled({ refundId, adminId, reference, note, now = new Date() }) {
  assertObjectId(refundId, 'refundId');
  assertObjectId(adminId, 'adminId');
  if (!reference || String(reference).trim().length < 3) {
    throw Errors.validation({ fieldErrors: { reference: ['Manual settlement reference required'] } });
  }

  return runInTransaction(async (session) => {
    // A pending refund may be in the middle of a gateway call (lockedUntil in the
    // future). Settling it manually at the same time could refund the buyer twice,
    // so only unlocked refunds that were never sent to the gateway (no
    // razorpayRefundId) or that failed can be settled by hand.
    const updated = await Refund.findOneAndUpdate(
      {
        _id: refundId,
        $or: [
          { status: 'failed' },
          {
            status: 'pending',
            razorpayRefundId: { $exists: false },
            $and: [{ $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }] }],
          },
        ],
      },
      {
        $set: {
          status: 'manual_settled',
          manualReference: String(reference).trim(),
          settledBy: adminId,
          processedAt: now,
          lockedUntil: null,
        },
      },
      { returnDocument: 'after', session }
    );

    if (!updated) {
      const exists = await Refund.findById(refundId).session(session).lean();
      if (!exists) throw Errors.notFound('Refund');
      if (exists.status === 'pending') {
        throw Errors.conflict(
          'REFUND_IN_FLIGHT',
          'This refund is being submitted to the payment gateway. Wait for it to finish or fail.'
        );
      }
      throw Errors.invalidTransition(exists.status);
    }

    await LedgerService.postJournalEntry(
      LedgerService.entries.refundSettled({
        refund: updated,
        actor: { kind: 'user', userId: String(adminId) },
        memo: `manual:${String(reference).trim()}${note ? ` (${note})` : ''}`.slice(0, 200),
      }),
      session
    );

    await writeAudit(
      {
        action: 'REFUND_MANUAL_SETTLED',
        actor: { kind: 'user', userId: String(adminId), role: 'admin' },
        target: { type: 'refund', id: String(updated._id) },
        after: { status: 'manual_settled', manualReference: updated.manualReference },
      },
      session
    );

    await enqueueOutbox(
      [
        {
          type: 'NOTIFY',
          payload: {
            userIds: [String(updated.buyer)],
            event: 'REFUND_PROCESSED',
            data: { refundId: String(updated._id), amountInPaise: updated.amountInPaise },
          },
          dedupeKey: `notify:REFUND_MANUAL:${updated._id}`,
        },
      ],
      session
    );

    return updated;
  });
}

export async function reconcileProcessingRefunds({ now = new Date(), limit = 50 } = {}) {
  const cutoff = new Date(now.getTime() - 30 * 60_000);
  const stuck = await Refund.find({
    status: 'processing',
    submittedAt: { $lte: cutoff },
  })
    .limit(limit)
    .lean();

  let settled = 0;
  let failed = 0;
  for (const ref of stuck) {
    if (!ref.razorpayRefundId) continue;
    try {
      const provider = await razorpayGateway.fetchRefund(ref.razorpayRefundId);
      if (provider.status === 'processed') {
        await markProcessed({ razorpayRefundId: ref.razorpayRefundId, now });
        settled += 1;
      } else if (provider.status === 'failed') {
        await markFailed({ razorpayRefundId: ref.razorpayRefundId, reason: 'Provider reported failed', now });
        failed += 1;
      }
    } catch {
      // retry next poll
    }
  }
  return { checked: stuck.length, settled, failed };
}

export async function retryPendingRefunds({ now = new Date(), limit = 50 } = {}) {
  const due = await Refund.find({
    status: 'pending',
    reason: { $ne: 'legacy_wallet_credit' },
    $or: [{ nextAttemptAt: { $lte: now } }, { nextAttemptAt: null }],
  })
    .limit(limit)
    .lean();

  let submitted = 0;
  for (const r of due) {
    const res = await submitRefund(String(r._id), { now });
    if (!res.skipped) submitted += 1;
  }
  return { checked: due.length, submitted };
}

export async function listForBuyer({ buyerId, cursor, limit = 20 }) {
  assertObjectId(buyerId, 'buyerId');
  const rows = await Refund.find(cursorQuery({ buyer: buyerId }, cursor))
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();
  const { items, nextCursor } = toPage(rows, limit);
  return {
    items: items.map((r) => ({
      id: String(r._id),
      orderId: r.order ? String(r.order) : null,
      amountInPaise: r.amountInPaise,
      status: r.status,
      reason: r.reason,
      createdAt: r.createdAt,
      processedAt: r.processedAt || null,
    })),
    nextCursor,
  };
}

export async function listForAdmin({ status, cursor, limit = 20 }) {
  const base = {};
  if (status) base.status = status;
  const rows = await Refund.find(cursorQuery(base, cursor))
    .populate('buyer', 'name email')
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();
  return toPage(rows, limit);
}

export default {
  createIntent,
  submitRefund,
  markProcessed,
  markFailed,
  retry,
  markManualSettled,
  reconcileProcessingRefunds,
  retryPendingRefunds,
  listForBuyer,
  listForAdmin,
};
