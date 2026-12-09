import LegacyTransaction from '../../src/models/legacyTransaction.model.js';

export default {
  id: 'M-04',
  description: 'Freeze v1 transactions collection into read-only legacy_transactions',
  dependsOn: ['M-03'],

  async dryRun(ctx) {
    const cols = (await ctx.db.listCollections().toArray()).map((c) => c.name);
    const hasOld = cols.includes('transactions');
    const hasLegacy = cols.includes('legacy_transactions');
    return {
      wouldRename: hasOld,
      oldCount: hasOld ? await ctx.db.collection('transactions').countDocuments() : 0,
      legacyCount: hasLegacy ? await ctx.db.collection('legacy_transactions').countDocuments() : 0,
      anomalies: [],
    };
  },

  async apply(ctx) {
    const cols = (await ctx.db.listCollections().toArray()).map((c) => c.name);
    if (!cols.includes('transactions')) {
      return {
        renamed: false,
        legacyCount: cols.includes('legacy_transactions')
          ? await ctx.db.collection('legacy_transactions').countDocuments()
          : 0,
        anomalies: [],
      };
    }

    const oldCol = ctx.db.collection('transactions');
    const count = await oldCol.countDocuments();
    const legacyEmpty =
      !cols.includes('legacy_transactions') ||
      (await ctx.db.collection('legacy_transactions').countDocuments()) === 0;

    if (legacyEmpty) {
      await oldCol.rename('legacy_transactions', { dropTarget: true });
      await LegacyTransaction.syncIndexes().catch(() => {});
    } else {
      const docs = await oldCol.find({}).toArray();
      if (docs.length > 0) {
        await ctx.db.collection('legacy_transactions').insertMany(docs, { ordered: false }).catch((err) => {
          if (err?.code !== 11000 && !err?.writeErrors?.every((w) => w.code === 11000)) throw err;
        });
      }
      await oldCol.drop();
    }

    return { renamed: true, count, anomalies: [] };
  },

  async verify(ctx) {
    const cols = (await ctx.db.listCollections().toArray()).map((c) => c.name);
    const failures = [];
    if (cols.includes('transactions')) {
      failures.push({ code: 'OLD_TRANSACTIONS_STILL_EXISTS' });
    }
    return { ok: failures.length === 0, failures };
  },
};
