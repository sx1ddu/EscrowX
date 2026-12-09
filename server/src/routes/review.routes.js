import { z } from 'zod';
import express from 'express';
import { addReview, getUserReviews } from '../controllers/review.controller.js';
import { protect } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.js';
import { cursorQuery, objectId } from '../validators/common.js';
import { addReviewBody } from '../validators/review.schemas.js';

const userIdParams = z.object({ userId: objectId }).strict();

const router = express.Router();
router.post('/', protect, validate({ body: addReviewBody }), addReview);
router.get('/:userId', validate({ params: userIdParams, query: cursorQuery }), getUserReviews);
export default router;
