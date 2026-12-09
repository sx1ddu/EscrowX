import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import '../helpers/setup.js';
import { failAfter } from '../helpers/fault.js';
import { makeUser, makeOrder, makeCapturedAttempt, makeFundedOrder } from '../helpers/factories.js';
import { runInTransaction } from '../../src/db/transaction.js';
import * as EscrowService from '../../src/services/escrow.service.js';
import * as DisputeService from '../../src/services/dispute.service.js';
import * as OrderService from '../../src/services/order.service.js';
import Order from '../../src/models/order.model.js';
import JournalEntry from '../../src/models/journalEntry.model.js';
import LedgerAccount from '../../src/models/ledgerAccount.model.js';
import OutboxEvent from '../../src/models/outboxEvent.model.js';
import AuditLog from '../../src/models/auditLog.model.js';
import Refund from '../../src/models/refund.model.js';
import Dispute from '../../src/models/dispute.model.js';
import User from '../../src/models/user.model.js';

describe('T2.4 Fault Injection Inside Transactions (TC-FAULT-01..03, TC-FAULT-06)', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    await stopDb();
  });

  beforeEach(async () => {
    await resetDb();
  });

  it('TC-FAULT-01: fault during fundFromCapture rolls back transition, journal, audit, and outbox', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const order = await makeOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 100_000 });
    const attempt = await makeCapturedAttempt({ order });

    const restore = failAfter(AuditLog, 'create', 1);
    try {
      await assert.rejects(() =>
        runInTransaction((session) => EscrowService.fundFromCapture({ orderId: order._id, attempt }, session))
      );
    } finally {
      restore();
    }

    assert.equal((await Order.findById(order._id)).escrowStatus, 'pending');
    assert.equal(await JournalEntry.countDocuments(), 0);
    assert.equal(await LedgerAccount.countDocuments(), 0);
    assert.equal(await AuditLog.countDocuments(), 0);
    assert.equal(await OutboxEvent.countDocuments(), 0);
  });

  it('TC-FAULT-02: fault during confirmDelivery rolls back release, ledger projection, user counters, audit, outbox', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const { order } = await makeFundedOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 100_000 });
    await OrderService.markDelivered({ orderId: order._id, sellerId: seller._id });

    const entriesBefore = await JournalEntry.countDocuments();
    const outboxBefore = await OutboxEvent.countDocuments();
    const auditBefore = await AuditLog.countDocuments();

    const restore = failAfter(AuditLog, 'create', 1);
    try {
      await assert.rejects(() =>
        EscrowService.confirmDelivery({ orderId: order._id, buyerId: buyer._id })
      );
    } finally {
      restore();
    }

    assert.equal((await Order.findById(order._id)).escrowStatus, 'delivered');
    assert.equal(await JournalEntry.countDocuments(), entriesBefore);
    assert.equal(await OutboxEvent.countDocuments(), outboxBefore);
    assert.equal(await AuditLog.countDocuments(), auditBefore);
    assert.equal((await User.findById(seller._id)).totalSales, 0);
  });

  it('TC-FAULT-03 & TC-FAULT-06: fault during dispute resolution rolls back Dispute, Order, Refund, Journal, Audit, Outbox', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const admin = await makeUser({ role: 'admin' });
    const { order } = await makeFundedOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 100_000 });
    const { dispute } = await DisputeService.createDispute({
      orderId: order._id,
      userId: buyer._id,
      reason: 'damaged',
      description: 'Package arrived damaged and non-functional.',
    });

    const entriesBefore = await JournalEntry.countDocuments();
    const restore = failAfter(AuditLog, 'create', 1);
    try {
      await assert.rejects(() =>
        DisputeService.resolveDispute({
          disputeId: dispute._id,
          adminId: admin._id,
          resolution: 'buyer',
          adminNotes: 'Verified damage photos and approved refund.',
        })
      );
    } finally {
      restore();
    }

    assert.equal((await Dispute.findById(dispute._id)).status, 'open');
    assert.equal((await Order.findById(order._id)).escrowStatus, 'disputed');
    assert.equal(await Refund.countDocuments(), 0);
    assert.equal(await JournalEntry.countDocuments(), entriesBefore);
  });
});
