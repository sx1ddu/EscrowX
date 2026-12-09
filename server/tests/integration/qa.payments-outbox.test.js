/**
 * Regression tests for defects found in the QA pass (QA-03, 04, 05, 06, 07, 08, 11).
 * Each test reproduces the original failure mode and asserts the fixed behaviour.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeOrder, makeFundedOrder, makeProduct } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import { createFakeRazorpay } from '../helpers/fakeRazorpay.js';
import { createFakeQueueAdapter } from '../helpers/fakeQueue.js';
import * as gateway from '../../src/services/razorpayGateway.js';
import { setQueueAdapter, enqueue, QueueUnavailableError } from '../../src/jobs/queue.js';
import { dispatchBatch } from '../../src/jobs/outboxDispatcher.js';
import { runInTransaction } from '../../src/db/transaction.js';
import { enqueueOutbox } from '../../src/services/outbox.service.js';
import LedgerService from '../../src/services/ledger.service.js';
import { ACCOUNTS } from '../../src/services/ledgerAccounts.js';
import * as PaymentService from '../../src/services/payment.service.js';
import * as RefundService from '../../src/services/refund.service.js';
import * as EscrowService from '../../src/services/escrow.service.js';
import * as WebhookService from '../../src/services/webhook.service.js';
import Order from '../../src/models/order.model.js';
import PaymentAttempt from '../../src/models/paymentAttempt.model.js';
import Refund from '../../src/models/refund.model.js';
import OutboxEvent from '../../src/models/outboxEvent.model.js';
import JournalEntry from '../../src/models/journalEntry.model.js';
import Payout from '../../src/models/payout.model.js';

describe('QA regressions: payments, outbox, refunds, maintenance', () => {
  let rzp;

  before(async () => {
    await startDb();
  });

  after(async () => {
    gateway.setRazorpayGateway(null);
    setQueueAdapter(null);
    await stopDb();
  });

  beforeEach(async () => {
    rzp = createFakeRazorpay();
    gateway.setRazorpayGateway(rzp);
    setQueueAdapter(null); // Redis is not connected in tests: no queue available
    delete process.env.FINANCIAL_MAINTENANCE;
    delete process.env.RAZORPAY_AUTO_CAPTURE;
    await resetDb();
  });

  it('QA-05: a duplicate outbox dedupeKey inside a transaction commits immediately instead of a 120 s retry storm', async () => {
    const started = Date.now();
    await runInTransaction((session) =>
      enqueueOutbox([{ type: 'ADMIN_ALERT', payload: { kind: 'X' }, dedupeKey: 'same-key' }], session)
    );
    const second = await runInTransaction(async (session) => {
      const inserted = await enqueueOutbox(
        [
          { type: 'ADMIN_ALERT', payload: { kind: 'X' }, dedupeKey: 'same-key' },
          { type: 'ADMIN_ALERT', payload: { kind: 'Y' }, dedupeKey: 'other-key' },
          { type: 'ADMIN_ALERT', payload: { kind: 'Y' }, dedupeKey: 'other-key' },
        ],
        session
      );
      return inserted.length;
    });
    assert.equal(second, 1, 'only the new, distinct event is inserted');
    assert.equal(await OutboxEvent.countDocuments(), 2);
    assert.ok(Date.now() - started < 5_000, 'no transaction retry loop');
  });

  it('QA-05: a duplicate journal idempotency key can be handled inside the same transaction', async () => {
    const entry = {
      idempotencyKey: 'test:dup-entry',
      eventType: 'ADJUSTMENT',
      currency: 'INR',
      postings: [
        { accountKey: ACCOUNTS.PLATFORM_CASH, side: 'debit', amountInPaise: 100 },
        { accountKey: ACCOUNTS.OPENING_BALANCE, side: 'credit', amountInPaise: 100 },
      ],
      actor: { kind: 'system', job: 'test' },
    };
    await runInTransaction((session) => LedgerService.postJournalEntry(entry, session));
    const started = Date.now();
    const outcome = await runInTransaction(async (session) => {
      try {
        await LedgerService.postJournalEntry(entry, session);
        return 'posted';
      } catch (err) {
        assert.equal(err.code, 'DUPLICATE_REQUEST');
      }
      // The transaction is still usable after the duplicate was detected.
      await enqueueOutbox([{ type: 'ADMIN_ALERT', payload: { kind: 'after-dup' } }], session);
      return 'continued';
    });
    assert.equal(outcome, 'continued');
    assert.ok(Date.now() - started < 5_000);
    assert.equal(await JournalEntry.countDocuments({ idempotencyKey: 'test:dup-entry' }), 1);
  });

  it('QA-03: enqueue() throws when Redis is down instead of pretending the job was scheduled', async () => {
    await assert.rejects(() => enqueue('refunds', { refundId: 'x' }), QueueUnavailableError);
  });

  it('QA-03: REFUND_REQUESTED is processed inline when Redis is down, and only then marked done', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const { order } = await makeFundedOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 40_000 });
    await Order.updateOne({ _id: order._id }, { $set: { shipByAt: new Date(Date.now() - 60_000) } });
    const { refund } = await EscrowService.refundUnshipped({ orderId: order._id, buyerId: buyer._id });

    await dispatchBatch({ batch: 20 });

    const ev = await OutboxEvent.findOne({ type: 'REFUND_REQUESTED' }).lean();
    assert.equal(ev.status, 'done');
    assert.equal(rzp.calls.filter((c) => c.method === 'createRefund').length, 1);
    assert.equal((await Refund.findById(refund._id)).status, 'processing');
  });

  it('QA-03: when the queue add fails the outbox event stays pending for retry', async () => {
    const adapter = createFakeQueueAdapter();
    adapter.enqueue = async () => {
      throw new Error('Redis connection lost during add');
    };
    setQueueAdapter(adapter);
    await runInTransaction((session) =>
      enqueueOutbox([{ type: 'REFUND_REQUESTED', payload: { refundId: new mongoose.Types.ObjectId().toString() } }], session)
    );
    const res = await dispatchBatch({ batch: 5 });
    assert.equal(res.failed, 1);
    const ev = await OutboxEvent.findOne({ type: 'REFUND_REQUESTED' }).lean();
    assert.equal(ev.status, 'pending');
    assert.match(ev.lastError, /Redis connection lost/);
  });

  it('QA-04: manual-capture mode captures an authorized payment and funds the order', async () => {
    process.env.RAZORPAY_AUTO_CAPTURE = 'false';
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const order = await makeOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 25_000, reservedUntil: new Date(Date.now() + 600_000) });
    const created = await PaymentService.createPaymentAttempt({ orderId: String(order._id), buyerId: String(buyer._id) });
    const payment = rzp.simulateCapture(created.razorpayOrderId, { status: 'authorized' });

    const verify = await PaymentService.verifyCheckoutPayment({
      razorpayOrderId: created.razorpayOrderId,
      razorpayPaymentId: payment.id,
      signature: rzp.signCheckout({ razorpay_order_id: created.razorpayOrderId, razorpay_payment_id: payment.id }),
      buyerId: String(buyer._id),
    });
    assert.equal(verify.status, 'awaiting_capture');

    // The same authorization also arrives by webhook: no duplicate CAPTURE_PAYMENT, no hang.
    const raw = Buffer.from(JSON.stringify({ event: 'payment.authorized', payload: { payment: { entity: { ...payment } } }, created_at: 1 }));
    const recv = await WebhookService.receiveWebhook({ rawBody: raw, signature: rzp.signWebhook(raw), eventIdHeader: 'evt_auth_1' });
    await WebhookService.processEvent(recv.eventId);
    assert.equal(await OutboxEvent.countDocuments({ type: 'CAPTURE_PAYMENT' }), 1);

    await dispatchBatch({ batch: 20 });

    assert.equal(rzp.calls.filter((c) => c.method === 'capturePayment').length, 1);
    const funded = await Order.findById(order._id).lean();
    assert.equal(funded.escrowStatus, 'funded');
    const attempt = await PaymentAttempt.findById(created.attemptId).lean();
    assert.equal(attempt.status, 'captured');
    assert.equal(attempt.captureSource, 'capture_job');
    assert.equal(await JournalEntry.countDocuments({ eventType: 'FUND', 'refs.orderId': order._id }), 1);
  });

  it('QA-04: an authorization for an order that already closed is not captured', async () => {
    process.env.RAZORPAY_AUTO_CAPTURE = 'false';
    const buyer = await makeUser({ role: 'buyer' });
    const order = await makeOrder({ buyer: buyer._id, amountInPaise: 25_000, reservedUntil: new Date(Date.now() + 600_000) });
    const created = await PaymentService.createPaymentAttempt({ orderId: String(order._id), buyerId: String(buyer._id) });
    const payment = rzp.simulateCapture(created.razorpayOrderId, { status: 'authorized' });
    await PaymentAttempt.updateOne({ _id: created.attemptId }, { $set: { status: 'authorized', razorpayPaymentId: payment.id } });
    await Order.updateOne({ _id: order._id }, { $set: { escrowStatus: 'cancelled' } });

    const res = await PaymentService.captureAuthorizedAttempts({});
    assert.equal(res.captured, 0);
    assert.equal(rzp.calls.filter((c) => c.method === 'capturePayment').length, 0);
    assert.equal((await PaymentAttempt.findById(created.attemptId)).status, 'cancelled');
  });

  it('QA-06: the real gateway rejects webhook and checkout signatures when secrets are missing', async () => {
    gateway.setRazorpayGateway(null);
    const savedWebhook = process.env.RAZORPAY_WEBHOOK_SECRET;
    const savedKey = process.env.RAZORPAY_KEY_SECRET;
    try {
      process.env.RAZORPAY_WEBHOOK_SECRET = '';
      process.env.RAZORPAY_KEY_SECRET = '';
      const crypto = await import('node:crypto');
      const body = Buffer.from('{"event":"payment.captured"}');
      const forged = crypto.createHmac('sha256', '').update(body).digest('hex');
      assert.equal(gateway.verifyWebhookSignature(body, forged), false);
      const forgedCheckout = crypto.createHmac('sha256', '').update('order_1|pay_1').digest('hex');
      assert.equal(
        gateway.verifyCheckoutSignature({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: forgedCheckout }),
        false
      );

      const res = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Razorpay-Signature', forged)
        .send(body.toString());
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'INVALID_WEBHOOK_SIGNATURE');
    } finally {
      process.env.RAZORPAY_WEBHOOK_SECRET = savedWebhook;
      process.env.RAZORPAY_KEY_SECRET = savedKey;
    }
  });

  it('QA-07: a refund being submitted to the gateway cannot be settled manually at the same time', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const admin = await makeUser({ role: 'admin' });
    const { order } = await makeFundedOrder({ buyer: buyer._id, amountInPaise: 30_000 });
    await Order.updateOne({ _id: order._id }, { $set: { shipByAt: new Date(Date.now() - 60_000) } });
    const { refund } = await EscrowService.refundUnshipped({ orderId: order._id, buyerId: buyer._id });

    // Simulate a worker that has claimed the refund and is talking to Razorpay.
    await Refund.updateOne({ _id: refund._id }, { $set: { lockedUntil: new Date(Date.now() + 60_000) } });
    const res = await authed(request(app).post(`/api/admin/refunds/${refund._id}/manual-settle`), admin).send({ reference: 'UTR123456' });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'REFUND_IN_FLIGHT');
    assert.equal((await Refund.findById(refund._id)).status, 'pending');
    assert.equal(await JournalEntry.countDocuments({ eventType: 'REFUND_SETTLED' }), 0);

    // Once the lock has expired and nothing was sent to the gateway, manual settlement works.
    await Refund.updateOne({ _id: refund._id }, { $set: { lockedUntil: null } });
    const ok = await authed(request(app).post(`/api/admin/refunds/${refund._id}/manual-settle`), admin).send({ reference: 'UTR123456' });
    assert.equal(ok.status, 200);
    assert.equal(await JournalEntry.countDocuments({ eventType: 'REFUND_SETTLED' }), 1);
  });

  it('QA-08: retrying a refund that failed at the gateway creates a new gateway refund', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const admin = await makeUser({ role: 'admin' });
    const { order } = await makeFundedOrder({ buyer: buyer._id, amountInPaise: 30_000 });
    await Order.updateOne({ _id: order._id }, { $set: { shipByAt: new Date(Date.now() - 60_000) } });
    const { refund } = await EscrowService.refundUnshipped({ orderId: order._id, buyerId: buyer._id });

    await RefundService.submitRefund(refund._id);
    const first = await Refund.findById(refund._id).lean();
    assert.equal(first.status, 'processing');
    // Razorpay reports the refund as failed.
    rzp.refundsById.get(first.razorpayRefundId).status = 'failed';
    await RefundService.markFailed({ razorpayRefundId: first.razorpayRefundId, reason: 'bank rejected' });

    await RefundService.retry({ refundId: String(refund._id), adminId: String(admin._id) });
    const res = await RefundService.submitRefund(refund._id);
    assert.equal(res.status, 'processing');
    const after = await Refund.findById(refund._id).lean();
    assert.notEqual(after.razorpayRefundId, first.razorpayRefundId, 'a fresh gateway refund is used');
    assert.equal(rzp.calls.filter((c) => c.method === 'createRefund').length, 2);

    rzp.refundsById.get(after.razorpayRefundId).status = 'processed';
    await RefundService.markProcessed({ razorpayRefundId: after.razorpayRefundId });
    assert.equal((await Refund.findById(refund._id)).status, 'processed');
  });

  it('QA-11: financial maintenance blocks every money-moving endpoint and pauses financial jobs', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const admin = await makeUser({ role: 'admin' });
    const product = await makeProduct({ seller: seller._id });
    const { order: funded } = await makeFundedOrder({ buyer: buyer._id, seller: seller._id });
    const payout = await Payout.create({
      payoutId: 'PO_TEST_MAINT',
      seller: seller._id,
      amountInPaise: 20_000,
      status: 'requested',
      bankAccount: { holderName: 'S', ifsc: 'HDFC0001234', accountNumberLast4: '1234', accountNumberEnc: { v: 1, iv: 'a', tag: 'b', ct: 'c' } },
      clientRequestKey: 'k-maint',
      requestHash: 'h',
    });

    process.env.FINANCIAL_MAINTENANCE = 'true';
    const calls = [
      authed(request(app).post('/api/orders'), buyer).send({ productId: String(product._id) }),
      authed(request(app).patch(`/api/orders/${funded._id}/mark-delivered`), seller).send({}),
      authed(request(app).post(`/api/orders/${funded._id}/seller-cancel`), seller).send({ reason: 'out of stock' }),
      authed(request(app).post('/api/disputes'), buyer).send({ orderId: String(funded._id), reason: 'Item not received', description: 'Nothing arrived yet, please check.' }),
      authed(request(app).post(`/api/admin/payouts/${payout._id}/approve`), admin).send(),
      authed(request(app).post(`/api/admin/refunds/${new mongoose.Types.ObjectId()}/retry`), admin).send(),
      authed(request(app).post('/api/admin/ledger/corrections'), admin).send({}),
    ];
    for (const res of await Promise.all(calls)) {
      assert.equal(res.status, 503, `${res.req.method} ${res.req.path} -> ${res.status}`);
      assert.equal(res.body.error.code, 'MAINTENANCE');
    }

    // Background work that moves money is paused too.
    await runInTransaction((session) =>
      enqueueOutbox([{ type: 'REFUND_REQUESTED', payload: { refundId: new mongoose.Types.ObjectId().toString() } }], session)
    );
    await dispatchBatch({ batch: 10 });
    assert.equal((await OutboxEvent.findOne({ type: 'REFUND_REQUESTED' })).status, 'pending');

    await Order.updateOne({ _id: funded._id }, { $set: { escrowStatus: 'delivered', autoReleaseAt: new Date(Date.now() - 1000) } });
    const rel = await EscrowService.releaseDueOrder({ orderId: String(funded._id) });
    assert.equal(rel.released, false);
    assert.equal(rel.reason, 'maintenance');

    delete process.env.FINANCIAL_MAINTENANCE;
    const relAfter = await EscrowService.releaseDueOrder({ orderId: String(funded._id) });
    assert.equal(relAfter.released, true);
  });

  it('QA-27: one failing order does not stop the auto-release sweeper batch', async () => {
    const seller = await makeUser({ role: 'seller' });
    const { order: good } = await makeFundedOrder({ seller: seller._id, amountInPaise: 10_000 });
    const { order: bad } = await makeFundedOrder({ seller: seller._id, amountInPaise: 10_000 });
    const past = new Date(Date.now() - 60_000);
    await Order.updateOne({ _id: good._id }, { $set: { escrowStatus: 'delivered', autoReleaseAt: past } });
    // Corrupt split: fee + seller share no longer equals the amount, so the
    // RELEASE journal entry is unbalanced and rejected for this order only.
    await Order.updateOne(
      { _id: bad._id },
      { $set: { escrowStatus: 'delivered', autoReleaseAt: new Date(past.getTime() - 1000), sellerAmountInPaise: 1 } }
    );

    const res = await EscrowService.releaseDueOrders({});
    assert.equal(res.checked, 2);
    assert.equal(res.released, 1);
    assert.equal(res.failed, 1);
    assert.equal((await Order.findById(good._id)).escrowStatus, 'released');
    assert.equal((await Order.findById(bad._id)).escrowStatus, 'delivered');
  });
});
