import LedgerAccount from '../../src/models/ledgerAccount.model.js';
import { ACCOUNTS } from '../../src/services/ledgerAccounts.js';

const PLATFORM_ACCOUNTS = [
  { key: ACCOUNTS.PLATFORM_CASH, type: 'asset', normalSide: 'debit' },
  { key: ACCOUNTS.ESCROW, type: 'liability', normalSide: 'credit' },
  { key: ACCOUNTS.REFUND_PAYABLE, type: 'liability', normalSide: 'credit' },
  { key: ACCOUNTS.PLATFORM_FEES, type: 'revenue', normalSide: 'credit' },
  { key: ACCOUNTS.OPENING, type: 'equity', normalSide: 'credit' },
];

export default {
  id: 'M-06',
  description: 'Seed the non-projected chart of accounts in ledgeraccounts',
  dependsOn: ['M-05'],

  async dryRun() {
    return { accounts: PLATFORM_ACCOUNTS.map((a) => a.key), anomalies: [] };
  },

  async apply() {
    for (const acc of PLATFORM_ACCOUNTS) {
      await LedgerAccount.updateOne(
        { key: acc.key },
        {
          $setOnInsert: {
            key: acc.key,
            type: acc.type,
            normalSide: acc.normalSide,
            projected: false,
            balanceInPaise: 0,
            version: 0,
          },
        },
        { upsert: true }
      );
    }
    return { seeded: PLATFORM_ACCOUNTS.length, anomalies: [] };
  },

  async verify() {
    const failures = [];
    for (const acc of PLATFORM_ACCOUNTS) {
      const found = await LedgerAccount.findOne({ key: acc.key }).lean();
      if (!found) failures.push({ key: acc.key, code: 'MISSING_ACCOUNT' });
    }
    return { ok: failures.length === 0, failures };
  },
};
