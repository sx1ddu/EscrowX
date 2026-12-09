const REASON_MAP = {
  'Product Damaged in Transit': 'damaged',
  'Wrong or Inaccurate Item Received': 'not_as_described',
  'Seller Non-Responsive / Delayed Shipment': 'seller_unresponsive',
  'Suspected Counterfeit or Fraudulent Item': 'counterfeit',
  'Other Policy Violation': 'other',
};

const VALID_REASONS = new Set([
  'damaged',
  'not_as_described',
  'not_received',
  'seller_unresponsive',
  'counterfeit',
  'other',
]);

export default {
  id: 'M-10',
  description: 'Normalize Dispute reasons and AI assessment fields',
  dependsOn: ['M-09'],

  async dryRun(ctx) {
    const col = ctx.db.collection('disputes');
    const closedCount = await col.countDocuments({ status: 'closed' });
    const total = await col.countDocuments();
    const anomalies = [];
    if (closedCount > 0) {
      anomalies.push({ code: 'LEGACY_CLOSED_DISPUTES', count: closedCount });
    }
    return { total, closedCount, anomalies };
  },

  async apply(ctx) {
    const col = ctx.db.collection('disputes');
    const docs = await col.find({}).toArray();
    const anomalies = [];
    let updated = 0;

    for (const d of docs) {
      if (d.status === 'closed') {
        anomalies.push({ id: String(d._id), code: 'LEGACY_CLOSED_DISPUTE' });
        ctx.addManualItem({
          type: 'dispute',
          id: String(d._id),
          issue: 'LEGACY_CLOSED_DISPUTE',
          observedValues: { status: d.status },
          defaultAction: 'kept_closed_flag',
          decisionNeeded: 'Map closed dispute status manually',
        });
      }

      const mappedReason = VALID_REASONS.has(d.reason)
        ? d.reason
        : REASON_MAP[d.reason] || 'other';
      const update = {
        $set: {
          reason: mappedReason,
          ...(mappedReason === 'other' && d.reason && !REASON_MAP[d.reason] && d.reason !== 'other'
            ? { legacyReason: d.reason }
            : {}),
          aiAssessment: d.aiAssessment || {
            status: d.aiRiskScore !== undefined ? 'ready' : 'none',
            ...(d.aiRiskScore !== undefined ? { score: d.aiRiskScore, model: 'legacy', generatedAt: d.createdAt } : {}),
          },
        },
      };
      await col.updateOne({ _id: d._id }, update);
      updated += 1;
    }

    return { updated, anomalies };
  },

  async verify(ctx) {
    const col = ctx.db.collection('disputes');
    const bad = await col.countDocuments({ reason: { $nin: Array.from(VALID_REASONS) } });
    return { ok: bad === 0, failures: bad > 0 ? [{ code: 'UNMAPPED_DISPUTE_REASON', count: bad }] : [] };
  },
};
