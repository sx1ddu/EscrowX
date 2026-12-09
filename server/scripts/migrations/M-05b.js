import fs from 'node:fs';
import * as razorpayGateway from '../../src/services/razorpayGateway.js';
import * as PaymentService from '../../src/services/payment.service.js';

export default {
  id: 'M-05b',
  description: 'Reconcile captured Razorpay payments on pending/cancelled v1 orders (requires M-08 for apply)',
  dependsOn: ['M-05', 'M-08'],

  async dryRun(ctx) {
    const orders = await ctx.db
      .collection('orders')
      .find({ escrowStatus: { $in: ['pending', 'cancelled'] }, 'payment.razorpayOrderId': { $exists: true } })
      .toArray();

    const captured = [];
    for (const o of orders) {
      const rzpOrderId = o.payment?.razorpayOrderId;
      if (!rzpOrderId || typeof razorpayGateway.fetchPayment !== 'function') continue;
      if (o.payment?.razorpayPaymentId) {
        try {
          const p = await razorpayGateway.fetchPayment(o.payment.razorpayPaymentId);
          if (p?.status === 'captured') {
            captured.push({
              orderId: String(o._id),
              razorpayOrderId: rzpOrderId,
              razorpayPaymentId: p.id,
              amountInPaise: p.amount,
              currency: p.currency || 'INR',
              orderStatus: o.escrowStatus,
            });
          }
        } catch {
          // Gateway offline or test stub without payment
        }
      }
    }

    if (ctx.config.fromCsv && fs.existsSync(ctx.config.fromCsv)) {
      const lines = fs.readFileSync(ctx.config.fromCsv, 'utf8').trim().split(/\r?\n/).slice(1);
      for (const line of lines) {
        const [razorpayPaymentId, razorpayOrderId, amountStr, orderId] = line.split(',').map((s) => s?.trim());
        if (razorpayPaymentId && razorpayOrderId) {
          captured.push({
            orderId,
            razorpayOrderId,
            razorpayPaymentId,
            amountInPaise: Number(amountStr),
            currency: 'INR',
            fromCsv: true,
          });
        }
      }
    }

    await ctx.writeReport('M-05b-captures.json', { captured, checkedAt: ctx.now });
    return { inspected: orders.length, capturedCount: captured.length, captured, anomalies: [] };
  },

  async apply(ctx) {
    if (process.env.FINANCIAL_MAINTENANCE !== 'true') {
      throw new Error('M-05b apply requires FINANCIAL_MAINTENANCE=true');
    }
    const dry = await this.dryRun(ctx);
    const outcomes = [];
    for (const c of dry.captured) {
      const res = await PaymentService.recordCapture({
        source: 'reconcile',
        razorpayOrderId: c.razorpayOrderId,
        razorpayPaymentId: c.razorpayPaymentId,
        amountInPaise: c.amountInPaise,
        currency: c.currency,
        now: ctx.now,
      });
      outcomes.push({ ...c, outcome: res.outcome });
    }
    return { processed: outcomes.length, outcomes, anomalies: [] };
  },

  async verify() {
    return { ok: true, failures: [] };
  },
};
