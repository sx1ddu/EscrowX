import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeProduct } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import { createFakeRazorpay } from '../helpers/fakeRazorpay.js';
import { setRazorpayGateway } from '../../src/services/razorpayGateway.js';
import * as RefundService from '../../src/services/refund.service.js';
import * as ReconciliationService from '../../src/services/reconciliation.service.js';
import Refund from '../../src/models/refund.model.js';

describe('Phase 7 End-to-End Business Workflows', () => {
  let rzp;

  before(async () => {
    await startDb();
  });

  after(async () => {
    setRazorpayGateway(null);
    await stopDb();
  });

  beforeEach(async () => {
    process.env.PAYOUTS_ENABLED = 'true';
    rzp = createFakeRazorpay();
    setRazorpayGateway(rzp);
    await resetDb();
  });

  it('Workflow 1 & 3: Purchase -> Verify Payment -> Deliver -> Confirm Release -> Payout Request -> Admin Complete & Reconcile', async () => {
    const buyer = await makeUser({ role: 'buyer', email: 'e2e-buyer@example.com' });
    const seller = await makeUser({ role: 'seller', email: 'e2e-seller@example.com' });
    const admin = await makeUser({ role: 'admin', email: 'e2e-admin@example.com' });
    const product = await makeProduct({
      seller: seller._id,
      title: 'E2E Studio Monitor',
      priceInPaise: 100000,
    });

    // 1. Buyer places order
    const orderRes = await authed(request(app).post('/api/orders'), buyer).send({
      productId: String(product._id),
      deliveryMethod: 'shipping',
      address: { street: '42 Ledger Way', city: 'Bengaluru', state: 'KA', pincode: '560001' },
    });
    assert.equal(orderRes.status, 201);
    const orderId = orderRes.body.data.order._id;
    assert.equal(orderRes.body.data.order.escrowStatus, 'pending');

    // 2. Payment order creation + capture + verification
    const payOrderRes = await authed(request(app).post('/api/payments/create-order'), buyer).send({
      orderId,
    });
    assert.equal(payOrderRes.status, 200);
    const { razorpayOrderId } = payOrderRes.body.data;

    const captured = rzp.simulateCapture(razorpayOrderId, { amount: 100000 });
    const verifyRes = await authed(request(app).post('/api/payments/verify'), buyer).send({
      razorpay_order_id: razorpayOrderId,
      razorpay_payment_id: captured.id,
      razorpay_signature: rzp.signCheckout({
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: captured.id,
      }),
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.data.order.escrowStatus, 'funded');

    // 3. Seller marks delivered
    const deliveredRes = await authed(
      request(app).patch(`/api/orders/${orderId}/mark-delivered`),
      seller
    ).send({ trackingId: 'DTDC-E2E-1' });
    assert.equal(deliveredRes.status, 200);
    assert.equal(deliveredRes.body.data.order.escrowStatus, 'delivered');

    // 4. Buyer confirms delivery -> Released
    const confirmRes = await authed(
      request(app).post(`/api/payments/confirm-delivery/${orderId}`),
      buyer
    ).send({ confirm: true });
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.body.data.order.escrowStatus, 'released');

    // 5. Seller wallet checks 98,000 paise available (100,000 - 2% = 98,000)
    const wallet1 = await authed(request(app).get('/api/payments/wallet'), seller);
    assert.equal(wallet1.status, 200);
    assert.equal(wallet1.body.data.wallet.availableInPaise, 98000);
    assert.equal(wallet1.body.data.wallet.reservedInPaise, 0);

    // 6. Seller requests payout (98,000 paise)
    const payoutRes = await authed(request(app).post('/api/payments/payout'), seller)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        amountInPaise: 98000,
        bankAccount: {
          holderName: 'Seller ETwoE',
          ifsc: 'HDFC0001234',
          accountNumber: '123456789012',
          bankName: 'HDFC Bank',
        },
      });
    assert.equal(payoutRes.status, 201);
    const payoutId = payoutRes.body.data.payout._id;

    const wallet2 = await authed(request(app).get('/api/payments/wallet'), seller);
    assert.equal(wallet2.body.data.wallet.availableInPaise, 0);
    assert.equal(wallet2.body.data.wallet.reservedInPaise, 98000);

    // 7. Admin approves -> decrypts bank details (audited) -> completes payout
    const approveRes = await authed(
      request(app).post(`/api/admin/payouts/${payoutId}/approve`),
      admin
    ).send({});
    assert.equal(approveRes.status, 200);

    const bankRes = await authed(
      request(app).get(`/api/admin/payouts/${payoutId}/bank-details`),
      admin
    );
    assert.equal(bankRes.status, 200);
    assert.equal(bankRes.body.data.bankDetails.accountNumber, '123456789012');

    const completeRes = await authed(
      request(app).post(`/api/admin/payouts/${payoutId}/complete`),
      admin
    ).send({ bankReference: 'UTRE2E987654' });
    assert.equal(completeRes.status, 200);
    assert.equal(completeRes.body.data.payout.status, 'completed');

    const wallet3 = await authed(request(app).get('/api/payments/wallet'), seller);
    assert.equal(wallet3.body.data.wallet.availableInPaise, 0);
    assert.equal(wallet3.body.data.wallet.reservedInPaise, 0);

    // 8. Full Ledger Reconciliation R1-R9 passes
    const report = await ReconciliationService.runReconciliation();
    assert.equal(report.ok, true, JSON.stringify(report.checks.filter((c) => !c.ok)));
  });

  it('Workflow 2: Purchase -> Dispute -> Admin Resolve for Buyer -> Refund Worker Settlement -> Reconcile', async () => {
    const buyer = await makeUser({ role: 'buyer', email: 'e2e-dsp-buyer@example.com' });
    const seller = await makeUser({ role: 'seller', email: 'e2e-dsp-seller@example.com' });
    const admin = await makeUser({ role: 'admin', email: 'e2e-dsp-admin@example.com' });
    const product = await makeProduct({
      seller: seller._id,
      title: 'E2E Camera Lens',
      priceInPaise: 200000,
    });

    const orderRes = await authed(request(app).post('/api/orders'), buyer).send({
      productId: String(product._id),
      deliveryMethod: 'pickup',
    });
    const orderId = orderRes.body.data.order._id;

    const payOrderRes = await authed(request(app).post('/api/payments/create-order'), buyer).send({
      orderId,
    });
    const { razorpayOrderId } = payOrderRes.body.data;
    const captured = rzp.simulateCapture(razorpayOrderId, { amount: 200000 });
    await authed(request(app).post('/api/payments/verify'), buyer).send({
      razorpay_order_id: razorpayOrderId,
      razorpay_payment_id: captured.id,
      razorpay_signature: rzp.signCheckout({
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: captured.id,
      }),
    });

    // Buyer opens dispute
    const dspRes = await authed(request(app).post('/api/disputes'), buyer).send({
      orderId,
      reason: 'not_as_described',
      description: 'Front optical element has fungus and differs from listing photos.',
    });
    assert.equal(dspRes.status, 201);
    const disputeId = dspRes.body.data.dispute._id;

    // Admin starts review and resolves in favor of buyer
    const reviewRes = await authed(
      request(app).post(`/api/admin/disputes/${disputeId}/start-review`),
      admin
    ).send({});
    assert.equal(reviewRes.status, 200);

    const resolveRes = await authed(
      request(app).patch(`/api/disputes/${disputeId}/resolve`),
      admin
    ).send({
      resolution: 'buyer',
      adminNotes: 'Inspection photos confirm undeclared lens defect; refund approved.',
    });
    assert.equal(resolveRes.status, 200);
    assert.equal(resolveRes.body.data.dispute.status, 'resolved_buyer');

    // Refund obligation created and executed by RefundService worker, then settled via markProcessed
    const rf = await Refund.findOne({ order: orderId }).lean();
    assert.ok(rf, 'Refund document should exist');
    const submitted = await RefundService.submitRefund(rf._id);
    assert.ok(['processing', 'processed'].includes(submitted.status));
    if (submitted.status === 'processing') {
      const settled = await RefundService.markProcessed({ razorpayRefundId: submitted.razorpayRefundId });
      assert.equal(settled.refund?.status || settled.status, 'processed');
    }

    // Buyer sees processed refund via API
    const buyerRefunds = await authed(request(app).get('/api/payments/refunds'), buyer);
    assert.equal(buyerRefunds.status, 200);
    assert.equal(buyerRefunds.body.data.items.length, 1);
    assert.equal(buyerRefunds.body.data.items[0].status, 'processed');

    // Ledger invariants reconcile completely
    const report = await ReconciliationService.runReconciliation();
    assert.equal(report.ok, true, JSON.stringify(report.checks.filter((c) => !c.ok)));
  });
});
