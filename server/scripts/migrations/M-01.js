import JournalEntry from '../../src/models/journalEntry.model.js';
import LedgerAccount from '../../src/models/ledgerAccount.model.js';
import PaymentAttempt from '../../src/models/paymentAttempt.model.js';
import PaymentEvent from '../../src/models/paymentEvent.model.js';
import Refund from '../../src/models/refund.model.js';
import AuditLog from '../../src/models/auditLog.model.js';
import OutboxEvent from '../../src/models/outboxEvent.model.js';
import RefreshToken from '../../src/models/refreshToken.model.js';
import Message from '../../src/models/message.model.js';
import LegacyTransaction from '../../src/models/legacyTransaction.model.js';

const MODELS = [
  JournalEntry,
  LedgerAccount,
  PaymentAttempt,
  PaymentEvent,
  Refund,
  AuditLog,
  OutboxEvent,
  RefreshToken,
  Message,
  LegacyTransaction,
];

export default {
  id: 'M-01',
  description: 'Create new v2 collections and sync indexes (excluding orders & products)',
  dependsOn: ['M-00'],

  async dryRun() {
    return { models: MODELS.map((m) => m.modelName), anomalies: [] };
  },

  async apply() {
    for (const Model of MODELS) {
      await Model.createCollection().catch(() => {});
      await Model.syncIndexes();
    }
    return { synced: MODELS.length, anomalies: [] };
  },

  async verify() {
    const failures = [];
    for (const Model of MODELS) {
      const idxs = await Model.collection.indexes().catch(() => null);
      if (!idxs || idxs.length === 0) {
        failures.push({ model: Model.modelName, reason: 'Missing indexes' });
      }
    }
    return { ok: failures.length === 0, failures };
  },
};
