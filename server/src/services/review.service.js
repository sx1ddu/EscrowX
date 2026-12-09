import Review from '../models/review.model.js';
import User from '../models/user.model.js';
import Order from '../models/order.model.js';
import { Errors } from '../utils/errors.js';
import { assertObjectId } from '../utils/ids.js';
import { cursorQuery, toPage } from '../utils/pagination.js';

export async function addReview({ orderId, reviewerId, rating, comment, type = 'buyer_to_seller' }) {
  assertObjectId(orderId, 'orderId');
  assertObjectId(reviewerId, 'reviewerId');

  const order = await Order.findById(orderId).lean();
  if (!order) throw Errors.notFound('Order');
  if (order.escrowStatus !== 'released') {
    throw Errors.conflict(
      'INVALID_STATE_TRANSITION',
      'Reviews can only be submitted for released orders.',
      { currentStatus: order.escrowStatus }
    );
  }

  const uid = String(reviewerId);
  const isBuyer = String(order.buyer) === uid;
  const isSeller = String(order.seller) === uid;
  if (!isBuyer && !isSeller) {
    throw Errors.forbidden('You are not a participant in this order.');
  }

  if (type === 'buyer_to_seller' && !isBuyer) {
    throw Errors.forbidden('Only the buyer can submit a seller review.');
  }
  if (type === 'seller_to_buyer' && !isSeller) {
    throw Errors.forbidden('Only the seller can submit a buyer review.');
  }

  const revieweeId = type === 'buyer_to_seller' ? order.seller : order.buyer;
  let review;
  try {
    review = await Review.create({
      reviewer: reviewerId,
      reviewee: revieweeId,
      order: orderId,
      product: order.product,
      rating,
      comment: comment || '',
      type,
    });
  } catch (err) {
    if (err?.code === 11000) {
      throw Errors.conflict(
        'REVIEW_ALREADY_SUBMITTED',
        'A review of this type has already been submitted for this order.'
      );
    }
    throw err;
  }

  const agg = await Review.aggregate([
    { $match: { reviewee: revieweeId } },
    { $group: { _id: '$reviewee', avg: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  if (agg[0]) {
    await User.updateOne(
      { _id: revieweeId },
      {
        $set: {
          'rating.average': Number(agg[0].avg.toFixed(2)),
          'rating.count': agg[0].count,
        },
      }
    );
  }

  return review;
}

export async function getUserReviews({ userId, cursor, limit = 20 }) {
  assertObjectId(userId, 'userId');
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const rows = await Review.find(cursorQuery({ reviewee: userId }, cursor))
    .populate('reviewer', 'name avatar')
    .sort({ _id: -1 })
    .limit(safeLimit + 1)
    .lean();
  return toPage(rows, safeLimit);
}
