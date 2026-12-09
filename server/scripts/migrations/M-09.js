import * as ReconciliationService from '../../src/services/reconciliation.service.js';
import crypto from 'node:crypto';
import { encryptField, decryptField, sha256Hex } from '../../src/utils/crypto.js';
import { convertRupeesSafely } from './_framework.js';

export default {
  id: 'M-09',
  description: 'Encrypt plaintext payout bank account numbers with AES-256-GCM and scrub legacy_transactions metadata',
  dependsOn: ['M-08'],

  async dryRun(ctx) {
    const count = await ctx.db
      .collection('payouts')
      .countDocuments({ 'bankAccount.accountNumber': { $exists: true } });
    return { wouldEncrypt: count, anomalies: [] };
  },

  async apply(ctx) {
    const payoutsCol = ctx.db.collection('payouts');
    const docs = await payoutsCol.find({ 'bankAccount.accountNumber': { $exists: true } }).toArray();
    let migrated = 0;

    for (const p of docs) {
      const rawNum = String(p.bankAccount.accountNumber).trim();
      const enc = encryptField(rawNum);
      if (decryptField(enc) !== rawNum) {
        throw new Error(`Decrypt round-trip failed for payout ${p._id}`);
      }
      const amountInPaise =
        p.amountInPaise ??
        convertRupeesSafely(p.amount, { acceptSubpaise: ctx.config.acceptSubpaise }).paise;
      const clientRequestKey = p.clientRequestKey || p.idempotencyKey || crypto.randomUUID();

      await payoutsCol.updateOne(
        { _id: p._id },
        {
          $set: {
            amountInPaise,
            clientRequestKey,
            requestHash: p.requestHash || sha256Hex(`${p._id}:${amountInPaise}:${rawNum.slice(-4)}`),
            'bankAccount.holderName': p.bankAccount.holderName || p.bankAccount.accountHolderName || 'Seller',
            'bankAccount.ifsc': String(p.bankAccount.ifsc || p.bankAccount.ifscCode || 'UNKNOWN').toUpperCase(),
            'bankAccount.accountNumberEnc': enc,
            'bankAccount.accountNumberLast4': rawNum.slice(-4),
          },
          $unset: {
            'bankAccount.accountNumber': '',
            'bankAccount.accountHolderName': '',
            'bankAccount.ifscCode': '',
          },
        }
      );
      migrated += 1;
    }

    const legacyCols = (await ctx.db.listCollections().toArray()).map((c) => c.name);
    if (legacyCols.includes('legacy_transactions')) {
      await ctx.db.collection('legacy_transactions').updateMany(
        {},
        { $unset: { 'metadata.bankAccountNumber': '', 'metadata.bankAccount': '' } }
      );
    }

    return { migrated, anomalies: [] };
  },

  async verify(ctx) {
    const unencrypted = await ctx.db
      .collection('payouts')
      .countDocuments({ 'bankAccount.accountNumber': { $exists: true } });
    const sample = await ctx.db.collection('payouts').find({ 'bankAccount.accountNumberEnc': { $exists: true } }).limit(20).toArray();
    const failures = [];
    if (unencrypted > 0) failures.push({ code: 'PLAINTEXT_BANK_NUMBERS_REMAIN', count: unencrypted });
    for (const doc of sample) {
      try {
        decryptField(doc.bankAccount.accountNumberEnc);
      } catch {
        failures.push({ code: 'DECRYPT_FAILED', id: String(doc._id) });
      }
    }
    // Payout amounts are in paise now, so open v1 payouts must match the
    // reserves M-08 posted for them.
    const recon = await ReconciliationService.runReconciliation({ checks: ['R9'] });
    for (const check of recon.checks) {
      if (!check.ok) failures.push({ code: 'PAYOUT_RESERVE_MISMATCH', mismatches: check.mismatches });
    }
    return { ok: failures.length === 0, failures };
  },
};
