import { convertRupeesSafely } from './_framework.js';

export default {
  id: 'M-07',
  description: 'Compute opening balance reconciliation classes (report-only; never fabricates entries)',
  dependsOn: ['M-06'],

  async dryRun(ctx) {
    const users = await ctx.db.collection('users').find({}).toArray();
    const orders = await ctx.db.collection('orders').find({}).toArray();
    const legacyCols = (await ctx.db.listCollections().toArray()).map((c) => c.name);
    const legacyTxs = legacyCols.includes('legacy_transactions')
      ? await ctx.db.collection('legacy_transactions').find({}).toArray()
      : [];

    const expectedBySeller = new Map();
    for (const o of orders) {
      if (o.escrowStatus === 'released' && o.sellerAmountInPaise) {
        const sid = String(o.seller);
        expectedBySeller.set(sid, (expectedBySeller.get(sid) || 0) + o.sellerAmountInPaise);
      }
    }

    const legacyByUser = new Map();
    const buyerCreditUsers = new Set();
    for (const tx of legacyTxs) {
      const uid = String(tx.user);
      const val = Number.isFinite(tx.amount) ? Math.round(tx.amount * 100) : 0;
      if (tx.type === 'escrow_release' || tx.type === 'buyer_refund') {
        legacyByUser.set(uid, (legacyByUser.get(uid) || 0) + val);
        if (tx.type === 'buyer_refund') buyerCreditUsers.add(uid);
      } else if (tx.type === 'seller_payout' && tx.status === 'completed') {
        legacyByUser.set(uid, (legacyByUser.get(uid) || 0) - val);
      }
    }

    const items = [];
    const anomalies = [];
    for (const u of users) {
      const uid = String(u._id);
      const rawBal = u.wallet?.balance ?? 0;
      const { paise: w, anomaly } = convertRupeesSafely(rawBal, {
        acceptSubpaise: ctx.config.acceptSubpaise,
      });
      if (anomaly) anomalies.push({ userId: uid, ...anomaly });

      const walletPaise = w ?? 0;
      const l = legacyByUser.get(uid) || 0;
      const e = expectedBySeller.get(uid) || 0;

      let classification = 'A';
      if (u.role === 'buyer' && (walletPaise > 0 || buyerCreditUsers.has(uid))) {
        classification = 'E';
      } else if (walletPaise < e) {
        classification = 'C';
      } else if (walletPaise > e && u.role !== 'buyer') {
        classification = 'D';
      } else if (l !== walletPaise) {
        classification = 'B';
      }

      if (walletPaise > 0 || classification !== 'A') {
        items.push({
          userId: uid,
          role: u.role,
          classification,
          walletInPaise: walletPaise,
          legacyLedgerInPaise: l,
          expectedEarningsInPaise: e,
        });
      }

      if (['C', 'D', 'E'].includes(classification)) {
        ctx.addManualItem({
          type: 'opening_balance',
          id: uid,
          issue: `CLASS_${classification}`,
          observedValues: { W: walletPaise, L: l, E: e },
          defaultAction: classification === 'E' ? 'legacy_wallet_credit' : `opening_balance=${walletPaise}`,
          decisionNeeded:
            classification === 'C'
              ? `Decide on ADJUSTMENT of ${e - walletPaise} paise (EX-003 suspect)`
              : 'Review opening balance',
        });
      }
    }

    await ctx.writeReport('M-07-opening-balances.json', { items, anomalies, generatedAt: ctx.now });
    return { usersAnalyzed: users.length, items, anomalies };
  },

  async apply(ctx) {
    return this.dryRun(ctx);
  },

  async verify() {
    return { ok: true, failures: [] };
  },
};
