import fs from 'node:fs';
import * as razorpayGateway from '../../src/services/razorpayGateway.js';
import * as PaymentService from '../../src/services/payment.service.js';

/**
 * M-05b — find money that Razorpay captured for v1 orders that never got funded
 * (buyer paid but v1 lost the callback), and record it through the normal
 * recordCapture() path, which books an orphan refund for closed orders.
 *
 * Every provider lookup that fails is recorded as an anomaly and a manual item.
 * A failed lookup is an *unknown*, not a "no payment": verify() fails while any
 * order could not be checked, so the cutover cannot silently skip captured money.
 */

async function inspectOrder(o) {
  const rzpOrderId = o.payment?.razorpayOrderId;
  const found = [];
  if (o.payment?.razorpayPaymentId) {
    const p = await razorpayGateway.fetchPayment(o.payment.razorpayPaymentId);
    if (p?.status === 'captured') found.push(p);
  } else {
    // No payment id stored: ask the gateway which payments exist for this order.
    const list = await razorpayGateway.fetchOrderPayments(rzpOrderId);
    for (const p of list?.items || []) {
      if (p?.status === 'captured') found.push(p);
    }
  }
  return found.map((p) => ({
    orderId: String(o._id),
    razorpayOrderId: rzpOrderId,
    razorpayPaymentId: p.id,
    amountInPaise: p.amount,
    currency: p.currency || 'INR',
    orderStatus: o.escrowStatus,
  }));
}

function readCsv(path) {
  const captured = [];
  const anomalies = [];
  const lines = fs.readFileSync(path, 'utf8').trim().split(/\r?\n/).slice(1);
  for (const [i, line] of lines.entries()) {
    const [razorpayPaymentId, razorpayOrderId, amountStr, orderId] = line.split(',').map((s) => s?.trim());
    const amountInPaise = Number(amountStr);
    if (!razorpayPaymentId || !razorpayOrderId || !Number.isSafeInteger(amountInPaise) || amountInPaise <= 0) {
      anomalies.push({ code: 'INVALID_CSV_ROW', row: i + 2 });
      continue;
    }
    captured.push({ orderId, razorpayOrderId, razorpayPaymentId, amountInPaise, currency: 'INR', fromCsv: true });
  }
  return { captured, anomalies };
}

export default {
  id: 'M-05b',
  description:
    'Reconcile captured Razorpay payments on pending/cancelled v1 orders (requires M-08 for apply)',
  dependsOn: ['M-05', 'M-08'],

  async dryRun(ctx) {
    const orders = await ctx.db
      .collection('orders')
      .find({
        escrowStatus: { $in: ['pending', 'cancelled'] },
        'payment.razorpayOrderId': { $exists: true, $ne: null },
      })
      .toArray();

    const captured = [];
    const anomalies = [];
    const gatewayReady = razorpayGateway.isGatewayConfigured();

    for (const o of orders) {
      if (!gatewayReady) {
        anomalies.push({ code: 'GATEWAY_NOT_CONFIGURED', orderId: String(o._id) });
        continue;
      }
      try {
        captured.push(...(await inspectOrder(o)));
      } catch (err) {
        anomalies.push({
          code: 'PROVIDER_LOOKUP_FAILED',
          orderId: String(o._id),
          razorpayOrderId: o.payment?.razorpayOrderId,
          message: String(err?.message || err).slice(0, 200),
        });
      }
    }

    if (ctx.config.fromCsv) {
      if (!fs.existsSync(ctx.config.fromCsv)) {
        anomalies.push({ code: 'CSV_NOT_FOUND', path: ctx.config.fromCsv });
      } else {
        const csv = readCsv(ctx.config.fromCsv);
        captured.push(...csv.captured);
        anomalies.push(...csv.anomalies);
      }
    }

    for (const a of anomalies) {
      ctx.addManualItem({
        type: 'payment',
        id: a.orderId || a.path || `row ${a.row}`,
        issue: a.code,
        observedValues: a,
        defaultAction: 'unchecked',
        decisionNeeded:
          'Confirm in the Razorpay dashboard whether this order was paid, or supply a settlement CSV via --from-csv',
      });
    }

    const report = { inspected: orders.length, capturedCount: captured.length, captured, anomalies };
    await ctx.writeReport('M-05b-captures.json', { ...report, checkedAt: ctx.now });
    return report;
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
    ctx.lastM05b = { anomalies: dry.anomalies, outcomes };
    return { processed: outcomes.length, outcomes, anomalies: dry.anomalies };
  },

  async verify(ctx) {
    const failures = [];
    // Unchecked orders are unknown money: block the cutover until resolved.
    const dry = ctx.lastM05b || (await this.dryRun(ctx));
    for (const a of dry.anomalies) failures.push(a);

    // Every capture we found must now be accounted for by a captured attempt.
    for (const o of dry.outcomes || []) {
      // Funded orders mark the attempt captured; late captures on closed orders
      // are booked as an orphan refund instead.
      const attempt = await ctx.db
        .collection('paymentattempts')
        .findOne({ razorpayPaymentId: o.razorpayPaymentId, status: 'captured' });
      const refund = await ctx.db
        .collection('refunds')
        .findOne({ razorpayPaymentId: o.razorpayPaymentId });
      if (!attempt && !refund && o.outcome !== 'unmatched') {
        failures.push({ code: 'CAPTURE_NOT_RECORDED', razorpayPaymentId: o.razorpayPaymentId });
      }
    }
    return { ok: failures.length === 0, failures };
  },
};
