import Order from '../models/order.model.js';
import Dispute from '../models/dispute.model.js';
import { ESCROW_STATES } from './escrowStateMachine.js';
import { transitionOrder } from './escrowTransition.js';
import * as EscrowService from './escrow.service.js';
import { writeAudit } from './audit.service.js';
import { enqueueOutbox } from './outbox.service.js';
import { runInTransaction } from '../db/transaction.js';
import { Errors } from '../utils/errors.js';
import { assertObjectId } from '../utils/ids.js';
import { cursorQuery, toPage } from '../utils/pagination.js';

/**
 * Raises a dispute on a funded or delivered order inside one transaction.
 * Enforces window check for delivered orders and single open dispute per order.
 */
export async function createDispute({ orderId, userId, reason, description, now = new Date() }) {
  assertObjectId(orderId, 'orderId');
  assertObjectId(userId, 'userId');

  const { dispute, order } = await runInTransaction(async (session) => {
    const existing = await Order.findById(orderId).session(session);
    if (!existing) throw Errors.notFound('Order');

    const isBuyer = existing.buyer.toString() === String(userId);
    const isSeller = existing.seller.toString() === String(userId);
    if (!isBuyer && !isSeller) {
      throw Errors.forbidden('Only the buyer or seller can dispute this order.');
    }

    if (
      existing.escrowStatus !== ESCROW_STATES.FUNDED &&
      existing.escrowStatus !== ESCROW_STATES.DELIVERED
    ) {
      throw Errors.invalidTransition(existing.escrowStatus);
    }

    if (
      existing.escrowStatus === ESCROW_STATES.DELIVERED &&
      existing.disputeDeadlineAt &&
      existing.disputeDeadlineAt <= now
    ) {
      throw Errors.conflict('DISPUTE_WINDOW_CLOSED', 'The dispute window for this order has closed.');
    }

    const transitionId =
      existing.escrowStatus === ESCROW_STATES.DELIVERED ? 'E-09' : 'E-08';
    const against = isBuyer ? existing.seller : existing.buyer;
    const actor = {
      kind: 'user',
      userId: String(userId),
      role: isBuyer ? 'buyer' : 'seller',
    };

    let createdDispute;
    try {
      [createdDispute] = await Dispute.create(
        [
          {
            order: existing._id,
            raisedBy: userId,
            against,
            reason,
            description,
            status: 'open',
            aiAssessment: { status: 'pending' },
          },
        ],
        { session }
      );
    } catch (err) {
      if (err?.code === 11000) {
        throw Errors.conflict('DISPUTE_ALREADY_OPEN', 'A dispute is already open for this order.');
      }
      throw err;
    }

    const updatedOrder = await transitionOrder({
      orderId: existing._id.toString(),
      transitionId,
      actor,
      set: { disputedAt: now },
      message: `Dispute raised: ${reason}`,
      now,
      session,
    });

    await writeAudit(
      {
        action: 'DISPUTE_CREATED',
        actor,
        target: { type: 'dispute', id: String(createdDispute._id) },
        after: { status: 'open', reason, orderId: String(existing._id) },
      },
      session
    );

    await enqueueOutbox(
      [
        {
          type: 'NOTIFY',
          payload: {
            userIds: [String(existing.buyer), String(existing.seller)],
            event: 'DISPUTE_RAISED',
            data: {
              disputeId: String(createdDispute._id),
              orderId: String(existing._id),
              status: 'disputed',
            },
          },
          dedupeKey: `notify:dispute_raised:${createdDispute._id}`,
        },
        {
          type: 'EMAIL',
          payload: {
            toUserId: String(userId),
            template: 'disputeRaised',
            data: String(createdDispute._id),
          },
          dedupeKey: `email:dispute_raised:${createdDispute._id}`,
        },
        {
          type: 'AI_SCORE_DISPUTE',
          payload: { disputeId: String(createdDispute._id) },
          dedupeKey: `ai_score:${createdDispute._id}`,
        },
      ],
      session
    );

    return { dispute: createdDispute, order: updatedOrder };
  });

  return { dispute, order };
}

/**
 * Admin moves dispute from open to under_review.
 */
export async function startReview({ disputeId, adminId, now = new Date() }) {
  assertObjectId(disputeId, 'disputeId');
  assertObjectId(adminId, 'adminId');

  return runInTransaction(async (session) => {
    const updated = await Dispute.findOneAndUpdate(
      { _id: disputeId, status: 'open' },
      { $set: { status: 'under_review', reviewedAt: now, reviewedBy: adminId } },
      { returnDocument: 'after', session }
    );

    if (!updated) {
      const exists = await Dispute.findById(disputeId).session(session).lean();
      if (!exists) throw Errors.notFound('Dispute');
      throw Errors.conflict('INVALID_STATE_TRANSITION', 'Dispute cannot be moved to under review.', {
        currentStatus: exists.status,
      });
    }

    await writeAudit(
      {
        action: 'DISPUTE_REVIEW_STARTED',
        actor: { kind: 'user', userId: String(adminId), role: 'admin' },
        target: { type: 'dispute', id: String(updated._id) },
        before: { status: 'open' },
        after: { status: 'under_review' },
      },
      session
    );

    return updated;
  });
}

/**
 * Admin resolves a dispute in favor of buyer (E-11 + REFUND_DECISION) or seller (E-10 + RELEASE).
 */
export async function resolveDispute({ disputeId, adminId, resolution, adminNotes, now = new Date() }) {
  assertObjectId(disputeId, 'disputeId');
  assertObjectId(adminId, 'adminId');
  if (!['buyer', 'seller'].includes(resolution)) {
    throw Errors.validation({ fieldErrors: { resolution: ['Must be "buyer" or "seller"'] } });
  }

  return runInTransaction(async (session) => {
    const targetStatus = resolution === 'buyer' ? 'resolved_buyer' : 'resolved_seller';
    const updatedDispute = await Dispute.findOneAndUpdate(
      { _id: disputeId, status: { $in: ['open', 'under_review'] } },
      {
        $set: {
          status: targetStatus,
          resolvedBy: adminId,
          resolvedAt: now,
          resolution,
          adminNotes: adminNotes || '',
        },
      },
      { returnDocument: 'after', session }
    );

    if (!updatedDispute) {
      const exists = await Dispute.findById(disputeId).session(session).lean();
      if (!exists) throw Errors.notFound('Dispute');
      throw Errors.conflict('FINANCIAL_OPERATION_CONFLICT', 'Dispute is already resolved.');
    }

    const actor = { kind: 'user', userId: String(adminId), role: 'admin' };
    const transitionId = resolution === 'buyer' ? 'E-11' : 'E-10';
    const setFields =
      resolution === 'buyer'
        ? { refundedAt: now, refundReason: 'dispute_resolved_buyer' }
        : { releasedAt: now, releaseReason: 'dispute_resolved_seller' };

    const updatedOrder = await transitionOrder({
      orderId: updatedDispute.order.toString(),
      transitionId,
      actor,
      set: setFields,
      message:
        resolution === 'buyer'
          ? 'Dispute resolved in favor of Buyer.'
          : 'Dispute resolved in favor of Seller.',
      now,
      session,
    });

    if (resolution === 'buyer') {
      await EscrowService.applyRefundDecision(updatedOrder, 'dispute_resolved_buyer', actor, session);
    } else {
      await EscrowService.applyRelease(updatedOrder, actor, session);
    }

    await writeAudit(
      {
        action: 'DISPUTE_RESOLVED',
        actor,
        target: { type: 'dispute', id: String(updatedDispute._id) },
        after: { status: targetStatus, resolution },
      },
      session
    );

    await enqueueOutbox(
      [
        {
          type: 'NOTIFY',
          payload: {
            userIds: [String(updatedOrder.buyer), String(updatedOrder.seller)],
            event: 'DISPUTE_RESOLVED',
            data: {
              orderId: String(updatedOrder._id),
              disputeId: String(updatedDispute._id),
              resolution,
              status: updatedOrder.escrowStatus,
              amountInPaise:
                resolution === 'buyer'
                  ? updatedOrder.amountInPaise
                  : updatedOrder.sellerAmountInPaise,
            },
          },
          dedupeKey: `notify:dispute_resolved:${updatedDispute._id}`,
        },
      ],
      session
    );

    return { dispute: updatedDispute, order: updatedOrder };
  });
}

/**
 * Lists disputes with cursor pagination (own disputes for parties, all for admin).
 */
export async function listDisputes({ userId, role, status, cursor, limit = 20 }) {
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const filter =
    role === 'admin'
      ? {}
      : { $or: [{ raisedBy: userId }, { against: userId }] };
  if (status) filter.status = status;

  const rows = await Dispute.find(cursorQuery(filter, cursor))
    .populate('raisedBy against', 'name email')
    .populate('order', 'amountInPaise escrowStatus')
    .sort({ _id: -1 })
    .limit(safeLimit + 1)
    .lean();

  return toPage(rows, safeLimit);
}

/**
 * Updates advisory AI assessment fields (AI job only; never modifies status/resolution).
 */
export async function setAiAssessment({ disputeId, score, model, status }) {
  assertObjectId(disputeId, 'disputeId');
  return Dispute.findByIdAndUpdate(
    disputeId,
    {
      $set: {
        ...(score !== undefined ? { 'aiAssessment.score': score } : {}),
        ...(model !== undefined ? { 'aiAssessment.model': model } : {}),
        ...(status !== undefined ? { 'aiAssessment.status': status } : {}),
      },
    },
    { returnDocument: 'after' }
  );
}
