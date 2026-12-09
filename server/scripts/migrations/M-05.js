import { runInBatches } from './_framework.js';

export default {
  id: 'M-05',
  description: 'Create PaymentAttempt documents from v1 Order.payment fields',
  dependsOn: ['M-04'],

  async dryRun(ctx) {
    const orders = ctx.db.collection('orders');
    const count = await orders.countDocuments({ 'payment.razorpayOrderId': { $exists: true, $ne: null } });
    return { wouldInspect: count, anomalies: [] };
  },

  async apply(ctx) {
    const orders = ctx.db.collection('orders');
    const attempts = ctx.db.collection('paymentattempts');
    const seenPayIds = new Set();
    const anomalies = [];
    let created = 0;

    await runInBatches(
      orders.find({ 'payment.razorpayOrderId': { $exists: true, $ne: null } }),
      500,
      async (batch) => {
        for (const o of batch) {
          const rzpOrderId = o.payment?.razorpayOrderId;
          const rzpPayId = o.payment?.razorpayPaymentId;
          if (rzpPayId) {
            if (seenPayIds.has(rzpPayId)) {
              anomalies.push({ id: String(o._id), code: 'DUPLICATE_PAYMENT_ID', razorpayPaymentId: rzpPayId });
              ctx.addManualItem({
                type: 'payment',
                id: String(o._id),
                issue: 'DUPLICATE_PAYMENT_ID',
                observedValues: { razorpayPaymentId: rzpPayId },
                defaultAction: 'skipped',
                decisionNeeded: 'Resolve duplicate paymentId manually',
              });
              continue;
            }
            seenPayIds.add(rzpPayId);
          }

          const existing = await attempts.findOne({ razorpayOrderId: rzpOrderId });
          if (existing) continue;

          let status = 'created';
          if (o.payment?.status === 'paid') status = 'captured';
          else if (o.payment?.status === 'failed') status = 'failed';
          else if (o.escrowStatus === 'cancelled') status = 'cancelled';

          await attempts.insertOne({
            order: o._id,
            buyer: o.buyer,
            razorpayOrderId: rzpOrderId,
            ...(rzpPayId ? { razorpayPaymentId: rzpPayId } : {}),
            amountInPaise: o.amountInPaise,
            currency: 'INR',
            status,
            ...(status === 'captured' ? { capturedAt: o.fundedAt || o.createdAt, captureSource: 'migration' } : {}),
            createdAt: o.createdAt || ctx.now,
            updatedAt: ctx.now,
          });
          created += 1;
        }
      }
    );

    return { created, anomalies };
  },

  async verify(ctx) {
    const orders = ctx.db.collection('orders');
    const attempts = ctx.db.collection('paymentattempts');
    const failures = [];

    const fundedWithoutCapture = await orders
      .find({ escrowStatus: { $in: ['funded', 'delivered', 'disputed', 'released', 'refunded'] }, 'payment.razorpayOrderId': { $exists: true } })
      .toArray();
    for (const o of fundedWithoutCapture) {
      const att = await attempts.findOne({ order: o._id, status: 'captured' });
      if (!att) {
        failures.push({ orderId: String(o._id), code: 'MISSING_CAPTURED_ATTEMPT' });
      }
    }
    return { ok: failures.length === 0, failures };
  },
};
