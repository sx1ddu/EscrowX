import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import '../helpers/setup.js';
import { runAllMigrations, ALL_MIGRATIONS } from '../../scripts/migrations/run.js';
import { runMigration, createMigrationContext } from '../../scripts/migrations/_framework.js';
import * as ReconciliationService from '../../src/services/reconciliation.service.js';
import { decryptField } from '../../src/utils/crypto.js';

describe('T3.8 Database Migrations M-00..M-14 on Seeded v1 Fixture (TC-MIG-01..14)', () => {
  let tmpReports;

  before(async () => {
    await startDb();
  });

  after(async () => {
    if (tmpReports) fs.rmSync(tmpReports, { recursive: true, force: true });
    await stopDb();
  });

  beforeEach(async () => {
    tmpReports = fs.mkdtempSync(path.join(os.tmpdir(), 'escrowx-mig-'));
    await resetDb();
    // Ensure legacy collections clean between runs
    const cols = (await mongoose.connection.db.listCollections().toArray()).map((c) => c.name);
    for (const c of ['transactions', 'legacy_transactions', 'migrations']) {
      if (cols.includes(c)) await mongoose.connection.db.collection(c).drop().catch(() => {});
    }
  });

  it('TC-MIG-01..14: dry-run, apply, verify, idempotent re-run, and M-14 contract step succeed cleanly', async () => {
    process.env.FINANCIAL_MAINTENANCE = 'true';
    try {
      const db = mongoose.connection.db;
      const sellerId = new mongoose.Types.ObjectId();
      const buyerId = new mongoose.Types.ObjectId();
      const prod1Id = new mongoose.Types.ObjectId();
      const prodBadId = new mongoose.Types.ObjectId();
      const ordFundedId = new mongoose.Types.ObjectId();
      const ordReleasedId = new mongoose.Types.ObjectId();
      const chatId = new mongoose.Types.ObjectId();

      // Seed v1 documents directly via native Mongo driver
      await db.collection('users').insertMany([
        {
          _id: sellerId,
          name: 'V1 Seller',
          email: 'v1seller@example.com',
          password: 'hash',
          role: 'seller',
          wallet: { balance: 1960, currency: 'INR' },
          refreshTokens: ['plaintext_legacy_tok'],
          otp: { code: '123456' },
        },
        {
          _id: buyerId,
          name: 'V1 Buyer',
          email: 'v1buyer@example.com',
          password: 'hash',
          role: 'buyer',
          wallet: { balance: 500, currency: 'INR' },
          refreshTokens: ['plaintext_buyer_tok'],
        },
      ]);

      await db.collection('products').insertMany([
        {
          _id: prod1Id,
          seller: sellerId,
          title: 'Legacy Phone',
          description: 'Good condition phone',
          price: 199.99,
          category: 'Electronics',
          status: 'active',
        },
        {
          _id: prodBadId,
          seller: sellerId,
          title: 'Subpaise Anomaly',
          description: 'Odd fraction pricing',
          price: 10.125,
          category: 'Electronics',
          status: 'active',
        },
      ]);

      await db.collection('orders').insertMany([
        {
          _id: ordFundedId,
          buyer: buyerId,
          seller: sellerId,
          product: prod1Id,
          amount: 1000,
          platformFee: 20,
          sellerAmount: 980,
          escrowStatus: 'funded',
          escrowHeldAt: new Date('2026-11-01T00:00:00Z'),
          payment: {
            razorpayOrderId: 'order_v1_1',
            razorpayPaymentId: 'pay_v1_1',
            status: 'paid',
          },
          createdAt: new Date('2026-11-01T00:00:00Z'),
          updatedAt: new Date('2026-11-01T00:00:00Z'),
        },
        {
          _id: ordReleasedId,
          buyer: buyerId,
          seller: sellerId,
          product: prod1Id,
          amount: 2000,
          platformFee: 40,
          sellerAmount: 1960,
          escrowStatus: 'released',
          fundsReleasedAt: new Date('2026-11-05T00:00:00Z'),
          payment: {
            razorpayOrderId: 'order_v1_2',
            razorpayPaymentId: 'pay_v1_2',
            status: 'paid',
          },
          createdAt: new Date('2026-11-02T00:00:00Z'),
          updatedAt: new Date('2026-11-05T00:00:00Z'),
        },
      ]);

      await db.collection('transactions').insertMany([
        { user: sellerId, type: 'escrow_release', amount: 1960, status: 'completed', createdAt: new Date() },
        { user: buyerId, type: 'buyer_refund', amount: 500, status: 'completed', createdAt: new Date() },
      ]);

      await db.collection('payouts').insertOne({
        payoutId: 'PO_V1_1',
        seller: sellerId,
        amount: 200,
        status: 'completed',
        bankAccount: {
          accountHolderName: 'V1 Seller',
          accountNumber: '123456789012',
          ifscCode: 'hdfc0001234',
        },
        createdAt: new Date(),
      });

      await db.collection('disputes').insertOne({
        order: ordFundedId,
        raisedBy: buyerId,
        against: sellerId,
        reason: 'Product Damaged in Transit',
        description: 'Box arrived crushed.',
        aiRiskScore: 65,
        status: 'resolved_buyer',
        createdAt: new Date(),
      });

      await db.collection('chats').insertOne({
        _id: chatId,
        participants: [buyerId, sellerId],
        messages: [
          {
            _id: new mongoose.Types.ObjectId(),
            sender: buyerId,
            content: 'Hello from v1 chat',
            type: 'text',
            createdAt: new Date(),
          },
        ],
        createdAt: new Date(),
      });

      // Verify dependency enforcement blocks M-02 before M-01
      const ctx = await createMigrationContext({ mongoose, reportsDir: tmpReports });
      await assert.rejects(
        () => runMigration(ALL_MIGRATIONS.find((m) => m.id === 'M-02'), 'apply', ctx),
        /cannot run before dependency/i
      );

      // Dry-run across cutover migrations leaves zero mutations
      await runAllMigrations({ mode: 'dryRun', reportsDir: tmpReports });
      assert.equal(await db.collection('products').countDocuments({ priceInPaise: { $exists: true } }), 0);

      // Apply + verify step by step (M-00 through M-13) respecting verified dependencies
      const backupPath = path.join(tmpReports, 'backup.archive');
      fs.writeFileSync(backupPath, 'mongodump-archive-placeholder');
      const cutoverCtx = await createMigrationContext({
        mongoose,
        reportsDir: tmpReports,
        // soakDays 0: the test cannot wait 7 days between cutover and cleanup.
        options: { acceptSubpaise: false, backupPath, soakDays: 0 },
      });
      for (const mig of ALL_MIGRATIONS.filter((m) => m.id !== 'M-14')) {
        await runMigration(mig, 'apply', cutoverCtx);
        const ver = await runMigration(mig, 'verify', cutoverCtx);
        assert.equal(ver.ok, true, `Verification failed for ${mig.id}: ${JSON.stringify(ver.failures)}`);
      }

      // Check transformed artifacts
      const migratedProd = await db.collection('products').findOne({ _id: prod1Id });
      assert.equal(migratedProd.priceInPaise, 19999);
      const badProd = await db.collection('products').findOne({ _id: prodBadId });
      assert.equal(badProd.status, 'paused'); // Flagged anomaly paused cleanly

      const migratedPayout = await db.collection('payouts').findOne({ payoutId: 'PO_V1_1' });
      assert.equal(migratedPayout.bankAccount.accountNumber, undefined);
      assert.equal(decryptField(migratedPayout.bankAccount.accountNumberEnc), '123456789012');

      const recon = await ReconciliationService.runReconciliation();
      assert.equal(recon.ok, true, `Reconciliation mismatch after M-08: ${JSON.stringify(recon.checks.filter((c) => !c.ok))}`);

      // Idempotent second apply preserves journal counts & reconciliation
      const entriesBefore = await db.collection('journalentries').countDocuments();
      await runMigration(ALL_MIGRATIONS.find((m) => m.id === 'M-08'), 'apply', cutoverCtx);
      assert.equal(await db.collection('journalentries').countDocuments(), entriesBefore);

      // M-14 contract cleanup
      const m14 = ALL_MIGRATIONS.find((m) => m.id === 'M-14');
      await runMigration(m14, 'apply', cutoverCtx);
      const m14Ver = await runMigration(m14, 'verify', cutoverCtx);
      assert.equal(m14Ver.ok, true);
    } finally {
      delete process.env.FINANCIAL_MAINTENANCE;
    }
  });
});
