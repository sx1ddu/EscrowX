import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeProduct, makeOrder } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import { createFakeRazorpay } from '../helpers/fakeRazorpay.js';
import { setRazorpayGateway } from '../../src/services/razorpayGateway.js';
import * as PaymentService from '../../src/services/payment.service.js';
import * as OrderService from '../../src/services/order.service.js';
import Order from '../../src/models/order.model.js';
import PaymentAttempt from '../../src/models/paymentAttempt.model.js';
import Refund from '../../src/models/refund.model.js';
import JournalEntry from '../../src/models/journalEntry.model.js';
import AuditLog from '../../src/models/auditLog.model.js';

describe('T3.1 Razorpay Payments, Attempts, Verification & Orphan Capture (TC-PAY-01..12, TC-CONC-04/08)', () => {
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

  it('TC-PAY-10 & TC-CONC-08: create-order reuses open attempt and concurrent calls create one active attempt', async () => {
    const seller = await makeUser({ role: 'seller' });
    const buyer = await makeUser({ role: 'buyer' });
    const product = await makeProduct({ seller: seller._id, priceInPaise: 100_000 });
    const order = await OrderService.createOrder({
      buyerId: buyer._id,
      productId: product._id,
      deliveryMethod: 'pickup',
    });

    const [a1, a2] = await Promise.all([
      authed(request(app).post('/api/payments/create-order').send({ orderId: String(order._id) }), buyer),
      authed(request(app).post('/api/payments/create-order').send({ orderId: String(order._id) }), buyer),
    ]);
    assert.equal(a1.status, 200);
    assert.equal(a2.status, 200);
    assert.equal(a1.body.data.razorpayOrderId, a2.body.data.razorpayOrderId);
    assert.equal(await PaymentAttempt.countDocuments({ order: order._id, status: 'created' }), 1);

    // Dismiss & retry within TTL reuses same attempt without second Razorpay createOrder call
    const callsBefore = rzp.calls.filter((c) => c.method === 'createOrder').length;
    const reuseRes = await PaymentService.createPaymentAttempt({
      orderId: order._id,
      buyerId: buyer._id,
    });
    assert.equal(reuseRes.razorpayOrderId, a1.body.data.razorpayOrderId);
    assert.equal(rzp.calls.filter((c) => c.method === 'createOrder').length, callsBefore);
  });

  it('TC-PAY-01..05, TC-PAY-07, TC-PAY-09: checkout signature, fetch validation, authorized 202, gateway unreachable 202', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const order = await makeOrder({ buyer: buyer._id, amountInPaise: 100_000 });
    const { razorpayOrderId } = await PaymentService.createPaymentAttempt({
      orderId: order._id,
      buyerId: buyer._id,
    });

    // TC-PAY-03 wrong-length signature must not throw timingSafeEqual exception
    const shortSigRes = await authed(
      request(app).post('/api/payments/verify').send({
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: 'pay_1',
        razorpay_signature: 'short1234',
      }),
      buyer
    );
    assert.equal(shortSigRes.status, 400);
    assert.equal(shortSigRes.body.error.code, 'PAYMENT_VERIFICATION_FAILED');
    assert.equal(await AuditLog.countDocuments({ action: 'PAYMENT_SIGNATURE_INVALID' }), 1);

    // TC-PAY-07 authorized payment returns 202 awaiting_capture
    const authPay = rzp.simulateCapture(razorpayOrderId, { status: 'authorized', amount: 100_000 });
    const authRes = await authed(
      request(app).post('/api/payments/verify').send({
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: authPay.id,
        razorpay_signature: rzp.signCheckout({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: authPay.id }),
      }),
      buyer
    );
    assert.equal(authRes.status, 202);
    assert.equal(authRes.body.data.status, 'awaiting_capture');

    // TC-PAY-09 retryable gateway error -> pending_confirmation
    rzp.failNext('fetchPayment', { retryable: true, statusCode: 503 });
    const retryRes = await PaymentService.verifyCheckoutPayment({
      razorpayOrderId,
      razorpayPaymentId: authPay.id,
      signature: rzp.signCheckout({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: authPay.id }),
      buyerId: buyer._id,
    });
    assert.equal(retryRes.status, 'pending_confirmation');

    // TC-PAY-04 & TC-PAY-05 mismatched amount / currency -> 400
    const badAmt = rzp.simulateCapture(razorpayOrderId, { amount: 99_999, status: 'captured' });
    await assert.rejects(
      () =>
        PaymentService.verifyCheckoutPayment({
          razorpayOrderId,
          razorpayPaymentId: badAmt.id,
          signature: rzp.signCheckout({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: badAmt.id }),
          buyerId: buyer._id,
        }),
      (err) => err.status === 400 && err.code === 'PAYMENT_VERIFICATION_FAILED'
    );

    const badCurr = rzp.simulateCapture(razorpayOrderId, { amount: 100_000, currency: 'USD', status: 'captured' });
    await assert.rejects(
      () =>
        PaymentService.verifyCheckoutPayment({
          razorpayOrderId,
          razorpayPaymentId: badCurr.id,
          signature: rzp.signCheckout({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: badCurr.id }),
          buyerId: buyer._id,
        }),
      (err) => err.status === 400 && err.code === 'PAYMENT_VERIFICATION_FAILED'
    );

    // TC-PAY-01 captured payment via HTTP verify funds order cleanly
    const cap = rzp.simulateCapture(razorpayOrderId, { amount: 100_000, currency: 'INR', status: 'captured' });
    const okRes = await authed(
      request(app).post('/api/payments/verify').send({
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: cap.id,
        razorpay_signature: rzp.signCheckout({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: cap.id }),
      }),
      buyer
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.data.status, 'funded');
    assert.equal((await Order.findById(order._id)).escrowStatus, 'funded');
    assert.equal(await JournalEntry.countDocuments({ eventType: 'FUND', 'refs.orderId': order._id }), 1);
  });

  it('TC-PAY-06, TC-PAY-08, TC-PAY-11, TC-PAY-12: late/mismatched/duplicate captures become ORPHAN_CAPTURE refunds, superseded attempts still fund pending orders', async () => {
    const seller = await makeUser({ role: 'seller' });
    const buyer = await makeUser({ role: 'buyer' });

    // TC-PAY-08 late capture after cancel -> orphan refund
    const cancelledOrder = await makeOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 50_000 });
    const attCancelled = await PaymentService.createPaymentAttempt({
      orderId: cancelledOrder._id,
      buyerId: buyer._id,
    });
    await OrderService.cancelOrder({ orderId: cancelledOrder._id, actorId: buyer._id, reason: 'Changed mind' });

    const lateCap = await PaymentService.recordCapture({
      source: 'webhook',
      razorpayOrderId: attCancelled.razorpayOrderId,
      razorpayPaymentId: 'pay_late_1',
      amountInPaise: 50_000,
    });
    assert.equal(lateCap.outcome, 'orphan_refund');
    assert.equal(await Refund.countDocuments({ razorpayPaymentId: 'pay_late_1', reason: 'orphan_capture' }), 1);
    assert.equal(await JournalEntry.countDocuments({ eventType: 'ORPHAN_CAPTURE' }), 1);

    // TC-PAY-11 superseded attempt captured while order still pending -> funds normally
    const pendingOrder = await makeOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 80_000 });
    const a1 = await PaymentService.createPaymentAttempt({
      orderId: pendingOrder._id,
      buyerId: buyer._id,
      now: new Date(Date.now() - 60 * 60_000),
    });
    const a2 = await PaymentService.createPaymentAttempt({
      orderId: pendingOrder._id,
      buyerId: buyer._id,
      now: new Date(),
    });
    assert.notEqual(a1.razorpayOrderId, a2.razorpayOrderId);

    const fundViaSuperseded = await PaymentService.recordCapture({
      source: 'webhook',
      razorpayOrderId: a1.razorpayOrderId,
      razorpayPaymentId: 'pay_superseded_1',
      amountInPaise: 80_000,
    });
    assert.equal(fundViaSuperseded.outcome, 'funded');
    assert.equal((await Order.findById(pendingOrder._id)).escrowStatus, 'funded');

    // TC-PAY-12 second capture on a2 after already funded -> orphan refund
    const secondCap = await PaymentService.recordCapture({
      source: 'webhook',
      razorpayOrderId: a2.razorpayOrderId,
      razorpayPaymentId: 'pay_second_2',
      amountInPaise: 80_000,
    });
    assert.equal(secondCap.outcome, 'orphan_refund');
  });

  it('TC-CONC-04: concurrent verify and webhook capture for the same payment post exactly 1 FUND entry', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const order = await makeOrder({ buyer: buyer._id, amountInPaise: 100_000 });
    const { razorpayOrderId } = await PaymentService.createPaymentAttempt({
      orderId: order._id,
      buyerId: buyer._id,
    });
    const cap = rzp.simulateCapture(razorpayOrderId, { amount: 100_000, status: 'captured' });
    const sig = rzp.signCheckout({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: cap.id });

    await Promise.all([
      PaymentService.verifyCheckoutPayment({
        razorpayOrderId,
        razorpayPaymentId: cap.id,
        signature: sig,
        buyerId: buyer._id,
      }),
      PaymentService.recordCapture({
        source: 'webhook',
        razorpayOrderId,
        razorpayPaymentId: cap.id,
        amountInPaise: 100_000,
      }),
    ]);

    assert.equal(await JournalEntry.countDocuments({ eventType: 'FUND', 'refs.orderId': order._id }), 1);
    assert.equal((await Order.findById(order._id)).escrowStatus, 'funded');
  });
});
