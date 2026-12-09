import Order from '../../src/models/order.model.js';
import { convertRupeesSafely, runInBatches } from './_framework.js';

export default {
  id: 'M-03',
  description: 'Migrate Order money fields to paise and backfill in-flight deadlines',
  dependsOn: ['M-02'],

  async dryRun(ctx) {
    const col = ctx.db.collection('orders');
    const cursor = col.find({ amountInPaise: { $exists: false } });
    let wouldChange = 0;
    const anomalies = [];

    await runInBatches(cursor, 500, async (batch) => {
      for (const doc of batch) {
        wouldChange += 1;
        const { anomaly } = convertRupeesSafely(doc.amount, {
          acceptSubpaise: ctx.config.acceptSubpaise,
        });
        if (anomaly) anomalies.push({ id: String(doc._id), ...anomaly });
      }
    });

    return { wouldChange, anomalies };
  },

  async apply(ctx) {
    const col = ctx.db.collection('orders');
    const cursor = col.find({ amountInPaise: { $exists: false } });
    const graceMs = 24 * 60 * 60 * 1000;
    let migrated = 0;
    const anomalies = [];

    await runInBatches(cursor, 500, async (batch) => {
      for (const doc of batch) {
        const { paise: amountInPaise, anomaly } = convertRupeesSafely(doc.amount, {
          acceptSubpaise: ctx.config.acceptSubpaise,
        });
        if (anomaly && amountInPaise === null) {
          anomalies.push({ id: String(doc._id), ...anomaly });
          continue;
        }

        const feeAttempt =
          doc.platformFee !== undefined
            ? convertRupeesSafely(doc.platformFee, { acceptSubpaise: ctx.config.acceptSubpaise }).paise
            : null;
        const sellerAttempt =
          doc.sellerAmount !== undefined
            ? convertRupeesSafely(doc.sellerAmount, { acceptSubpaise: ctx.config.acceptSubpaise }).paise
            : null;

        let feeInPaise;
        let sellerAmountInPaise;
        if (
          Number.isSafeInteger(feeAttempt) &&
          Number.isSafeInteger(sellerAttempt) &&
          feeAttempt + sellerAttempt === amountInPaise
        ) {
          feeInPaise = feeAttempt;
          sellerAmountInPaise = sellerAttempt;
        } else {
          feeInPaise = Math.round(doc.amount * 0.02) * 100;
          if (feeInPaise > amountInPaise) feeInPaise = Math.floor((amountInPaise * 200) / 10_000);
          sellerAmountInPaise = amountInPaise - feeInPaise;
          anomalies.push({ id: String(doc._id), code: 'FEE_SPLIT_RECOMPUTED' });
          ctx.addManualItem({
            type: 'order',
            id: String(doc._id),
            issue: 'FEE_SPLIT_RECOMPUTED',
            observedValues: {
              amount: doc.amount,
              platformFee: doc.platformFee,
              sellerAmount: doc.sellerAmount,
            },
            defaultAction: `Set feeInPaise=${feeInPaise}, sellerAmountInPaise=${sellerAmountInPaise}`,
            decisionNeeded: 'Confirm legacy fee rounding',
          });
        }

        const fundedAt = doc.escrowHeldAt || (doc.escrowStatus !== 'pending' ? doc.createdAt : undefined);
        const deliveredAt = doc.delivery?.deliveredAt || (doc.escrowStatus === 'delivered' ? doc.updatedAt : undefined);
        const releasedAt = doc.fundsReleasedAt || (doc.escrowStatus === 'released' ? doc.updatedAt : undefined);
        const cancelledAt = doc.escrowStatus === 'cancelled' ? doc.updatedAt : undefined;
        const refundedAt = doc.escrowStatus === 'refunded' ? doc.updatedAt : undefined;

        const setFields = {
          amountInPaise,
          feeInPaise,
          sellerAmountInPaise,
          feeBps: 200,
          stateVersion: doc.stateVersion ?? 0,
          legacy: { amountRupees: doc.amount, migratedAt: ctx.now },
        };
        if (fundedAt) setFields.fundedAt = fundedAt;
        if (deliveredAt) setFields.deliveredAt = deliveredAt;
        if (releasedAt) setFields.releasedAt = releasedAt;
        if (cancelledAt) setFields.cancelledAt = cancelledAt;
        if (refundedAt) setFields.refundedAt = refundedAt;

        if (doc.escrowStatus === 'pending') {
          setFields.reservedUntil = new Date(ctx.now.getTime() + ctx.config.reservationTtlMs);
        } else if (doc.escrowStatus === 'funded') {
          const base = fundedAt ? new Date(fundedAt).getTime() : ctx.now.getTime();
          setFields.shipByAt = new Date(Math.max(base + ctx.config.shipByMs, ctx.now.getTime() + graceMs));
        } else if (doc.escrowStatus === 'delivered') {
          const base = deliveredAt ? new Date(deliveredAt).getTime() : ctx.now.getTime();
          const deadline = new Date(Math.max(base + ctx.config.reviewWindowMs, ctx.now.getTime() + graceMs));
          setFields.autoReleaseAt = deadline;
          setFields.disputeDeadlineAt = deadline;
        }

        await col.updateOne({ _id: doc._id }, { $set: setFields });
        migrated += 1;
      }
    });

    await Order.syncIndexes().catch(() => {});
    return { migrated, anomalies };
  },

  async verify(ctx) {
    const col = ctx.db.collection('orders');
    const missing = await col.countDocuments({ amountInPaise: { $exists: false } });
    const inv11Bad = await col.countDocuments({
      $expr: { $ne: [{ $add: ['$feeInPaise', '$sellerAmountInPaise'] }, '$amountInPaise'] },
    });
    const failures = [];
    if (missing > 0) failures.push({ code: 'MISSING_AMOUNT_IN_PAISE', count: missing });
    if (inv11Bad > 0) failures.push({ code: 'INV11_VIOLATION', count: inv11Bad });
    return { ok: failures.length === 0, failures };
  },
};
