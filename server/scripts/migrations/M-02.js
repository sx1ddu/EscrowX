import Product from '../../src/models/product.model.js';
import { convertRupeesSafely, runInBatches } from './_framework.js';

export default {
  id: 'M-02',
  description: 'Convert Product.price (rupees) to Product.priceInPaise (integer)',
  dependsOn: ['M-01'],

  async dryRun(ctx) {
    const col = ctx.db.collection('products');
    const cursor = col.find({ priceInPaise: { $exists: false } });
    let wouldChange = 0;
    const anomalies = [];

    await runInBatches(cursor, 500, async (batch) => {
      for (const doc of batch) {
        wouldChange += 1;
        const { paise, anomaly } = convertRupeesSafely(doc.price, {
          acceptSubpaise: ctx.config.acceptSubpaise,
        });
        if (anomaly) {
          anomalies.push({ id: String(doc._id), ...anomaly });
        } else if (paise < 100 || paise > 1_000_000_000) {
          anomalies.push({ id: String(doc._id), code: 'OUT_OF_RANGE', priceInPaise: paise });
        }
      }
    });

    return { wouldChange, anomalies };
  },

  async apply(ctx) {
    const col = ctx.db.collection('products');
    const cursor = col.find({ priceInPaise: { $exists: false } });
    let migrated = 0;
    const anomalies = [];

    await runInBatches(cursor, 500, async (batch) => {
      for (const doc of batch) {
        const { paise, anomaly } = convertRupeesSafely(doc.price, {
          acceptSubpaise: ctx.config.acceptSubpaise,
        });
        if (anomaly && paise === null) {
          anomalies.push({ id: String(doc._id), ...anomaly });
          ctx.addManualItem({
            type: 'product',
            id: String(doc._id),
            issue: anomaly.code,
            observedValues: { price: doc.price },
            defaultAction: 'paused_without_priceInPaise',
            decisionNeeded: 'Set valid priceInPaise manually',
          });
          await col.updateOne({ _id: doc._id }, { $set: { status: 'paused' } });
          continue;
        }
        const outOfRange = paise < 100 || paise > 1_000_000_000;
        const update = { $set: { priceInPaise: paise } };
        if (outOfRange) {
          update.$set.status = 'paused';
          anomalies.push({ id: String(doc._id), code: 'OUT_OF_RANGE', priceInPaise: paise });
          ctx.addManualItem({
            type: 'product',
            id: String(doc._id),
            issue: 'OUT_OF_RANGE',
            observedValues: { price: doc.price, priceInPaise: paise },
            defaultAction: 'paused',
            decisionNeeded: 'Review product price range',
          });
        }
        await col.updateOne({ _id: doc._id }, update);
        migrated += 1;
      }
    });

    await Product.syncIndexes();
    return { migrated, anomalies };
  },

  async verify(ctx) {
    const col = ctx.db.collection('products');
    const missing = await col.countDocuments({ priceInPaise: { $exists: false }, status: { $ne: 'paused' } });
    const badTypes = await col.countDocuments({
      priceInPaise: { $exists: true },
      $expr: { $ne: [{ $mod: ['$priceInPaise', 1] }, 0] },
    });
    const failures = [];
    if (missing > 0) failures.push({ code: 'MISSING_PRICE_IN_PAISE', count: missing });
    if (badTypes > 0) failures.push({ code: 'NON_INTEGER_PAISE', count: badTypes });
    return { ok: failures.length === 0, failures };
  },
};
