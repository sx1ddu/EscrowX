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
import * as razorpayGateway from './razorpayGateway.js';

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
    { $match: { 'postings.accountKey': ACCOUNTS.ESCROW } },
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
    { $match: { 'postings.accountKey': ACCOUNTS.REFUND_PAYABLE } },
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
  const expectedFor = (ref) =>
    !ref || ['processed', 'manual_settled'].includes(ref.status) ? 0 : ref.amountInPaise;
  const mismatches = [];
  const seen = new Set();
  let ledgerTotal = 0;
  let outstandingTotal = 0;

  // 1) every refund that has postings nets to what is still owed for it
  for (const row of agg) {
    const rid = row._id ? String(row._id) : 'unknown';
    seen.add(rid);
    const net = row.credits - row.debits;
    ledgerTotal += net;
    const expected = expectedFor(refundMap.get(rid));
    if (net !== expected && mismatches.length < 50) {
      mismatches.push({ refundId: rid, payableBalance: net, expected });
    }
  }

  // 2) every refund still owed has a liability in the journal at all
  //    (a Refund created without its REFUND_DECISION/ORPHAN_CAPTURE posting
  //    would otherwise be invisible to this check)
  for (const ref of refunds) {
    const expected = expectedFor(ref);
    outstandingTotal += expected;
    if (!seen.has(String(ref._id)) && expected > 0 && mismatches.length < 50) {
      mismatches.push({ refundId: String(ref._id), payableBalance: 0, expected, reason: 'NO_LIABILITY_POSTED' });
    }
  }

  // 3) the account as a whole equals the sum owed to buyers
  if (ledgerTotal !== outstandingTotal) {
    mismatches.push({
      account: ACCOUNTS.REFUND_PAYABLE,
      ledgerBalance: ledgerTotal,
      outstandingRefunds: outstandingTotal,
      diff: ledgerTotal - outstandingTotal,
    });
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

/**
 * R8 — provider match. Compares a bounded, recent sample of our captured
 * payments and submitted refunds with what Razorpay reports for them:
 * status and amount must agree. Without gateway credentials the check reports
 * `skipped` (it is never silently "ok").
 */
export async function checkProviderMatch({ now = new Date(), days = 7, limit = 100 } = {}) {
  const base = { id: 'R8', name: 'Provider match (Razorpay)' };
  if (!razorpayGateway.isGatewayConfigured()) {
    return { ...base, ok: true, skipped: true, reason: 'GATEWAY_NOT_CONFIGURED', mismatches: [] };
  }
  const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const mismatches = [];
  const errors = [];

  const attempts = await PaymentAttempt.find({
    status: 'captured',
    captureSource: { $ne: 'migration' },
    capturedAt: { $gte: since },
  })
    .select('_id razorpayPaymentId amountInPaise')
    .limit(limit)
    .lean();
  for (const a of attempts) {
    try {
      const p = await razorpayGateway.fetchPayment(a.razorpayPaymentId);
      if (p.status !== 'captured' && p.status !== 'refunded') {
        mismatches.push({ paymentAttemptId: String(a._id), ours: 'captured', provider: p.status });
      } else if (p.amount !== a.amountInPaise) {
        mismatches.push({ paymentAttemptId: String(a._id), oursAmount: a.amountInPaise, providerAmount: p.amount });
      }
    } catch (err) {
      errors.push({ paymentAttemptId: String(a._id), error: err.message });
    }
  }

  const refunds = await Refund.find({
    razorpayRefundId: { $exists: true },
    status: { $in: ['processing', 'processed'] },
    updatedAt: { $gte: since },
  })
    .select('_id razorpayRefundId status amountInPaise')
    .limit(limit)
    .lean();
  for (const r of refunds) {
    try {
      const pr = await razorpayGateway.fetchRefund(r.razorpayRefundId);
      if (pr.amount !== undefined && pr.amount !== r.amountInPaise) {
        mismatches.push({ refundId: String(r._id), oursAmount: r.amountInPaise, providerAmount: pr.amount });
      }
      if (r.status === 'processed' && pr.status !== 'processed') {
        mismatches.push({ refundId: String(r._id), ours: r.status, provider: pr.status });
      }
      if (r.status === 'processing' && pr.status === 'failed') {
        mismatches.push({ refundId: String(r._id), ours: r.status, provider: pr.status });
      }
    } catch (err) {
      errors.push({ refundId: String(r._id), error: err.message });
    }
  }

  return {
    ...base,
    // Unreachable provider records are a failure too: we could not confirm them.
    ok: mismatches.length === 0 && errors.length === 0,
    checked: { payments: attempts.length, refunds: refunds.length, windowDays: days },
    mismatches: [...mismatches, ...errors].slice(0, 50),
  };
}

const ALL_CHECKS = {
  R1: checkTrialBalance,
  R2: checkEntriesBalanced,
  R3: checkProjections,
  R4: checkEscrowByOrder,
  R5: checkRefundPayable,
  R6: checkAccountingEquation,
  R7: checkCapturesAccounted,
  R8: checkProviderMatch,
  R9: checkPayoutReserves,
};

// R8 calls the payment gateway once per sampled record, so it only runs when
// asked for explicitly (nightly job, admin "provider check", or `checks=R8`).
const DEFAULT_CHECKS = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R9'];

export async function runReconciliation({ checks, includeProvider = false } = {}) {
  const keys =
    checks && checks.length > 0
      ? checks
      : includeProvider
        ? [...DEFAULT_CHECKS.slice(0, 7), 'R8', 'R9']
        : DEFAULT_CHECKS;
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
      { $match: { 'postings.accountKey': accountKey } },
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
