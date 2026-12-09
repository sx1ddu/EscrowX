import fs from 'node:fs';

export default {
  id: 'M-00',
  description: 'Preflight checks: replica set, encryption key, backup file, financial maintenance enabled',
  dependsOn: [],

  async dryRun(ctx) {
    const checks = {};
    const anomalies = [];

    try {
      const hello = await ctx.db.admin().command({ hello: 1 });
      checks.replicaSet = Boolean(hello?.setName);
      if (!checks.replicaSet) anomalies.push({ code: 'NO_REPLICA_SET' });
    } catch (err) {
      checks.replicaSet = false;
      anomalies.push({ code: 'REPLICA_CHECK_FAILED', message: err.message });
    }

    const encKey = process.env.BANK_DATA_ENCRYPTION_KEY || process.env.BANK_DATA_KEY;
    checks.encryptionKeyPresent = Boolean(encKey);
    if (!checks.encryptionKeyPresent) {
      anomalies.push({ code: 'MISSING_BANK_ENCRYPTION_KEY' });
    }

    if (ctx.config.backupPath) {
      const exists = fs.existsSync(ctx.config.backupPath);
      const size = exists ? fs.statSync(ctx.config.backupPath).size : 0;
      checks.backupValid = exists && size > 0;
      if (!checks.backupValid) {
        anomalies.push({ code: 'INVALID_BACKUP_ARCHIVE', backupPath: ctx.config.backupPath });
      }
    } else {
      checks.backupValid = false;
      anomalies.push({ code: 'MISSING_BACKUP_PATH' });
    }

    // The API and worker must be in maintenance so no order, refund or payout
    // changes while balances are being migrated.
    checks.financialMaintenance = process.env.FINANCIAL_MAINTENANCE === 'true';
    if (!checks.financialMaintenance) {
      anomalies.push({ code: 'MAINTENANCE_NOT_ENABLED' });
    }

    const collections = await ctx.db.listCollections().toArray();
    const counts = {};
    for (const c of collections) {
      counts[c.name] = await ctx.db.collection(c.name).countDocuments();
    }

    const report = { checks, counts, anomalies, checkedAt: ctx.now };
    await ctx.writeReport('M-00-preflight.json', report);
    return report;
  },

  async apply(ctx) {
    const res = await this.dryRun(ctx);
    const blocking = ['NO_REPLICA_SET', 'INVALID_BACKUP_ARCHIVE', 'MISSING_BACKUP_PATH', 'MAINTENANCE_NOT_ENABLED'];
    if (res.anomalies.some((a) => blocking.includes(a.code))) {
      throw new Error(`M-00 preflight failed: ${JSON.stringify(res.anomalies)}`);
    }
    return res;
  },

  async verify(ctx) {
    const res = await this.dryRun(ctx);
    const failures = res.anomalies.filter((a) =>
      [
        'NO_REPLICA_SET',
        'MISSING_BANK_ENCRYPTION_KEY',
        'INVALID_BACKUP_ARCHIVE',
        'MISSING_BACKUP_PATH',
        'MAINTENANCE_NOT_ENABLED',
      ].includes(a.code)
    );
    return { ok: failures.length === 0, failures };
  },
};
