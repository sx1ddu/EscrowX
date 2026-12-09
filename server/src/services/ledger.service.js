import crypto from 'node:crypto';
import mongoose from 'mongoose';
import JournalEntry from '../models/journalEntry.model.js';
import LedgerAccount from '../models/ledgerAccount.model.js';
import Order from '../models/order.model.js';
import {
  ACCOUNTS,
  sellerAvailable,
  sellerReserved,
  isProjectedAccount,
  describeAccount,
} from './ledgerAccounts.js';
import { journalEntrySchema } from '../validators/ledger.schemas.js';
import { assertObjectId } from '../utils/ids.js';
import { Errors } from '../utils/errors.js';
import { runInTransaction } from '../db/transaction.js';
import { writeAudit } from './audit.service.js';

export const entries = {
  fund({ order, attempt, actor = { kind: 'system', job: 'recordCapture' } }) {
    const orderId = String(order._id);
    return {
      idempotencyKey: `fund:${orderId}`,
      eventType: 'FUND',
      currency: 'INR',
      postings: [
        {
          accountKey: ACCOUNTS.PLATFORM_CASH,
          side: 'debit',
          amountInPaise: order.amountInPaise,
          orderId,
        },
        {
          accountKey: ACCOUNTS.ESCROW,
          side: 'credit',
          amountInPaise: order.amountInPaise,
          orderId,
        },
      ],
      refs: {
        orderId,
        ...(attempt?._id ? { paymentAttemptId: String(attempt._id) } : {}),
      },
      actor,
      memo: `Escrow funded for order ${orderId}`,
    };
  },

  release({ order, actor = { kind: 'system', job: 'escrowRelease' }, memo }) {
    const orderId = String(order._id);
    const sellerId = String(order.seller?._id || order.seller);
    const postings = [
      {
        accountKey: ACCOUNTS.ESCROW,
        side: 'debit',
        amountInPaise: order.amountInPaise,
        orderId,
      },
      {
        accountKey: sellerAvailable(sellerId),
        side: 'credit',
        amountInPaise: order.sellerAmountInPaise,
        userId: sellerId,
        orderId,
      },
    ];
    if (order.feeInPaise > 0) {
      postings.push({
        accountKey: ACCOUNTS.PLATFORM_FEES,
        side: 'credit',
        amountInPaise: order.feeInPaise,
        orderId,
      });
    }
    return {
      idempotencyKey: `release:${orderId}`,
      eventType: 'RELEASE',
      currency: 'INR',
      postings,
      refs: { orderId },
      actor,
      memo: memo || `Escrow released for order ${orderId}`,
    };
  },

  refundDecision({ order, refund, actor = { kind: 'system', job: 'refundDecision' }, memo }) {
    const orderId = String(order._id);
    const refundId = String(refund._id);
    return {
      idempotencyKey: `refund_decision:${orderId}`,
      eventType: 'REFUND_DECISION',
      currency: 'INR',
      postings: [
        {
          accountKey: ACCOUNTS.ESCROW,
          side: 'debit',
          amountInPaise: order.amountInPaise,
          orderId,
        },
        {
          accountKey: ACCOUNTS.REFUND_PAYABLE,
          side: 'credit',
          amountInPaise: order.amountInPaise,
          orderId,
          refundId,
        },
      ],
      refs: { orderId, refundId },
      actor,
      memo: memo || `Refund decision for order ${orderId}`,
    };
  },

  orphanCapture({ attempt, refund, amountInPaise, actor = { kind: 'system', job: 'recordCapture' } }) {
    const refundId = String(refund._id);
    const orderId = attempt?.order ? String(attempt.order) : undefined;
    return {
      idempotencyKey: `orphan_capture:${refund.razorpayPaymentId}`,
      eventType: 'ORPHAN_CAPTURE',
      currency: 'INR',
      postings: [
        {
          accountKey: ACCOUNTS.PLATFORM_CASH,
          side: 'debit',
          amountInPaise,
          ...(orderId ? { orderId } : {}),
        },
        {
          accountKey: ACCOUNTS.REFUND_PAYABLE,
          side: 'credit',
          amountInPaise,
          refundId,
          ...(orderId ? { orderId } : {}),
        },
      ],
      refs: {
        refundId,
        ...(orderId ? { orderId } : {}),
        ...(attempt?._id ? { paymentAttemptId: String(attempt._id) } : {}),
      },
      actor,
      memo: `Orphan capture refund ${refund.razorpayPaymentId}`,
    };
  },

  refundSettled({ refund, actor = { kind: 'system', job: 'refundSettled' }, memo }) {
    const refundId = String(refund._id);
    const orderId = refund.order ? String(refund.order) : undefined;
    return {
      idempotencyKey: `refund_settled:${refundId}`,
      eventType: 'REFUND_SETTLED',
      currency: 'INR',
      postings: [
        {
          accountKey: ACCOUNTS.REFUND_PAYABLE,
          side: 'debit',
          amountInPaise: refund.amountInPaise,
          refundId,
          ...(orderId ? { orderId } : {}),
        },
        {
          accountKey: ACCOUNTS.PLATFORM_CASH,
          side: 'credit',
          amountInPaise: refund.amountInPaise,
          refundId,
        },
      ],
      refs: { refundId, ...(orderId ? { orderId } : {}) },
      actor,
      memo: memo || `Refund settled ${refundId}`,
    };
  },

  payoutRequested({ payout, actor }) {
    const payoutId = String(payout._id);
    const sellerId = String(payout.seller);
    return {
      idempotencyKey: `payout_request:${payoutId}`,
      eventType: 'PAYOUT_REQUESTED',
      currency: 'INR',
      postings: [
        {
          accountKey: sellerAvailable(sellerId),
          side: 'debit',
          amountInPaise: payout.amountInPaise,
          userId: sellerId,
          payoutId,
        },
        {
          accountKey: sellerReserved(sellerId),
          side: 'credit',
          amountInPaise: payout.amountInPaise,
          userId: sellerId,
          payoutId,
        },
      ],
      refs: { payoutId },
      actor: actor || { kind: 'user', userId: sellerId },
      memo: `Payout requested ${payout.payoutId}`,
    };
  },

  payoutCompleted({ payout, actor }) {
    const payoutId = String(payout._id);
    const sellerId = String(payout.seller);
    return {
      idempotencyKey: `payout_complete:${payoutId}`,
      eventType: 'PAYOUT_COMPLETED',
      currency: 'INR',
      postings: [
        {
          accountKey: sellerReserved(sellerId),
          side: 'debit',
          amountInPaise: payout.amountInPaise,
          userId: sellerId,
          payoutId,
        },
        {
          accountKey: ACCOUNTS.PLATFORM_CASH,
          side: 'credit',
          amountInPaise: payout.amountInPaise,
          payoutId,
        },
      ],
      refs: { payoutId },
      actor,
      memo: `Payout completed ${payout.payoutId} UTR:${payout.bankReference}`,
    };
  },

  payoutReversed({ payout, actor, memo }) {
    const payoutId = String(payout._id);
    const sellerId = String(payout.seller);
    return {
      idempotencyKey: `payout_reversal:${payoutId}`,
      eventType: 'PAYOUT_REVERSED',
      currency: 'INR',
      postings: [
        {
          accountKey: sellerReserved(sellerId),
          side: 'debit',
          amountInPaise: payout.amountInPaise,
          userId: sellerId,
          payoutId,
        },
        {
          accountKey: sellerAvailable(sellerId),
          side: 'credit',
          amountInPaise: payout.amountInPaise,
          userId: sellerId,
          payoutId,
        },
      ],
      refs: { payoutId },
      actor,
      memo: memo || `Payout reversed ${payout.payoutId}`,
    };
  },
};

export async function postJournalEntry(rawEntry, session) {
  if (!session) {
    throw new Error('postJournalEntry requires a MongoDB session');
  }

  const parsed = journalEntrySchema.safeParse(rawEntry);
  if (!parsed.success) {
    throw new TypeError(`Invalid journal entry: ${parsed.error.message}`);
  }
  const entry = parsed.data;

  const totalInPaise = entry.postings
    .filter((p) => p.side === 'debit')
    .reduce((sum, p) => sum + p.amountInPaise, 0);

  // Check the idempotency key *before* writing. A duplicate-key error inside a
  // transaction aborts it server-side, so callers that want to treat
  // DUPLICATE_REQUEST as "already posted" can only do so if no write failed.
  const already = await JournalEntry.findOne({ idempotencyKey: entry.idempotencyKey })
    .select('_id')
    .session(session)
    .lean();
  if (already) {
    throw Errors.conflict('DUPLICATE_REQUEST', 'Duplicate financial journal entry', {
      existingEntryId: String(already._id),
    });
  }

  let created;
  try {
    [created] = await JournalEntry.create(
      [
        {
          idempotencyKey: entry.idempotencyKey,
          eventType: entry.eventType,
          postings: entry.postings,
          totalInPaise,
          currency: entry.currency,
          refs: entry.refs,
          actor: entry.actor,
          memo: entry.memo,
        },
      ],
      { session }
    );
  } catch (err) {
    if (err?.code === 11000) {
      const existing = await JournalEntry.findOne({ idempotencyKey: entry.idempotencyKey }).lean();
      throw Errors.conflict('DUPLICATE_REQUEST', 'Duplicate financial journal entry', {
        existingEntryId: existing?._id?.toString(),
      });
    }
    throw err;
  }

  for (const p of entry.postings) {
    if (!isProjectedAccount(p.accountKey)) continue;
    const desc = describeAccount(p.accountKey);
    if (p.side === 'credit') {
      await LedgerAccount.updateOne(
        { key: p.accountKey },
        {
          $inc: { balanceInPaise: p.amountInPaise, version: 1 },
          $setOnInsert: {
            key: p.accountKey,
            type: desc.type,
            normalSide: desc.normalSide,
            projected: true,
            ownerUser: desc.ownerUser,
          },
        },
        { upsert: true, session }
      );
    } else {
      const res = await LedgerAccount.updateOne(
        { key: p.accountKey, balanceInPaise: { $gte: p.amountInPaise } },
        { $inc: { balanceInPaise: -p.amountInPaise, version: 1 } },
        { session }
      );
      if (res.matchedCount === 0) {
        throw Errors.conflict(
          'INSUFFICIENT_BALANCE',
          'Insufficient balance in seller ledger account'
        );
      }
    }
  }

  return created;
}

export async function getWallet(userId) {
  const id = assertObjectId(userId, 'userId');
  const avKey = sellerAvailable(id);
  const resKey = sellerReserved(id);

  const [accounts, escrowAgg] = await Promise.all([
    LedgerAccount.find({ key: { $in: [avKey, resKey] } }).lean(),
    Order.aggregate([
      {
        $match: {
          seller: new mongoose.Types.ObjectId(id),
          escrowStatus: { $in: ['funded', 'delivered', 'disputed'] },
        },
      },
      { $group: { _id: null, total: { $sum: '$sellerAmountInPaise' } } },
    ]),
  ]);

  const byKey = new Map(accounts.map((a) => [a.key, a.balanceInPaise]));
  return {
    availableInPaise: byKey.get(avKey) || 0,
    reservedInPaise: byKey.get(resKey) || 0,
    inEscrowInPaise: escrowAgg[0]?.total || 0,
    currency: 'INR',
  };
}

export async function getStatement({ userId, cursor, limit = 20 }) {
  const id = assertObjectId(userId, 'userId');
  const avKey = sellerAvailable(id);
  const resKey = sellerReserved(id);
  const userKeys = new Set([avKey, resKey]);

  const filter = { 'postings.accountKey': { $in: [avKey, resKey] } };
  if (cursor) {
    assertObjectId(cursor, 'cursor');
    filter._id = { $lt: cursor };
  }

  const rows = await JournalEntry.find(filter)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? String(pageRows[pageRows.length - 1]._id) : null;

  const items = [];
  for (const entry of pageRows) {
    for (const p of entry.postings) {
      if (userKeys.has(p.accountKey)) {
        items.push({
          entryId: String(entry._id),
          eventType: entry.eventType,
          accountKey: p.accountKey,
          side: p.side,
          amountInPaise: p.amountInPaise,
          orderId: p.orderId ? String(p.orderId) : undefined,
          payoutId: p.payoutId ? String(p.payoutId) : undefined,
          createdAt: entry.createdAt,
          memo: entry.memo,
        });
      }
    }
  }

  return { items, nextCursor };
}

export async function getAccountBalance(accountKey) {
  const desc = describeAccount(accountKey);
  if (desc.projected) {
    const doc = await LedgerAccount.findOne({ key: accountKey }).lean();
    return doc?.balanceInPaise || 0;
  }

  // The first $match uses the multikey index on postings.accountKey, so only
  // entries that touch this account are unwound (not the whole journal).
  const agg = await JournalEntry.aggregate([
    { $match: { 'postings.accountKey': accountKey } },
    { $unwind: '$postings' },
    { $match: { 'postings.accountKey': accountKey } },
    {
      $group: {
        _id: '$postings.side',
        total: { $sum: '$postings.amountInPaise' },
      },
    },
  ]);

  let debits = 0;
  let credits = 0;
  for (const row of agg) {
    if (row._id === 'debit') debits = row.total;
    else if (row._id === 'credit') credits = row.total;
  }
  return desc.normalSide === 'debit' ? debits - credits : credits - debits;
}

export async function postCorrection({ originalEntryId, adjustment, adminId, reason }) {
  assertObjectId(originalEntryId, 'originalEntryId');
  assertObjectId(adminId, 'adminId');
  if (!reason || reason.trim().length < 20) {
    throw Errors.validation({
      fieldErrors: { reason: ['Correction reason must be at least 20 characters'] },
    });
  }

  return runInTransaction(async (session) => {
    const orig = await JournalEntry.findById(originalEntryId).session(session).lean();
    if (!orig) {
      throw Errors.notFound('JournalEntry');
    }

    const reversalPostings = orig.postings.map((p) => ({
      accountKey: p.accountKey,
      side: p.side === 'debit' ? 'credit' : 'debit',
      amountInPaise: p.amountInPaise,
      ...(p.userId ? { userId: String(p.userId) } : {}),
      ...(p.orderId ? { orderId: String(p.orderId) } : {}),
      ...(p.refundId ? { refundId: String(p.refundId) } : {}),
      ...(p.payoutId ? { payoutId: String(p.payoutId) } : {}),
    }));

    const reversalEntry = await postJournalEntry(
      {
        idempotencyKey: `reversal:${originalEntryId}`,
        eventType: 'REVERSAL',
        currency: 'INR',
        postings: reversalPostings,
        refs: { reversalOf: originalEntryId },
        actor: { kind: 'user', userId: String(adminId) },
        memo: `Reversal: ${reason.trim()}`.slice(0, 200),
      },
      session
    );

    let adjustmentEntry = null;
    if (adjustment && Array.isArray(adjustment.postings) && adjustment.postings.length >= 2) {
      adjustmentEntry = await postJournalEntry(
        {
          idempotencyKey: `adjustment:${crypto.randomUUID()}`,
          eventType: 'ADJUSTMENT',
          currency: 'INR',
          postings: adjustment.postings,
          refs: { reversalOf: originalEntryId },
          actor: { kind: 'user', userId: String(adminId) },
          memo: `Adjustment: ${reason.trim()}`.slice(0, 200),
        },
        session
      );
    }

    await writeAudit(
      {
        action: 'LEDGER_CORRECTION',
        actor: { kind: 'user', userId: String(adminId), role: 'admin' },
        target: { type: 'journal', id: String(originalEntryId) },
        after: { reason: reason.trim() },
      },
      session
    );

    return { reversalEntry, adjustmentEntry };
  });
}

export default {
  entries,
  postJournalEntry,
  getWallet,
  getStatement,
  getAccountBalance,
  postCorrection,
};
