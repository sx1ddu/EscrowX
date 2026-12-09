import JournalEntry from '../models/journalEntry.model.js';
import LedgerAccount from '../models/ledgerAccount.model.js';
import Order from '../models/order.model.js';
import Refund from '../models/refund.model.js';
import Payout from '../models/payout.model.js';
import PaymentAttempt from '../models/paymentAttempt.model.js';
import { ACCOUNTS, describeAccount, isProjectedAccount } from './ledgerAccounts.js';
import { runInTransaction } from '../db/transaction.js';
import { writeAudit } from './audit.service.js';
import { assertObjectId } from '../utils/ids.js';
import { Errors } from '../utils/errors.js';

export async function checkTrialBalance() {
  const agg = await JournalEntry.aggregate([
    { $unwind: '$postings' },
    { $group: { _id: '$postings.side', total: { $sum: '$postings.amountInPaise' } } },
  ]);
  let debits = 0;
  let credits = 0;
  for (const r of agg) {
    if (r._id === 'debit') debits = r.total;
    else credits = r.total;
  }
  const ok = debits === credits;
  return {
    id: 'R1',
    name: 'Trial balance',
    ok,
    mismatches: ok ? [] : [{ debits, credits, diff: debits - credits }],
  };
}

export async function checkEntriesBalanced() {
  const entries = await JournalEntry.find().select('postings totalInPaise idempotencyKey').lean();
  const mismatches = [];
  for (const e of entries) {
    let debits = 0;
    let credits = 0;
    for (const p of e.postings || []) {
      if (p.side === 'debit') debits += p.amountInPaise;
      else credits += p.amountInPaise;
    }
    if (debits !== credits || debits !== e.totalInPaise) {
      mismatches.push({ entryId: String(e._id), debits, credits, totalInPaise: e.totalInPaise });
      if (mismatches.length >= 50) break;
    }
  }
  return { id: 'R2', name: 'Entries balanced', ok: mismatches.length === 0, mismatches };
}

export async function checkProjections() {
  const projected = await LedgerAccount.find({ projected: true }).lean();
  const agg = await JournalEntry.aggregate([
    { $unwind: '$postings' },
    {
      $match: {
        'postings.accountKey': { $in: projected.map((a) => a.key) },
      },
    },
    {
      $group: {
        _id: { key: '$postings.accountKey', side: '$postings.side' },
        total: { $sum: '$postings.amountInPaise' },
      },
    },
  ]);

  const calc = new Map();
  for (const row of agg) {
    const k = row._id.key;
    const prev = calc.get(k) || 0;
    const delta = row._id.side === 'credit' ? row.total : -row.total;
    calc.set(k, prev + delta);
  }

  const mismatches = [];
  for (const acc of projected) {
    const expected = calc.get(acc.key) || 0;
    if (acc.balanceInPaise !== expected) {
      mismatches.push({
        accountKey: acc.key,
        projected: acc.balanceInPaise,
        computed: expected,
        diff: acc.balanceInPaise - expected,
      });
      if (mismatches.length >= 50) break;
    }
  }
  return { id: 'R3', name: 'Projections match journal', ok: mismatches.length === 0, mismatches };
}

export async function checkEscrowByOrder() {
  const agg = await JournalEntry.aggregate([
    { $unwind: '$postings' },
    { $match: { 'postings.accountKey': ACCOUNTS.ESCROW } },
    {
      $group: {
        _id: '$postings.orderId',
        credits: {
          $sum: { $cond: [{ $eq: ['$postings.side', 'credit'] }, '$postings.amountInPaise', 0] },
        },
        debits: {
          $sum: { $cond: [{ $eq: ['$postings.side', 'debit'] }, '$postings.amountInPaise', 0] },
        },
      },
    },
  ]);

  const orders = await Order.find({
    escrowStatus: { $in: ['funded', 'delivered', 'disputed'] },
  })
    .select('_id amountInPaise escrowStatus')
    .lean();

  const orderMap = new Map(orders.map((o) => [String(o._id), o]));
  const seenOrders = new Set();
  const mismatches = [];

  for (const row of agg) {
    const oid = row._id ? String(row._id) : 'unknown';
    seenOrders.add(oid);
    const net = row.credits - row.debits;
    const active = orderMap.get(oid);
    const expected = active ? active.amountInPaise : 0;
    if (net !== expected) {
      mismatches.push({ orderId: oid, escrowBalance: net, expected });
      if (mismatches.length >= 50) break;
    }
  }

  for (const o of orders) {
    const oid = String(o._id);
    if (!seenOrders.has(oid) && o.amountInPaise > 0) {
      mismatches.push({ orderId: oid, escrowBalance: 0, expected: o.amountInPaise });
      if (mismatches.length >= 50) break;
    }
  }

  return { id: 'R4', name: 'Escrow balance by order', ok: mismatches.length === 0, mismatches };
}

export async function checkRefundPayable() {
  const agg = await JournalEntry.aggregate([
    { $unwind: '$postings' },
    { $match: { 'postings.accountKey': ACCOUNTS.REFUND_PAYABLE } },
    {
      $group: {
        _id: '$postings.refundId',
        credits: {
          $sum: { $cond: [{ $eq: ['$postings.side', 'credit'] }, '$postings.amountInPaise', 0] },
        },
        debits: {
          $sum: { $cond: [{ $eq: ['$postings.side', 'debit'] }, '$postings.amountInPaise', 0] },
        },
      },
    },
  ]);

  const refunds = await Refund.find().select('_id status amountInPaise').lean();
  const refundMap = new Map(refunds.map((r) => [String(r._id), r]));
  const mismatches = [];

  for (const row of agg) {
    const rid = row._id ? String(row._id) : 'unknown';
    const net = row.credits - row.debits;
    const ref = refundMap.get(rid);
    const expected = !ref || ['processed', 'manual_settled'].includes(ref.status) ? 0 : ref.amountInPaise;
    if (net !== expected) {
      mismatches.push({ refundId: rid, payableBalance: net, expected });
      if (mismatches.length >= 50) break;
    }
  }

  return { id: 'R5', name: 'Refund payable by refund', ok: mismatches.length === 0, mismatches };
}

export async function checkAccountingEquation() {
  const agg = await JournalEntry.aggregate([
    { $unwind: '$postings' },
    {
      $group: {
        _id: { key: '$postings.accountKey', side: '$postings.side' },
        total: { $sum: '$postings.amountInPaise' },
      },
    },
  ]);

  const balances = new Map();
  for (const row of agg) {
    const k = row._id.key;
    const prev = balances.get(k) || 0;
    const desc = describeAccount(k);
    const delta =
      desc.normalSide === 'debit'
        ? row._id.side === 'debit'
          ? row.total
          : -row.total
        : row._id.side === 'credit'
          ? row.total
          : -row.total;
    balances.set(k, prev + delta);
  }

  const cash = balances.get(ACCOUNTS.PLATFORM_CASH) || 0;
  let liabilitiesAndEquity = 0;
  for (const [k, v] of balances.entries()) {
    if (k !== ACCOUNTS.PLATFORM_CASH) liabilitiesAndEquity += v;
  }

  const ok = cash === liabilitiesAndEquity;
  return {
    id: 'R6',
    name: 'Accounting equation',
    ok,
    mismatches: ok ? [] : [{ assetPlatformCash: cash, liabilitiesAndEquity, diff: cash - liabilitiesAndEquity }],
  };
}

export async function checkCapturesAccounted() {
  const captured = await PaymentAttempt.find({
    status: 'captured',
    captureSource: { $ne: 'migration' },
  })
    .select('_id razorpayPaymentId')
    .lean();
  const migratedAttempts = await PaymentAttempt.find({
    status: 'captured',
    captureSource: 'migration',
  })
    .select('_id order')
    .lean();

  if (migratedAttempts.length > 0) {
    const inflightOrders = new Set(
      (
        await Order.find({
          _id: { $in: migratedAttempts.map((a) => a.order) },
          escrowStatus: { $in: ['funded', 'delivered', 'disputed'] },
        })
          .select('_id')
          .lean()
      ).map((o) => String(o._id))
    );
    for (const ma of migratedAttempts) {
      if (inflightOrders.has(String(ma.order))) {
        captured.push(ma);
      }
    }
  }

  if (captured.length === 0) {
    return { id: 'R7', name: 'Captured payments accounted', ok: true, mismatches: [] };
  }

  const entries = await JournalEntry.find({
    eventType: { $in: ['FUND', 'ORPHAN_CAPTURE'] },
    'refs.paymentAttemptId': { $in: captured.map((c) => c._id) },
  })
    .select('refs.paymentAttemptId')
    .lean();

  const counts = new Map();
  for (const e of entries) {
    const id = String(e.refs.paymentAttemptId);
    counts.set(id, (counts.get(id) || 0) + 1);
  }

  const mismatches = [];
  for (const c of captured) {
    const count = counts.get(String(c._id)) || 0;
    if (count !== 1) {
      mismatches.push({ paymentAttemptId: String(c._id), entryCount: count });
      if (mismatches.length >= 50) break;
    }
  }

  return { id: 'R7', name: 'Captured payments accounted', ok: mismatches.length === 0, mismatches };
}

export async function checkPayoutReserves() {
  const openPayouts = await Payout.aggregate([
    { $match: { status: { $in: ['requested', 'processing'] } } },
    { $group: { _id: '$seller', total: { $sum: '$amountInPaise' } } },
  ]);
  const expectedBySeller = new Map(openPayouts.map((r) => [String(r._id), r.total]));

  const reservedAccounts = await LedgerAccount.find({
    key: { $regex: /^liability:seller_payout_reserved:/ },
  }).lean();

  const mismatches = [];
  const seen = new Set();
  for (const acc of reservedAccounts) {
    const sellerId = String(acc.ownerUser);
    seen.add(sellerId);
    const expected = expectedBySeller.get(sellerId) || 0;
    if (acc.balanceInPaise !== expected) {
      mismatches.push({ sellerId, reserved: acc.balanceInPaise, expected });
    }
  }
  for (const [sellerId, expected] of expectedBySeller.entries()) {
    if (!seen.has(sellerId) && expected > 0) {
      mismatches.push({ sellerId, reserved: 0, expected });
    }
  }

  return { id: 'R9', name: 'Payout reserves match open payouts', ok: mismatches.length === 0, mismatches };
}

const ALL_CHECKS = {
  R1: checkTrialBalance,
  R2: checkEntriesBalanced,
  R3: checkProjections,
  R4: checkEscrowByOrder,
  R5: checkRefundPayable,
  R6: checkAccountingEquation,
  R7: checkCapturesAccounted,
  R9: checkPayoutReserves,
};

export async function runReconciliation({ checks } = {}) {
  const keys = checks && checks.length > 0 ? checks : Object.keys(ALL_CHECKS);
  const results = [];
  for (const k of keys) {
    const fn = ALL_CHECKS[k];
    if (fn) results.push(await fn());
  }
  const ok = results.every((r) => r.ok);
  return { ok, checks: results, ranAt: new Date().toISOString() };
}

export async function rebuildProjection({ accountKey, adminId }) {
  assertObjectId(adminId, 'adminId');
  if (!isProjectedAccount(accountKey)) {
    throw Errors.validation({
      fieldErrors: { accountKey: ['Only projected user ledger accounts can be rebuilt'] },
    });
  }
  const desc = describeAccount(accountKey);

  return runInTransaction(async (session) => {
    const agg = await JournalEntry.aggregate([
      { $unwind: '$postings' },
      { $match: { 'postings.accountKey': accountKey } },
      { $group: { _id: '$postings.side', total: { $sum: '$postings.amountInPaise' } } },
    ]).session(session);

    let credits = 0;
    let debits = 0;
    for (const r of agg) {
      if (r._id === 'credit') credits = r.total;
      else debits = r.total;
    }
    const recomputed = credits - debits;

    const prev = await LedgerAccount.findOne({ key: accountKey }).session(session).lean();
    const beforeBalance = prev?.balanceInPaise ?? 0;

    await LedgerAccount.updateOne(
      { key: accountKey },
      {
        $set: {
          key: accountKey,
          type: desc.type,
          normalSide: desc.normalSide,
          projected: true,
          ownerUser: desc.ownerUser,
          balanceInPaise: recomputed,
        },
        $inc: { version: 1 },
      },
      { upsert: true, session }
    );

    await writeAudit(
      {
        action: 'PROJECTION_REBUILT',
        actor: { kind: 'user', userId: String(adminId), role: 'admin' },
        target: { type: 'journal', id: accountKey },
        before: { balanceInPaise: beforeBalance },
        after: { balanceInPaise: recomputed },
      },
      session
    );

    return { accountKey, beforeBalance, afterBalance: recomputed };
  });
}
