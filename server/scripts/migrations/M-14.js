import fs from 'node:fs';
import * as ReconciliationService from '../../src/services/reconciliation.service.js';
import { MIGRATIONS_COLLECTION } from './_framework.js';

const CUTOVER_IDS = [
  'M-00', 'M-01', 'M-02', 'M-03', 'M-04', 'M-05', 'M-06', 'M-07',
  'M-08', 'M-05b', 'M-09', 'M-10', 'M-11', 'M-12', 'M-13',
];

export default {
  id: 'M-14',
  description: 'Post-soak contract step: drop deprecated v1 fields after >=7 days of clean reconciliation',
  dependsOn: ['M-13'],

  async dryRun(ctx) {
    const productsWithPrice = await ctx.db.collection('products').countDocuments({ price: { $exists: true } });
    const ordersWithAmount = await ctx.db.collection('orders').countDocuments({ amount: { $exists: true } });
    const usersWithWallet = await ctx.db.collection('users').countDocuments({ wallet: { $exists: true } });
    const chatsWithMsgs = await ctx.db.collection('chats').countDocuments({ messages: { $exists: true } });
    return { productsWithPrice, ordersWithAmount, usersWithWallet, chatsWithMsgs, anomalies: [] };
  },

  /**
   * M-14 permanently deletes v1 fields, so it only runs when:
   *  1. a backup path is provided and exists,
   *  2. every cutover migration (M-00..M-13) is applied AND verified,
   *  3. the cutover finished at least `soakDays` ago (default 7), and
   *  4. a full ledger reconciliation (R1–R7, R9) passes right now.
   * Any failure throws before a single field is removed.
   */
  async assertSafeToContract(ctx) {
    const backup = ctx.config.backupPath;
    if (!backup || !fs.existsSync(backup) || fs.statSync(backup).size === 0) {
      throw new Error('M-14 requires --backup-path pointing to a non-empty backup taken before cleanup');
    }

    const col = ctx.db.collection(MIGRATIONS_COLLECTION);
    const missing = [];
    let lastVerifiedAt = null;
    for (const id of CUTOVER_IDS) {
      const row = await col.findOne({ id, mode: 'apply', verified: true }, { sort: { verifiedAt: -1 } });
      if (!row) missing.push(id);
      else if (!lastVerifiedAt || row.verifiedAt > lastVerifiedAt) lastVerifiedAt = row.verifiedAt;
    }
    if (missing.length > 0) {
      throw new Error(`M-14 blocked: cutover migrations not applied+verified: ${missing.join(', ')}`);
    }

    const soakDays = Number.isFinite(ctx.config.soakDays) ? ctx.config.soakDays : 7;
    const soakMs = soakDays * 24 * 60 * 60 * 1000;
    if (soakMs > 0 && lastVerifiedAt && Date.now() - new Date(lastVerifiedAt).getTime() < soakMs) {
      throw new Error(`M-14 blocked: cutover verified less than ${soakDays} day(s) ago`);
    }

    const recon = await ReconciliationService.runReconciliation();
    if (!recon.ok) {
      const failed = recon.checks.filter((c) => !c.ok).map((c) => c.id);
      throw new Error(`M-14 blocked: reconciliation failing (${failed.join(', ')})`);
    }
    return { soakDays, lastVerifiedAt, reconciliation: 'ok' };
  },

  async apply(ctx) {
    const gate = await this.assertSafeToContract(ctx);
    await ctx.db.collection('products').updateMany({}, { $unset: { price: '' } });
    await ctx.db.collection('orders').updateMany(
      {},
      {
        $unset: {
          amount: '',
          platformFee: '',
          sellerAmount: '',
          payment: '',
          escrowHeldAt: '',
          deliveryConfirmedAt: '',
          fundsReleasedAt: '',
          'delivery.deliveredAt': '',
        },
      }
    );
    await ctx.db.collection('users').updateMany({}, { $unset: { wallet: '' } });
    await ctx.db.collection('payouts').updateMany(
      {},
      { $unset: { amount: '', idempotencyKey: '', transaction: '' } }
    );
    await ctx.db.collection('chats').updateMany({}, { $unset: { messages: '' } });
    return { contracted: true, gate, anomalies: [] };
  },

  async verify(ctx) {
    const rem = await this.dryRun(ctx);
    const total = rem.productsWithPrice + rem.ordersWithAmount + rem.usersWithWallet + rem.chatsWithMsgs;
    return { ok: total === 0, failures: total > 0 ? [rem] : [] };
  },
};
