import crypto from 'node:crypto';
import { ProviderError } from '../../src/utils/errors.js';

export function createFakeRazorpay() {
  const orders = new Map();
  const payments = new Map();
  const refundsByPayment = new Map();
  const refundsById = new Map();
  const calls = [];
  const failures = new Map();

  let seq = 0;
  const nextId = (prefix) => `${prefix}_${++seq}_${crypto.randomBytes(4).toString('hex')}`;

  function checkFailure(method) {
    const f = failures.get(method);
    if (!f) return;
    if (f.count !== undefined) {
      if (f.count <= 0) {
        failures.delete(method);
        return;
      }
      f.count -= 1;
      if (f.count === 0) failures.delete(method);
    } else {
      failures.delete(method);
    }
    if (f.error) throw f.error;
    throw new ProviderError(f.message || `Simulated ${method} failure`, {
      retryable: f.retryable ?? true,
      statusCode: f.statusCode ?? 503,
      providerCode: f.providerCode || 'GATEWAY_ERROR',
    });
  }

  return {
    calls,
    orders,
    payments,
    refundsById,

    failNext(method, opts = {}) {
      failures.set(method, opts);
    },

    reset() {
      orders.clear();
      payments.clear();
      refundsByPayment.clear();
      refundsById.clear();
      calls.length = 0;
      failures.clear();
    },

    async createOrder({ amount, currency = 'INR', receipt, notes = {} }) {
      calls.push({ method: 'createOrder', args: { amount, currency, receipt, notes } });
      checkFailure('createOrder');
      const id = nextId('order');
      const order = { id, entity: 'order', amount, currency, receipt, notes, status: 'created' };
      orders.set(id, order);
      return order;
    },

    simulateCapture(razorpayOrderId, { amount, currency = 'INR', method = 'upi', status = 'captured' } = {}) {
      const order = orders.get(razorpayOrderId);
      const id = nextId('pay');
      const payment = {
        id,
        entity: 'payment',
        order_id: razorpayOrderId,
        amount: amount ?? order?.amount,
        currency,
        method,
        status,
        captured: status === 'captured',
      };
      payments.set(id, payment);
      if (order && status === 'captured') order.status = 'paid';
      return payment;
    },

    async fetchPayment(paymentId) {
      calls.push({ method: 'fetchPayment', args: { paymentId } });
      checkFailure('fetchPayment');
      const p = payments.get(paymentId);
      if (!p) throw new ProviderError('Payment not found', { retryable: false, statusCode: 404 });
      return { ...p };
    },

    async capturePayment(paymentId, amount, currency = 'INR') {
      calls.push({ method: 'capturePayment', args: { paymentId, amount, currency } });
      checkFailure('capturePayment');
      const p = payments.get(paymentId);
      if (!p) throw new ProviderError('Payment not found', { retryable: false, statusCode: 404 });
      p.status = 'captured';
      p.captured = true;
      p.amount = amount;
      p.currency = currency;
      return { ...p };
    },

    async createRefund(paymentId, { amount, notes = {}, receipt } = {}) {
      calls.push({ method: 'createRefund', args: { paymentId, amount, notes, receipt } });
      checkFailure('createRefund');
      const id = nextId('rfnd');
      const refund = {
        id,
        entity: 'refund',
        payment_id: paymentId,
        amount,
        currency: 'INR',
        notes,
        receipt,
        status: 'pending',
      };
      refundsById.set(id, refund);
      const list = refundsByPayment.get(paymentId) || [];
      list.push(refund);
      refundsByPayment.set(paymentId, list);
      return { ...refund };
    },

    async listRefunds(paymentId) {
      calls.push({ method: 'listRefunds', args: { paymentId } });
      checkFailure('listRefunds');
      return { items: (refundsByPayment.get(paymentId) || []).map((r) => ({ ...r })) };
    },

    async fetchRefund(refundId) {
      calls.push({ method: 'fetchRefund', args: { refundId } });
      checkFailure('fetchRefund');
      const r = refundsById.get(refundId);
      if (!r) throw new ProviderError('Refund not found', { retryable: false, statusCode: 404 });
      return { ...r };
    },

    verifyCheckoutSignature({ razorpay_order_id, razorpay_payment_id, razorpay_signature }) {
      const secret = process.env.RAZORPAY_KEY_SECRET || 'rzp_test_secret_1234567890';
      const expected = crypto
        .createHmac('sha256', secret)
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest('hex');
      const a = Buffer.from(String(razorpay_signature || ''), 'utf8');
      const b = Buffer.from(expected, 'utf8');
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    },

    signCheckout({ razorpay_order_id, razorpay_payment_id }) {
      const secret = process.env.RAZORPAY_KEY_SECRET || 'rzp_test_secret_1234567890';
      return crypto
        .createHmac('sha256', secret)
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest('hex');
    },

    verifyWebhookSignature(rawBody, signature) {
      const secret = process.env.RAZORPAY_WEBHOOK_SECRET || 'rzp_webhook_secret_1234567890';
      const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
      const a = Buffer.from(String(signature || ''), 'utf8');
      const b = Buffer.from(expected, 'utf8');
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    },

    signWebhook(rawBody) {
      const secret = process.env.RAZORPAY_WEBHOOK_SECRET || 'rzp_webhook_secret_1234567890';
      return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    },
  };
}
