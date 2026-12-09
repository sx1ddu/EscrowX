import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { failAfter } from '../helpers/fault.js';
import { makeUser, makeFundedOrder } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import { createFakeRazorpay } from '../helpers/fakeRazorpay.js';
import { setRazorpayGateway } from '../../src/services/razorpayGateway.js';
import { runInTransaction } from '../../src/db/transaction.js';
import * as RefundService from '../../src/services/refund.service.js';
import * as EscrowService from '../../src/services/escrow.service.js';
import Refund from '../../src/models/refund.model.js';
import JournalEntry from '../../src/models/journalEntry.model.js';
import OutboxEvent from '../../src/models/outboxEvent.model.js';
import Order from '../../src/models/order.model.js';

describe('T3.4 Refund Lifecycle & Recovery (TC-REF-01..07)', () => {
  let rzp;

  before(async () => {
    await startDb();
  });

  after(async () => {
    setRazorpayGateway(null);
    await stopDb();
  });

  beforeEach(async () => {
    rzp = createFakeRazorpay();
    setRazorpayGateway(rzp);
    await resetDb();
  });

  it('TC-REF-01 & TC-REF-02: lookup-before-create prevents duplicate Razorpay refund after crash and markProcessed settles REFUND_SETTLED', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const { order } = await makeFundedOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 100_000 });
    await Order.updateOne({ _id: order._id }, { $set: { shipByAt: new Date(Date.now() - 60_000) } });

    const { refund } = await EscrowService.refundUnshipped({ orderId: order._id, buyerId: buyer._id });

    // Crash after createRefund on provider (transient DB write error)
    const restore = failAfter(Refund, 'findOneAndUpdate', 2, () =>
      Object.assign(new Error('Crash after gateway call'), { retryable: true })
    );
    let first;
    try {
      first = await RefundService.submitRefund(refund._id, { now: new Date() });
    } finally {
      restore();
    }
    assert.equal(first.status, 'retry_scheduled');
    assert.equal(rzp.calls.filter((c) => c.method === 'createRefund').length, 1);
    assert.equal((await Refund.findById(refund._id)).status, 'pending');

    // Re-run after backoff finds existing provider refund via listRefunds without calling createRefund again
    const second = await RefundService.submitRefund(refund._id, {
      now: new Date(Date.now() + 120_000),
    });
    assert.equal(second.status, 'processing');
    assert.equal(rzp.calls.filter((c) => c.method === 'createRefund').length, 1);

    const updatedRef = await Refund.findById(refund._id);
    const settled = await RefundService.markProcessed({ razorpayRefundId: updatedRef.razorpayRefundId });
    assert.equal(settled.refund.status, 'processed');
    assert.equal(await JournalEntry.countDocuments({ eventType: 'REFUND_SETTLED', 'refs.refundId': refund._id }), 1);
  });

  it('TC-REF-03..07: handles non-retryable failure -> retry/manual-settle, polling fallback, and skips legacy_wallet_credit', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const admin = await makeUser({ role: 'admin' });
    const seller = await makeUser({ role: 'seller' });

    const { order: o1 } = await makeFundedOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 50_000 });
    await Order.updateOne({ _id: o1._id }, { $set: { shipByAt: new Date(Date.now() - 60_000) } });
    const { refund: r1 } = await EscrowService.refundUnshipped({ orderId: o1._id, buyerId: buyer._id });

    // TC-REF-03 non-retryable gateway error
    rzp.failNext('createRefund', { retryable: false, statusCode: 400, message: 'Bad bank response' });
    const failRes = await RefundService.submitRefund(r1._id);
    assert.equal(failRes.status, 'failed');
    assert.equal(await OutboxEvent.countDocuments({ type: 'ADMIN_ALERT' }), 1);

    // TC-REF-04 & TC-REF-05 admin retry and manual settle
    const retryRes = await authed(request(app).post(`/api/admin/refunds/${r1._id}/retry`).send({}), admin);
    assert.equal(retryRes.status, 200);
    assert.equal((await Refund.findById(r1._id)).status, 'pending');

    const manualRes = await authed(
      request(app)
        .post(`/api/admin/refunds/${r1._id}/manual-settle`)
        .send({ reference: 'NEFT99887766', note: 'Bank transfer cleared' }),
      admin
    );
    assert.equal(manualRes.status, 200);
    assert.equal((await Refund.findById(r1._id)).status, 'manual_settled');

    // TC-REF-06 polling fallback for processing > 30 min
    const { order: o2 } = await makeFundedOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 60_000 });
    await Order.updateOne({ _id: o2._id }, { $set: { shipByAt: new Date(Date.now() - 60_000) } });
    const { refund: r2 } = await EscrowService.refundUnshipped({ orderId: o2._id, buyerId: buyer._id });
    const sub2 = await RefundService.submitRefund(r2._id);
    const provRef = rzp.refundsById.get(sub2.razorpayRefundId);
    provRef.status = 'processed';
    await Refund.updateOne({ _id: r2._id }, { $set: { submittedAt: new Date(Date.now() - 45 * 60_000) } });

    const pollRes = await RefundService.reconcileProcessingRefunds({ now: new Date() });
    assert.equal(pollRes.settled, 1);
    assert.equal((await Refund.findById(r2._id)).status, 'processed');

    // TC-REF-07 legacy_wallet_credit never auto-submitted
    const legacyRef = await runInTransaction((session) =>
      RefundService.createIntent(
        {
          buyerId: buyer._id,
          razorpayPaymentId: 'legacy_credit_1',
          amountInPaise: 10_000,
          reason: 'legacy_wallet_credit',
          idempotencyKey: 'legacy:credit:1',
        },
        session
      )
    );
    const skipRes = await RefundService.submitRefund(legacyRef._id);
    assert.equal(skipRes.skipped, true);
    assert.equal((await Refund.findById(legacyRef._id)).status, 'pending');
  });
});
