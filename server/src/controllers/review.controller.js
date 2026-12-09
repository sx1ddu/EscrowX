import * as ReviewService from '../services/review.service.js';
import { successResponse } from '../utils/apiResponse.js';

export const addReview = async (req, res) => {
  const { orderId, rating, comment, type } = req.valid.body;
  const review = await ReviewService.addReview({
    orderId,
    reviewerId: req.user._id,
    rating,
    comment,
    type,
  });
  return successResponse(res, 201, 'Review added successfully.', { review });
};

export const getUserReviews = async (req, res) => {
  const { cursor, limit } = req.valid.query;
  const result = await ReviewService.getUserReviews({
    userId: req.valid.params.userId,
    cursor,
    limit,
  });
  return successResponse(res, 200, 'Reviews fetched.', {
    reviews: result.items,
    nextCursor: result.nextCursor,
  });
};
