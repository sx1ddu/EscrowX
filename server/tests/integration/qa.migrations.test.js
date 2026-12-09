/**
 * Regression tests for migration-safety defects (QA-12, 13, 14, 16, 17).
 */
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
import { createFakeRazorpay } from '../helpers/fakeRazorpay.js';
import { setRazorpayGateway } from '../../src/services/razorpayGateway.js';
import { ProviderError } from '../../src/utils/errors.js';

const find = (id) => ALL_MIGRATIONS.find((m) => m.id === id);

async function seedV1({ sellerWallet = 1960, releasedSellerAmount = 1960, buyerWallet = 0 } = {}) {
  const db = mongoose.connection.db;
  const sellerId = new mongoose.Types.ObjectId();
  const buyerId = new mongoose.Types.ObjectId();
  const productId = new mongoose.Types.ObjectId();
  await db.collection('users').insertMany([
    { _id: sellerId, name: 'Seller', email: 's@example.com', role: 'seller', wallet: { balance: sellerWallet } },
    { _id: buyerId, name: 'Buyer', email: 'b@example.com', role: 'buyer', wallet: { balance: buyerWallet } },
  ]);
  await db.collection('products').insertOne({
    _id: productId, seller: sellerId, title: 'Phone', description: 'Legacy phone listing', price: 2000, category: 'Electronics', status: 'sold',
  });
  await db.collection('orders').insertOne({
    buyer: buyerId, seller: sellerId, product: productId,
    amount: releasedSellerAmount + 40, platformFee: 40, sellerAmount: releasedSellerAmount,
    escrowStatus: 'released',
    payment: { razorpayOrderId: 'order_v1_r', razorpayPaymentId: 'pay_v1_r', status: 'paid' },
    createdAt: new Date('2026-11-01T00:00:00Z'),
  });
  await db.collection('transactions').insertOne({
    user: sellerId, type: 'escrow_release', amount: releasedSellerAmount, status: 'completed', createdAt: new Date(),
  });
  return { sellerId, buyerId };
}

describe('QA regressions: migration safety', () => {
  let tmp;
  let backupPath;

  before(async () => {
    await startDb();
  });
  after(async () => {
    setRazorpayGateway(null);
    delete process.env.FINANCIAL_MAINTENANCE;
    await stopDb();
  });
  beforeEach(async () => {
    await resetDb();
    const cols = (await mongoose.connection.db.listCollections().toArray()).map((c) => c.name);
    for (const c of ['transactions', 'legacy_transactions', 'migrations']) {
      if (cols.includes(c)) await mongoose.connection.db.collection(c).drop().catch(() => {});
    }
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-mig-'));
    backupPath = path.join(tmp, 'backup.archive');
    fs.writeFileSync(backupPath, 'archive');
    process.env.FINANCIAL_MAINTENANCE = 'true';
    setRazorpayGateway(createFakeRazorpay());
  });

  it('QA-12: `apply` runs the whole cutover in one call (apply + verify per step)', async () => {
    await seedV1();
    const summary = await runAllMigrations({ mode: 'apply', reportsDir: tmp, options: { backupPath } });
    assert.equal(summary.ok, true, JSON.stringify(summary.results.filter((r) => !r.verify?.ok)));
    assert.equal(summary.results.length, 15);
    const verified = await mongoose.connection.db
      .collection('migrations')
      .countDocuments({ mode: 'apply', verified: true });
    assert.equal(verified, 15);
  });

  it('QA-12: apply refuses to start unless FINANCIAL_MAINTENANCE=true, and M-00 requires a backup', async () => {
    delete process.env.FINANCIAL_MAINTENANCE;
    await assert.rejects(() => runAllMigrations({ mode: 'apply', reportsDir: tmp, options: { backupPath } }), /FINANCIAL_MAINTENANCE/);
    process.env.FINANCIAL_MAINTENANCE = 'true';
    const ctx = await createMigrationContext({ mongoose, reportsDir: tmp });
    await assert.rejects(() => runMigration(find('M-00'), 'apply', ctx), /MISSING_BACKUP_PATH/);
  });

  it('QA-13: a v1 wallet balance larger than its cash evidence is not posted; the excess becomes a manual item', async () => {
    // Seller earned 1960 rupees from released orders, but the v1 wallet says 5000.
    const { sellerId } = await seedV1({ sellerWallet: 5000, releasedSellerAmount: 1960 });
    const summary = await runAllMigrations({ mode: 'apply', reportsDir: tmp, options: { backupPath } });
    assert.equal(summary.ok, true);

    const opening = await mongoose.connection.db
      .collection('journalentries')
      .findOne({ idempotencyKey: `opening:liability:seller_available:${sellerId}` });
    assert.equal(opening.totalInPaise, 196_000, 'only the evidenced 1960 rupees is posted');
    const item = summary.manualItems.find((m) => m.issue === 'UNBACKED_SELLER_BALANCE' && m.id === String(sellerId));
    assert.ok(item, 'unbacked excess reported for a human decision');
    assert.equal(item.observedValues.unbackedInPaise, 304_000);

    const md = fs.readFileSync(path.join(tmp, 'MANUAL_RECONCILIATION.md'), 'utf8');
    assert.match(md, /UNBACKED_SELLER_BALANCE/);
  });

  it('QA-13: an in-flight v1 order without a captured payment is not funded and stops the cutover at M-08', async () => {
    await seedV1();
    const db = mongoose.connection.db;
    const orphanOrder = await db.collection('orders').insertOne({
      buyer: new mongoose.Types.ObjectId(), seller: new mongoose.Types.ObjectId(), product: new mongoose.Types.ObjectId(),
      amount: 500, platformFee: 10, sellerAmount: 490, escrowStatus: 'funded', createdAt: new Date(),
    });
    const summary = await runAllMigrations({ mode: 'apply', reportsDir: tmp, options: { backupPath } });
    assert.equal(summary.ok, false);
    assert.equal(summary.stoppedAt, 'M-08');
    assert.equal(await db.collection('journalentries').countDocuments({ eventType: 'FUND', 'refs.orderId': orphanOrder.insertedId }), 0);
    assert.ok(summary.manualItems.some((m) => m.issue === 'MISSING_CAPTURE_EVIDENCE'));
    // Later migrations did not run.
    assert.equal(await db.collection('migrations').countDocuments({ id: 'M-09' }), 0);
  });

  it('QA-14: M-14 refuses to delete v1 fields when reconciliation fails, the soak period is not over, or no backup is given', async () => {
    await seedV1();
    const summary = await runAllMigrations({ mode: 'apply', reportsDir: tmp, options: { backupPath } });
    assert.equal(summary.ok, true);
    const db = mongoose.connection.db;

    const noBackup = await createMigrationContext({ mongoose, reportsDir: tmp, options: { soakDays: 0 } });
    await assert.rejects(() => runMigration(find('M-14'), 'apply', noBackup), /backup-path/);

    const soaking = await createMigrationContext({ mongoose, reportsDir: tmp, options: { backupPath } });
    await assert.rejects(() => runMigration(find('M-14'), 'apply', soaking), /less than 7 day/);

    // Break the ledger projection: reconciliation (R3) now fails.
    await db.collection('ledgeraccounts').updateOne({ projected: true }, { $inc: { balanceInPaise: 1 } });
    const ready = await createMigrationContext({ mongoose, reportsDir: tmp, options: { backupPath, soakDays: 0 } });
    await assert.rejects(() => runMigration(find('M-14'), 'apply', ready), /reconciliation failing \(R3/);
    assert.equal(await db.collection('users').countDocuments({ wallet: { $exists: true } }), 2, 'nothing was deleted');

    await db.collection('ledgeraccounts').updateOne({ projected: true }, { $inc: { balanceInPaise: -1 } });
    await runMigration(find('M-14'), 'apply', ready);
    assert.equal(await db.collection('users').countDocuments({ wallet: { $exists: true } }), 0);
  });

  it('QA-16: M-05b reports provider lookup failures and its verify fails instead of passing silently', async () => {
    const rzp = createFakeRazorpay();
    setRazorpayGateway(rzp);
    const db = mongoose.connection.db;
    await db.collection('orders').insertOne({
      buyer: new mongoose.Types.ObjectId(), seller: new mongoose.Types.ObjectId(), product: new mongoose.Types.ObjectId(),
      amountInPaise: 10_000, escrowStatus: 'cancelled',
      payment: { razorpayOrderId: 'order_unknown', razorpayPaymentId: 'pay_unknown' },
    });
    rzp.failNext('fetchPayment', { error: new ProviderError('gateway timeout', { retryable: true }) });
    const ctx = await createMigrationContext({ mongoose, reportsDir: tmp });
    const dry = await find('M-05b').dryRun(ctx);
    assert.equal(dry.anomalies.length, 1);
    assert.equal(dry.anomalies[0].code, 'PROVIDER_LOOKUP_FAILED');
    assert.ok(ctx.manualItems.some((m) => m.issue === 'PROVIDER_LOOKUP_FAILED'));
    rzp.failNext('fetchPayment', { error: new ProviderError('gateway timeout', { retryable: true }) });
    const ver = await find('M-05b').verify(await createMigrationContext({ mongoose, reportsDir: tmp }));
    assert.equal(ver.ok, false);
  });

  it('QA-17: re-running M-12 does not duplicate v1 chat messages that had no _id', async () => {
    const db = mongoose.connection.db;
    const chatId = new mongoose.Types.ObjectId();
    const a = new mongoose.Types.ObjectId();
    const b = new mongoose.Types.ObjectId();
    await db.collection('chats').insertOne({
      _id: chatId,
      participants: [a, b],
      messages: [
        { sender: a, content: 'first (no id)', createdAt: new Date() },
        { sender: b, content: 'second (no id)', createdAt: new Date() },
      ],
    });
    const ctx = await createMigrationContext({ mongoose, reportsDir: tmp });
    await find('M-12').apply(ctx);
    await find('M-12').apply(ctx);
    assert.equal(await db.collection('messages').countDocuments({ chat: chatId }), 2);
    const ver = await find('M-12').verify(ctx);
    assert.equal(ver.ok, true);
  });
});
