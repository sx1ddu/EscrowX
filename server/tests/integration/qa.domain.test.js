/**
 * Regression tests for catalog, reconciliation, notification and auth defects
 * (QA-15, 19, 20, 21, 22, 23, 26).
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeProduct, makeFundedOrder } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import { createFakeRazorpay } from '../helpers/fakeRazorpay.js';
import { setRazorpayGateway } from '../../src/services/razorpayGateway.js';
import { runInTransaction } from '../../src/db/transaction.js';
import { enqueueOutbox } from '../../src/services/outbox.service.js';
import { dispatchBatch } from '../../src/jobs/outboxDispatcher.js';
import { setNotificationOverrides } from '../../src/services/notification.service.js';
import * as ReconciliationService from '../../src/services/reconciliation.service.js';
import * as RefundService from '../../src/services/refund.service.js';
import * as EscrowService from '../../src/services/escrow.service.js';
import { writeAudit } from '../../src/services/audit.service.js';
import Product from '../../src/models/product.model.js';
import Order from '../../src/models/order.model.js';
import Refund from '../../src/models/refund.model.js';
import OutboxEvent from '../../src/models/outboxEvent.model.js';

describe('QA regressions: catalog, reconciliation, notifications, auth', () => {
  let rzp;

  before(async () => {
    await startDb();
  });
  after(async () => {
    setRazorpayGateway(null);
    setNotificationOverrides({});
    await stopDb();
  });
  beforeEach(async () => {
    rzp = createFakeRazorpay();
    setRazorpayGateway(rzp);
    setNotificationOverrides({});
    await resetDb();
  });

  it('QA-20: a sold listing cannot be relisted by its seller', async () => {
    const seller = await makeUser({ role: 'seller' });
    const { order } = await makeFundedOrder({ seller: seller._id });
    await Order.updateOne({ _id: order._id }, { $set: { escrowStatus: 'released' } });
    assert.equal((await Product.findById(order.product)).status, 'sold');

    const res = await authed(request(app).patch(`/api/products/${order.product}/status`), seller).send({ status: 'active' });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'PRODUCT_UNAVAILABLE');
    assert.equal((await Product.findById(order.product)).status, 'sold');
  });

  it('QA-21: a public seller storefront shows only active listings; the owner sees all of theirs', async () => {
    const seller = await makeUser({ role: 'seller' });
    const stranger = await makeUser({ role: 'buyer' });
    await makeProduct({ seller: seller._id, status: 'active' });
    await makeProduct({ seller: seller._id, status: 'paused' });

    const pub = await authed(request(app).get('/api/products').query({ seller: String(seller._id), status: 'paused' }), stranger);
    assert.equal(pub.status, 200);
    assert.equal(pub.body.data.products.length, 1);
    assert.equal(pub.body.data.products[0].status, 'active');

    const own = await authed(request(app).get('/api/products').query({ seller: 'me' }), seller);
    assert.equal(own.body.data.products.length, 2);
  });

  it('QA-15: R5 flags a refund that is owed but never got its liability posted', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    await runInTransaction((session) =>
      RefundService.createIntent(
        { buyerId: buyer._id, razorpayPaymentId: 'pay_x', amountInPaise: 5_000, reason: 'orphan_capture', idempotencyKey: 'orphan_refund:pay_x' },
        session
      )
    );
    const report = await ReconciliationService.runReconciliation({ checks: ['R5'] });
    assert.equal(report.ok, false);
    const r5 = report.checks[0];
    assert.ok(r5.mismatches.some((m) => m.reason === 'NO_LIABILITY_POSTED'));
  });

  it('QA-15: R8 compares captured payments and refunds with the gateway and flags differences', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const { order, attempt } = await makeFundedOrder({ buyer: buyer._id, amountInPaise: 40_000 });
    // The fake gateway knows this payment, with the right amount.
    rzp.payments.set(attempt.razorpayPaymentId, { id: attempt.razorpayPaymentId, status: 'captured', amount: 40_000, currency: 'INR' });
    let r8 = (await ReconciliationService.runReconciliation({ checks: ['R8'] })).checks[0];
    assert.equal(r8.ok, true, JSON.stringify(r8));
    assert.equal(r8.checked.payments, 1);

    // Our refund says processed, Razorpay says it failed.
    await Order.updateOne({ _id: order._id }, { $set: { shipByAt: new Date(Date.now() - 60_000) } });
    const { refund } = await EscrowService.refundUnshipped({ orderId: order._id, buyerId: buyer._id });
    await RefundService.submitRefund(refund._id);
    const submitted = await Refund.findById(refund._id).lean();
    await RefundService.markProcessed({ razorpayRefundId: submitted.razorpayRefundId });
    rzp.refundsById.get(submitted.razorpayRefundId).status = 'failed';

    r8 = (await ReconciliationService.runReconciliation({ checks: ['R8'] })).checks[0];
    assert.equal(r8.ok, false);
    assert.ok(r8.mismatches.some((m) => m.refundId === String(refund._id) && m.provider === 'failed'));

    // Without gateway credentials the check reports skipped rather than ok-by-default.
    setRazorpayGateway(null);
    const savedId = process.env.RAZORPAY_KEY_ID;
    process.env.RAZORPAY_KEY_ID = '';
    try {
      r8 = (await ReconciliationService.runReconciliation({ checks: ['R8'] })).checks[0];
      assert.equal(r8.skipped, true);
    } finally {
      process.env.RAZORPAY_KEY_ID = savedId;
    }
  });

  it('QA-22: an outbox EMAIL that fails to send stays pending for retry', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    setNotificationOverrides({
      sendEmail: async (_msg, opts) => {
        assert.equal(opts?.throwOnError, true);
        throw new Error('SMTP 421 try again later');
      },
    });
    await runInTransaction((session) =>
      enqueueOutbox([{ type: 'EMAIL', payload: { toUserId: String(buyer._id), template: 'refundProcessed', data: { amountInPaise: 100 } } }], session)
    );
    const res = await dispatchBatch({ batch: 5 });
    assert.equal(res.failed, 1);
    const ev = await OutboxEvent.findOne({ type: 'EMAIL' }).lean();
    assert.equal(ev.status, 'pending');
    assert.match(ev.lastError, /SMTP 421/);
  });

  it('QA-19: a standalone worker leaves socket-bound events for the API process', async () => {
    const seen = [];
    setNotificationOverrides({ notifyUser: (userId, event) => seen.push(event) });
    await runInTransaction((session) =>
      enqueueOutbox(
        [
          { type: 'NOTIFY', payload: { userIds: ['u1'], event: 'ORDER_FUNDED', data: {} } },
          { type: 'INVALIDATE_PRODUCT_CACHE', payload: {} },
        ],
        session
      )
    );
    const workerRun = await dispatchBatch({ batch: 10, excludeTypes: ['NOTIFY', 'ADMIN_ALERT'] });
    assert.equal(workerRun.processed, 1);
    assert.equal((await OutboxEvent.findOne({ type: 'NOTIFY' })).status, 'pending');

    const apiRun = await dispatchBatch({ batch: 10, types: ['NOTIFY', 'ADMIN_ALERT'] });
    assert.equal(apiRun.processed, 1);
    assert.deepEqual(seen, ['ORDER_FUNDED']);
  });

  it('QA-23: OAuth start answers 503 when the provider is not configured, and callback failures redirect to the SPA', async () => {
    const saved = { id: process.env.GITHUB_CLIENT_ID, secret: process.env.GITHUB_CLIENT_SECRET };
    process.env.GITHUB_CLIENT_ID = '';
    process.env.GITHUB_CLIENT_SECRET = '';
    try {
      const start = await request(app).get('/api/auth/github');
      assert.equal(start.status, 503);
      assert.equal(start.body.error.code, 'OAUTH_NOT_CONFIGURED');

      const cb = await request(app).get('/api/auth/github/callback?code=abc');
      assert.equal(cb.status, 302);
      assert.match(cb.headers.location, /\/auth\/callback\?error=OAUTH_NOT_CONFIGURED$/);
    } finally {
      process.env.GITHUB_CLIENT_ID = saved.id;
      process.env.GITHUB_CLIENT_SECRET = saved.secret;
    }
  });

  it('QA-26: the admin audit log can be filtered by actor', async () => {
    const admin = await makeUser({ role: 'admin' });
    const a = await makeUser({ role: 'buyer' });
    const b = await makeUser({ role: 'buyer' });
    await runInTransaction(async (session) => {
      await writeAudit({ action: 'X', actor: { kind: 'user', userId: String(a._id) }, target: { type: 'user', id: 'a' } }, session);
      await writeAudit({ action: 'X', actor: { kind: 'user', userId: String(b._id) }, target: { type: 'user', id: 'b' } }, session);
    });
    const res = await authed(request(app).get('/api/admin/audit-logs').query({ actorId: String(a._id) }), admin);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.items.length, 1);
    assert.equal(String(res.body.data.items[0].actor.userId), String(a._id));
  });

  it('QA-36: oversized JSON bodies are rejected with 413 and a clean error body', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(2 * 1024 * 1024) }));
    assert.equal(res.status, 413);
    assert.equal(res.body.success, false);
    assert.equal(res.body.stack, undefined);
  });
});
