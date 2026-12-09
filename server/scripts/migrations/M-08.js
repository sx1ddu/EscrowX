import { runInTransaction } from '../../src/db/transaction.js';
import LedgerService from '../../src/services/ledger.service.js';
import { ACCOUNTS, sellerAvailable, sellerReserved } from '../../src/services/ledgerAccounts.js';
import * as RefundService from '../../src/services/refund.service.js';
import * as ReconciliationService from '../../src/services/reconciliation.service.js';
import { convertRupeesSafely } from './_framework.js';

/**
 * M-08 — opening journal entries, backed by cash evidence only.
 *
 * Every opening entry debits asset:platform_cash, i.e. it asserts that the
 * platform really holds that money. v1 wallet balances could be wrong (EX-003),
 * so this migration never trusts them on their own:
 *
 *   Seller evidence = Σ sellerAmountInPaise of v1 orders that were released
 *                     (each backed by a captured payment)
 *                   − Σ completed v1 payouts (legacy ledger)
 *   Buyer evidence  = Σ v1 buyer_refund credits in the legacy ledger
 *   In-flight order = a captured PaymentAttempt (created by M-05) must exist
 *
 * Pending payout reserves are funded from the seller's evidence first, then the
 * wallet balance up to whatever evidence is left. Anything not backed is NOT
 * posted: it becomes a manual reconciliation item for an operator to decide.
 * Entries use deterministic idempotency keys, so re-running is a no-op.
 */

function toPaise(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  const { paise } = convertRupeesSafely(value, { acceptSubpaise: true });
  return paise && paise > 0 ? paise : 0;
}

async function loadEvidence(db) {
  const releasedBySeller = new Map();
  const releasedOrders = await db
    .collection('orders')
    .find({ escrowStatus: 'released' })
    .project({ seller: 1, sellerAmountInPaise: 1 })
    .toArray();
  for (const o of releasedOrders) {
    if (!Number.isSafeInteger(o.sellerAmountInPaise) || o.sellerAmountInPaise <= 0) continue;
    const sid = String(o.seller);
    releasedBySeller.set(sid, (releasedBySeller.get(sid) || 0) + o.sellerAmountInPaise);
  }

  const paidOutBySeller = new Map();
  const refundCreditByBuyer = new Map();
  const cols = (await db.listCollections().toArray()).map((c) => c.name);
  if (cols.includes('legacy_transactions')) {
    const txs = await db.collection('legacy_transactions').find({}).toArray();
    for (const tx of txs) {
      const uid = String(tx.user);
      const paise = toPaise(tx.amount);
      if (tx.type === 'seller_payout' && tx.status === 'completed') {
        paidOutBySeller.set(uid, (paidOutBySeller.get(uid) || 0) + paise);
      } else if (tx.type === 'buyer_refund') {
        refundCreditByBuyer.set(uid, (refundCreditByBuyer.get(uid) || 0) + paise);
      }
    }
  }

  return { releasedBySeller, paidOutBySeller, refundCreditByBuyer };
}

function sellerPool(evidence, sellerId) {
  const earned = evidence.releasedBySeller.get(sellerId) || 0;
  const paidOut = evidence.paidOutBySeller.get(sellerId) || 0;
  return Math.max(0, earned - paidOut);
}

async function postOnce(entry) {
  try {
    await runInTransaction((session) => LedgerService.postJournalEntry(entry, session));
    return true;
  } catch (err) {
    if (err?.code === 'DUPLICATE_REQUEST') return false;
    throw err;
  }
}

/**
 * Builds the posting plan without writing anything. dryRun reports it; apply executes it.
 */
async function buildPlan(ctx) {
  const evidence = await loadEvidence(ctx.db);
  const plan = { sellers: [], buyers: [], orders: [], payouts: [], unbacked: [] };

  // Pending payouts and wallets, per seller, allocated against the evidence pool.
  const pendingPayouts = await ctx.db
    .collection('payouts')
    .find({ status: { $in: ['requested', 'processing'] } })
    .sort({ _id: 1 })
    .toArray();
  const remainingPool = new Map();
  const poolFor = (sid) => {
    if (!remainingPool.has(sid)) remainingPool.set(sid, sellerPool(evidence, sid));
    return remainingPool.get(sid);
  };

  for (const p of pendingPayouts) {
    const sid = String(p.seller);
    const amount = Number.isSafeInteger(p.amountInPaise) ? p.amountInPaise : toPaise(p.amount);
    if (amount <= 0) continue;
    const pool = poolFor(sid);
    if (amount <= pool) {
      remainingPool.set(sid, pool - amount);
      plan.payouts.push({ payoutId: String(p._id), sellerId: sid, amountInPaise: amount });
    } else {
      plan.unbacked.push({
        type: 'payout_reserve',
        id: String(p._id),
        issue: 'UNBACKED_PAYOUT_RESERVE',
        observedValues: { amountInPaise: amount, evidenceRemaining: pool },
      });
    }
  }

  const users = await ctx.db
    .collection('users')
    .find({ 'wallet.balance': { $gt: 0 } })
    .sort({ _id: 1 })
    .toArray();
  for (const u of users) {
    const uid = String(u._id);
    const { paise: wallet, anomaly } = convertRupeesSafely(u.wallet?.balance ?? 0, {
      acceptSubpaise: ctx.config.acceptSubpaise,
    });
    if (anomaly || !wallet || wallet <= 0) {
      if (anomaly) {
        plan.unbacked.push({
          type: 'opening_balance',
          id: uid,
          issue: `INVALID_WALLET_AMOUNT_${anomaly.code}`,
          observedValues: { walletRupees: u.wallet?.balance },
        });
      }
      continue;
    }

    const isBuyer = u.role === 'buyer';
    const available = isBuyer ? evidence.refundCreditByBuyer.get(uid) || 0 : poolFor(uid);
    const postable = Math.min(wallet, available);
    if (!isBuyer) remainingPool.set(uid, available - postable);

    if (postable > 0) {
      (isBuyer ? plan.buyers : plan.sellers).push({ userId: uid, amountInPaise: postable });
    }
    if (wallet > postable) {
      plan.unbacked.push({
        type: 'opening_balance',
        id: uid,
        issue: isBuyer ? 'UNBACKED_BUYER_CREDIT' : 'UNBACKED_SELLER_BALANCE',
        observedValues: { walletInPaise: wallet, backedInPaise: postable, unbackedInPaise: wallet - postable },
      });
    }
  }

  // In-flight orders: escrow is funded only when a captured payment exists.
  const inflight = await ctx.db
    .collection('orders')
    .find({ escrowStatus: { $in: ['funded', 'delivered', 'disputed'] } })
    .sort({ _id: 1 })
    .toArray();
  for (const o of inflight) {
    const attempt = await ctx.db
      .collection('paymentattempts')
      .findOne({ order: o._id, status: 'captured' });
    if (attempt && Number.isSafeInteger(o.amountInPaise) && o.amountInPaise > 0) {
      plan.orders.push({ order: o, attempt });
    } else {
      plan.unbacked.push({
        type: 'order',
        id: String(o._id),
        issue: 'MISSING_CAPTURE_EVIDENCE',
        observedValues: { escrowStatus: o.escrowStatus, amountInPaise: o.amountInPaise ?? null },
      });
    }
  }

  return plan;
}

function recordUnbacked(ctx, plan) {
  for (const item of plan.unbacked) {
    ctx.addManualItem({
      ...item,
      defaultAction: 'not_posted',
      decisionNeeded:
        'No cash evidence for this amount. Verify against bank/Razorpay settlements; post an ADJUSTMENT only with documented evidence.',
    });
  }
}

export default {
  id: 'M-08',
  description:
    'Post opening journal entries for evidence-backed seller balances, buyer credits, in-flight orders and pending payouts',
  dependsOn: ['M-07'],

  async dryRun(ctx) {
    const plan = await buildPlan(ctx);
    recordUnbacked(ctx, plan);
    const sum = (rows) => rows.reduce((t, r) => t + r.amountInPaise, 0);
    const summary = {
      sellerOpenings: plan.sellers.length,
      sellerOpeningPaise: sum(plan.sellers),
      buyerCredits: plan.buyers.length,
      buyerCreditPaise: sum(plan.buyers),
      inflightOrders: plan.orders.length,
      pendingPayoutReserves: plan.payouts.length,
      unbacked: plan.unbacked,
      anomalies: plan.unbacked,
    };
    await ctx.writeReport('M-08-opening-plan.json', { ...summary, generatedAt: ctx.now });
    return summary;
  },

  async apply(ctx) {
    const plan = await buildPlan(ctx);
    recordUnbacked(ctx, plan);
    let sellerOpenings = 0;
    let buyerCredits = 0;
    let orderFunds = 0;
    let payoutReserves = 0;

    for (const { userId, amountInPaise } of plan.sellers) {
      const posted = await postOnce({
        idempotencyKey: `opening:${sellerAvailable(userId)}`,
        eventType: 'OPENING_BALANCE',
        currency: 'INR',
        postings: [
          { accountKey: ACCOUNTS.PLATFORM_CASH, side: 'debit', amountInPaise },
          { accountKey: sellerAvailable(userId), side: 'credit', amountInPaise, userId },
        ],
        actor: { kind: 'system', job: 'M-08' },
        memo: 'Opening balance (migrated from v1, evidence-backed)',
      });
      if (posted) sellerOpenings += 1;
    }

    for (const { userId, amountInPaise } of plan.buyers) {
      try {
        await runInTransaction(async (session) => {
          const refund = await RefundService.createIntent(
            {
              buyerId: userId,
              razorpayPaymentId: `legacy_user_${userId}`,
              amountInPaise,
              reason: 'legacy_wallet_credit',
              idempotencyKey: `legacy_refund:${userId}`,
            },
            session
          );
          await LedgerService.postJournalEntry(
            {
              idempotencyKey: `opening:legacy_refund:${userId}`,
              eventType: 'OPENING_BALANCE',
              currency: 'INR',
              postings: [
                { accountKey: ACCOUNTS.PLATFORM_CASH, side: 'debit', amountInPaise },
                {
                  accountKey: ACCOUNTS.REFUND_PAYABLE,
                  side: 'credit',
                  amountInPaise,
                  refundId: String(refund._id),
                },
              ],
              refs: { refundId: String(refund._id) },
              actor: { kind: 'system', job: 'M-08' },
              memo: 'Migrated legacy buyer wallet credit (evidence-backed)',
            },
            session
          );
        });
        buyerCredits += 1;
      } catch (err) {
        if (err?.code !== 'DUPLICATE_REQUEST' && err?.code !== 11000) throw err;
      }
    }

    for (const { order, attempt } of plan.orders) {
      const posted = await postOnce(
        LedgerService.entries.fund({ order, attempt, actor: { kind: 'system', job: 'M-08' } })
      );
      if (posted) orderFunds += 1;
    }

    for (const { payoutId, sellerId, amountInPaise } of plan.payouts) {
      const posted = await postOnce({
        idempotencyKey: `opening:payout:${payoutId}`,
        eventType: 'OPENING_BALANCE',
        currency: 'INR',
        postings: [
          { accountKey: ACCOUNTS.PLATFORM_CASH, side: 'debit', amountInPaise },
          {
            accountKey: sellerReserved(sellerId),
            side: 'credit',
            amountInPaise,
            userId: sellerId,
            payoutId,
          },
        ],
        refs: { payoutId },
        actor: { kind: 'system', job: 'M-08' },
        memo: 'Migrated pending payout reserve from v1 (evidence-backed)',
      });
      if (posted) payoutReserves += 1;
    }

    return {
      sellerOpenings,
      buyerCredits,
      orderFunds,
      payoutReserves,
      unbacked: plan.unbacked,
      anomalies: plan.unbacked,
    };
  },

  async verify() {
    // Ledger internally consistent, every in-flight order funded and every owed
    // refund represented. An unbacked in-flight order makes R4 fail on purpose:
    // the cutover stops until an operator resolves it. (Payout reserves are
    // checked by R9 after M-09 has converted v1 payout amounts to paise.)
    const report = await ReconciliationService.runReconciliation({
      checks: ['R1', 'R2', 'R3', 'R4', 'R5', 'R6'],
    });
    const failures = report.checks.filter((c) => !c.ok);
    return { ok: failures.length === 0, failures };
  },
};
