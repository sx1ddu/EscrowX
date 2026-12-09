import Order from '../models/order.model.js';
import PaymentAttempt from '../models/paymentAttempt.model.js';
import Refund from '../models/refund.model.js';
import Dispute from '../models/dispute.model.js';
import { getBusinessConfig } from '../config/business.js';
import { calculateFee } from '../utils/money.js';
import { AppError, Errors } from '../utils/errors.js';
import { assertObjectId } from '../utils/ids.js';
import { cursorQuery, toPage } from '../utils/pagination.js';
import { runInTransaction } from '../db/transaction.js';
import { writeAudit } from './audit.service.js';
import { enqueueOutbox } from './outbox.service.js';
import { transitionOrder } from './escrowTransition.js';
import * as ProductService from './product.service.js';
import { bumpVersion } from './productCache.js';
import * as PaymentService from './payment.service.js';
import { toOrderDto } from './orderDto.js';
import logger from '../utils/logger.js';

export { toOrderDto };

const COUNTERPARTY_POPULATE = 'name avatar rating email';

/**
 * Creates a pending order and reserves the product atomically within a transaction.
 */
export async function createOrder({
  buyerId,
  productId,
  deliveryMethod = 'shipping',
  address,
  notes,
  now = new Date(),
}) {
  assertObjectId(buyerId, 'buyerId');
  assertObjectId(productId, 'productId');
  const cfg = getBusinessConfig();

  const order = await runInTransaction(async (session) => {
    const pendingCount = await Order.countDocuments({
      buyer: buyerId,
      escrowStatus: 'pending',
    }).session(session);

    if (pendingCount >= cfg.maxPendingOrdersPerBuyer) {
      throw new AppError(
        429,
        'TOO_MANY_PENDING_ORDERS',
        `You already have ${pendingCount} pending orders awaiting payment.`
      );
    }

    const product = await ProductService.claimForOrder(productId, buyerId, session);
    const { feeInPaise, sellerAmountInPaise } = calculateFee(
      product.priceInPaise,
      cfg.platformFeeBps
    );
    const reservedUntil = new Date(now.getTime() + cfg.reservationTtlMs);

    const [created] = await Order.create(
      [
        {
          buyer: buyerId,
          seller: product.seller,
          product: product._id,
          amountInPaise: product.priceInPaise,
          feeInPaise,
          sellerAmountInPaise,
          feeBps: cfg.platformFeeBps,
          escrowStatus: 'pending',
          reservedUntil,
          delivery: {
            method: deliveryMethod,
            address,
          },
          notes,
          timeline: [
            {
              status: 'pending',
              transitionId: 'create',
              message: 'Order placed. Awaiting payment.',
              actorKind: 'user',
              actorId: String(buyerId),
              at: now,
            },
          ],
        },
      ],
      { session }
    );

    await writeAudit(
      {
        action: 'ORDER_CREATED',
        actor: { kind: 'user', userId: String(buyerId), role: 'buyer' },
        target: { type: 'order', id: String(created._id) },
        after: {
          escrowStatus: 'pending',
          amountInPaise: created.amountInPaise,
          feeInPaise: created.feeInPaise,
          sellerAmountInPaise: created.sellerAmountInPaise,
        },
      },
      session
    );

    await enqueueOutbox(
      [
        {
          type: 'NOTIFY',
          payload: {
            userIds: [String(product.seller)],
            event: 'ORDER_PLACED',
            data: { orderId: String(created._id), status: 'pending' },
          },
          dedupeKey: `notify:order_placed:${created._id}`,
        },
        {
          type: 'INVALIDATE_PRODUCT_CACHE',
          payload: { productId: String(product._id) },
          dedupeKey: `cache_bump_order:${created._id}`,
        },
      ],
      session
    );

    return created;
  });

  await bumpVersion();
  const populated = await Order.findById(order._id)
    .populate('product', 'title images priceInPaise status')
    .populate('buyer seller', COUNTERPARTY_POPULATE)
    .lean();
  return toOrderDto(populated);
}

/**
 * Cancels a pending order (E-02), restores product availability, and cancels open attempts.
 */
export async function cancelOrder({ orderId, actorId, reason, now = new Date() }) {
  assertObjectId(orderId, 'orderId');
  assertObjectId(actorId, 'actorId');

  const cancelled = await runInTransaction(async (session) => {
    const existing = await Order.findById(orderId).session(session);
    if (!existing) throw Errors.notFound('Order');

    const isBuyer = existing.buyer.toString() === String(actorId);
    const isSeller = existing.seller.toString() === String(actorId);
    if (!isBuyer && !isSeller) {
      throw Errors.forbidden('Access denied.');
    }

    const updated = await transitionOrder({
      orderId: existing._id.toString(),
      transitionId: 'E-02',
      actor: {
        kind: 'user',
        userId: String(actorId),
        role: isBuyer ? 'buyer' : 'seller',
      },
      set: {
        cancelledAt: now,
        cancellationReason: isBuyer ? 'buyer_cancelled' : 'seller_cancelled',
        cancellationNote: reason || '',
      },
      message: reason ? `Cancelled: ${reason}` : 'Order cancelled.',
      now,
      session,
    });

    await ProductService.setAvailability(
      { productId: updated.product, to: 'active', expectedFrom: ['sold'] },
      session
    );
    await PaymentService.cancelOpenAttempts(updated._id, session);

    await writeAudit(
      {
        action: 'ORDER_CANCELLED',
        actor: {
          kind: 'user',
          userId: String(actorId),
          role: isBuyer ? 'buyer' : 'seller',
        },
        target: { type: 'order', id: String(updated._id) },
        before: { escrowStatus: existing.escrowStatus },
        after: { escrowStatus: updated.escrowStatus, reason },
      },
      session
    );

    await enqueueOutbox(
      [
        {
          type: 'NOTIFY',
          payload: {
            userIds: [String(updated.buyer), String(updated.seller)],
            event: 'ORDER_CANCELLED',
            data: { orderId: String(updated._id), status: 'cancelled' },
          },
          dedupeKey: `notify:order_cancelled:${updated._id}`,
        },
      ],
      session
    );

    return updated;
  });

  await bumpVersion();
  return toOrderDto(cancelled);
}

/**
 * Seller marks a funded order as delivered (E-04), setting auto-release and dispute deadlines.
 */
export async function markDelivered({ orderId, sellerId, trackingId, now = new Date() }) {
  assertObjectId(orderId, 'orderId');
  assertObjectId(sellerId, 'sellerId');
  const cfg = getBusinessConfig();
  const autoReleaseAt = new Date(now.getTime() + cfg.reviewWindowMs);
  const disputeDeadlineAt = autoReleaseAt;

  const updated = await runInTransaction(async (session) => {
    const existing = await Order.findById(orderId).session(session);
    if (!existing) throw Errors.notFound('Order');

    if (existing.seller.toString() !== String(sellerId)) {
      throw Errors.forbidden('Only the selling party can mark this order delivered.');
    }

    const transitioned = await transitionOrder({
      orderId: String(orderId),
      transitionId: 'E-04',
      actor: { kind: 'user', userId: String(sellerId), role: 'seller' },
      set: {
        deliveredAt: now,
        autoReleaseAt,
        disputeDeadlineAt,
        'delivery.deliveredAt': now,
        'delivery.trackingId': trackingId || '',
      },
      message: trackingId
        ? `Seller shipped order (Tracking: ${trackingId})`
        : 'Seller marked order as delivered.',
      now,
      session,
    });

    await writeAudit(
      {
        action: 'ORDER_DELIVERED',
        actor: { kind: 'user', userId: String(sellerId), role: 'seller' },
        target: { type: 'order', id: String(transitioned._id) },
        before: { escrowStatus: existing.escrowStatus },
        after: { escrowStatus: transitioned.escrowStatus },
      },
      session
    );

    await enqueueOutbox(
      [
        {
          type: 'NOTIFY',
          payload: {
            userIds: [String(transitioned.buyer), String(transitioned.seller)],
            event: 'ORDER_DELIVERED',
            data: { orderId: String(transitioned._id), status: 'delivered' },
          },
          dedupeKey: `notify:order_delivered:${transitioned._id}:${transitioned.stateVersion}`,
        },
        {
          type: 'SCHEDULE_AUTO_RELEASE',
          payload: {
            orderId: String(transitioned._id),
            autoReleaseAt,
            stateVersion: transitioned.stateVersion,
          },
          dedupeKey: `schedule_release:${transitioned._id}:${transitioned.stateVersion}`,
        },
      ],
      session
    );

    return transitioned;
  });

  return toOrderDto(updated);
}

/**
 * Sweeper: expires unpaid pending orders whose reservation TTL elapsed (E-03).
 */
export async function expireReservations({ now = new Date(), limit = 100 } = {}) {
  const candidates = await Order.find({
    escrowStatus: 'pending',
    reservedUntil: { $lte: now },
  })
    .select('_id')
    .limit(limit)
    .lean();

  let expired = 0;
  for (const candidate of candidates) {
    let didExpire = false;
    try {
      didExpire = await runInTransaction(async (session) => {
      const updated = await transitionOrder({
        orderId: String(candidate._id),
        transitionId: 'E-03',
        actor: { kind: 'system', job: 'expireReservations' },
        set: {
          cancelledAt: now,
          cancellationReason: 'reservation_expired',
        },
        message: 'Order reservation expired after unpaid timeout.',
        now,
        session,
        returnNullOnConflict: true,
      });

      if (!updated) return false;

      await ProductService.setAvailability(
        { productId: updated.product, to: 'active', expectedFrom: ['sold'] },
        session
      );
      await PaymentService.cancelOpenAttempts(updated._id, session);
      await writeAudit(
        {
          action: 'ORDER_RESERVATION_EXPIRED',
          actor: { kind: 'system', job: 'expireReservations' },
          target: { type: 'order', id: String(updated._id) },
          before: { escrowStatus: 'pending' },
          after: { escrowStatus: 'cancelled' },
        },
        session
      );
      await enqueueOutbox(
        [
          {
            type: 'NOTIFY',
            payload: {
              userIds: [String(updated.buyer), String(updated.seller)],
              event: 'ORDER_CANCELLED',
              data: {
                orderId: String(updated._id),
                status: 'cancelled',
                reason: 'reservation_expired',
              },
            },
            dedupeKey: `notify:order_expired:${updated._id}`,
          },
        ],
        session
      );
      return true;
      });
    } catch (err) {
      logger.error(`[expireReservations] order ${candidate._id} failed: ${err.message}`);
    }

    if (didExpire) expired += 1;
  }

  if (expired > 0) {
    await bumpVersion();
  }
  return { checked: candidates.length, expired };
}

/**
 * Reads order details for a participant or admin, omitting all sensitive counterparty fields.
 */
export async function getOrderForParticipant({ orderId, userId, role }) {
  assertObjectId(orderId, 'orderId');
  const order = await Order.findById(orderId)
    .populate('product', 'title images priceInPaise category condition status seller')
    .populate('buyer seller', COUNTERPARTY_POPULATE)
    .lean();

  if (!order) {
    throw Errors.notFound('Order');
  }

  const uid = String(userId);
  const isParty =
    String(order.buyer?._id || order.buyer) === uid ||
    String(order.seller?._id || order.seller) === uid;

  if (!isParty && role !== 'admin') {
    throw Errors.forbidden('Access denied.');
  }

  const [latestAttempt, refund, dispute] = await Promise.all([
    PaymentAttempt.findOne({ order: order._id })
      .sort({ createdAt: -1 })
      .select('status razorpayOrderId razorpayPaymentId amountInPaise capturedAt createdAt')
      .lean(),
    Refund.findOne({ order: order._id })
      .sort({ createdAt: -1 })
      .select('status amountInPaise reason razorpayRefundId manualReference createdAt processedAt')
      .lean(),
    Dispute.findOne({ order: order._id })
      .sort({ createdAt: -1 })
      .select('status reason resolution createdAt resolvedAt aiAssessment')
      .lean(),
  ]);

  return toOrderDto(order, {
    latestPaymentAttempt: latestAttempt || null,
    refund: refund || null,
    dispute: dispute || null,
  });
}

/**
 * Cursor-paginated order list for a buyer or seller.
 */
export async function listOrders({ userId, role = 'buyer', status, cursor, limit = 20 }) {
  assertObjectId(userId, 'userId');
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const filter = {
    ...(role === 'seller' ? { seller: userId } : { buyer: userId }),
    ...(status ? { escrowStatus: status } : {}),
  };

  const rows = await Order.find(cursorQuery(filter, cursor))
    .populate('product', 'title images priceInPaise status')
    .populate('buyer seller', COUNTERPARTY_POPULATE)
    .sort({ _id: -1 })
    .limit(safeLimit + 1)
    .lean();

  const page = toPage(rows, safeLimit);
  return {
    items: page.items.map((o) => toOrderDto(o)),
    nextCursor: page.nextCursor,
  };
}
