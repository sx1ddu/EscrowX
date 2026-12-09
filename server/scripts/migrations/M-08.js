import { runInTransaction } from '../../src/db/transaction.js';
import LedgerService from '../../src/services/ledger.service.js';
import { ACCOUNTS, sellerAvailable, sellerReserved } from '../../src/services/ledgerAccounts.js';
import * as RefundService from '../../src/services/refund.service.js';
import * as ReconciliationService from '../../src/services/reconciliation.service.js';
import { convertRupeesSafely } from './_framework.js';

export default {
  id: 'M-08',
  description: 'Post opening journal entries for seller balances, buyer credits, in-flight orders and pending payouts',
  dependsOn: ['M-07'],

  async dryRun(ctx) {
    const users = await ctx.db.collection('users').find({ 'wallet.balance': { $gt: 0 } }).countDocuments
      ? await ctx.db.collection('users').countDocuments({ 'wallet.balance': { $gt: 0 } })
      : 0;
    const inflightOrders = await ctx.db
      .collection('orders')
      .countDocuments({ escrowStatus: { $in: ['funded', 'delivered', 'disputed'] } });
    const pendingPayouts = await ctx.db
      .collection('payouts')
      .countDocuments({ status: { $in: ['requested', 'processing'] } });
    return { usersWithBalance: users, inflightOrders, pendingPayouts, anomalies: [] };
  },

  async apply(ctx) {
    const users = await ctx.db.collection('users').find({ 'wallet.balance': { $gt: 0 } }).toArray();
    let sellerOpenings = 0;
    let buyerCredits = 0;

    for (const u of users) {
      const uid = String(u._id);
      const { paise } = convertRupeesSafely(u.wallet?.balance ?? 0, {
        acceptSubpaise: ctx.config.acceptSubpaise,
      });
      if (!paise || paise <= 0) continue;

      if (u.role === 'buyer') {
        try {
          await runInTransaction(async (session) => {
            const refund = await RefundService.createIntent(
              {
                buyerId: u._id,
                razorpayPaymentId: `legacy_user_${uid}`,
                amountInPaise: paise,
                reason: 'legacy_wallet_credit',
                idempotencyKey: `legacy_refund:${uid}`,
              },
              session
            );
            await LedgerService.postJournalEntry(
              {
                idempotencyKey: `opening:legacy_refund:${uid}`,
                eventType: 'OPENING_BALANCE',
                currency: 'INR',
                postings: [
                  { accountKey: ACCOUNTS.PLATFORM_CASH, side: 'debit', amountInPaise: paise },
                  {
                    accountKey: ACCOUNTS.REFUND_PAYABLE,
                    side: 'credit',
                    amountInPaise: paise,
                    refundId: String(refund._id),
                  },
                ],
                refs: { refundId: String(refund._id) },
                actor: { kind: 'system', job: 'M-08' },
                memo: 'Migrated legacy buyer wallet credit',
              },
              session
            );
          });
          buyerCredits += 1;
        } catch (err) {
          if (err?.code !== 'DUPLICATE_REQUEST' && err?.code !== 11000) throw err;
        }
      } else {
        try {
          await runInTransaction((session) =>
            LedgerService.postJournalEntry(
              {
                idempotencyKey: `opening:${sellerAvailable(uid)}`,
                eventType: 'OPENING_BALANCE',
                currency: 'INR',
                postings: [
                  { accountKey: ACCOUNTS.PLATFORM_CASH, side: 'debit', amountInPaise: paise },
                  {
                    accountKey: sellerAvailable(uid),
                    side: 'credit',
                    amountInPaise: paise,
                    userId: uid,
                  },
                ],
                actor: { kind: 'system', job: 'M-08' },
                memo: 'Opening balance (migrated from v1)',
              },
              session
            )
          );
          sellerOpenings += 1;
        } catch (err) {
          if (err?.code !== 'DUPLICATE_REQUEST') throw err;
        }
      }
    }

    const inflight = await ctx.db
      .collection('orders')
      .find({ escrowStatus: { $in: ['funded', 'delivered', 'disputed'] } })
      .toArray();
    let orderFunds = 0;
    for (const o of inflight) {
      const attempt = await ctx.db
        .collection('paymentattempts')
        .findOne({ order: o._id, status: 'captured' });
      try {
        await runInTransaction((session) =>
          LedgerService.postJournalEntry(
            LedgerService.entries.fund({ order: o, attempt, actor: { kind: 'system', job: 'M-08' } }),
            session
          )
        );
        orderFunds += 1;
      } catch (err) {
        if (err?.code !== 'DUPLICATE_REQUEST') throw err;
      }
    }

    const pendingPayouts = await ctx.db
      .collection('payouts')
      .find({ status: { $in: ['requested', 'processing'] } })
      .toArray();
    let payoutReserves = 0;
    for (const p of pendingPayouts) {
      const pid = String(p._id);
      const sid = String(p.seller);
      const paise = p.amountInPaise || convertRupeesSafely(p.amount, { acceptSubpaise: true }).paise;
      if (!paise || paise <= 0) continue;
      try {
        await runInTransaction((session) =>
          LedgerService.postJournalEntry(
            {
              idempotencyKey: `opening:payout:${pid}`,
              eventType: 'OPENING_BALANCE',
              currency: 'INR',
              postings: [
                { accountKey: ACCOUNTS.PLATFORM_CASH, side: 'debit', amountInPaise: paise },
                {
                  accountKey: sellerReserved(sid),
                  side: 'credit',
                  amountInPaise: paise,
                  userId: sid,
                  payoutId: pid,
                },
              ],
              refs: { payoutId: pid },
              actor: { kind: 'system', job: 'M-08' },
              memo: 'Migrated pending payout reserve from v1',
            },
            session
          )
        );
        payoutReserves += 1;
      } catch (err) {
        if (err?.code !== 'DUPLICATE_REQUEST') throw err;
      }
    }

    return { sellerOpenings, buyerCredits, orderFunds, payoutReserves, anomalies: [] };
  },

  async verify() {
    const report = await ReconciliationService.runReconciliation({ checks: ['R1', 'R2', 'R3', 'R4'] });
    const failures = report.checks.filter((c) => !c.ok);
    return { ok: failures.length === 0, failures };
  },
};
