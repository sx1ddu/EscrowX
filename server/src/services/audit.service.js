import AuditLog from '../models/auditLog.model.js';
import { getRequestContext } from '../middlewares/requestId.js';

const ALLOWED_SNAPSHOT_FIELDS = new Set([
  'status',
  'escrowStatus',
  'stateVersion',
  'amountInPaise',
  'feeInPaise',
  'sellerAmountInPaise',
  'balanceInPaise',
  'isBanned',
  'banReason',
  'resolution',
  'bankReference',
  'failureReason',
  'manualReference',
  'reason',
  'providerEventId',
  'razorpayPaymentId',
  'razorpayRefundId',
  'payoutId',
  'orderId',
  'accountKey',
]);

function pickSafeFields(obj) {
  if (!obj || typeof obj !== 'object') return undefined;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (ALLOWED_SNAPSHOT_FIELDS.has(k)) {
      out[k] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export async function writeAudit({ action, actor, target, before, after, requestId, ip }, session) {
  if (!session) {
    throw new Error('writeAudit requires a MongoDB session');
  }
  const ctx = getRequestContext();
  const [doc] = await AuditLog.create(
    [
      {
        action,
        actor,
        target: { type: target.type, id: String(target.id) },
        before: pickSafeFields(before),
        after: pickSafeFields(after),
        requestId: requestId || ctx.requestId,
        ip,
      },
    ],
    { session }
  );
  return doc;
}

export async function listAuditLogs({ action, targetType, targetId, actorId, cursor, limit = 20 } = {}) {
  const filter = {};
  if (action) filter.action = action;
  if (actorId) filter['actor.userId'] = actorId;
  if (targetType) filter['target.type'] = targetType;
  if (targetId) filter['target.id'] = String(targetId);
  if (cursor) filter._id = { $lt: cursor };

  const rows = await AuditLog.find(filter)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? items[items.length - 1]._id.toString() : null;
  return { items, nextCursor };
}
