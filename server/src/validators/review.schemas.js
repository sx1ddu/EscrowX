import { z } from 'zod';
import { objectId } from './common.js';

export const addReviewBody = z
  .object({
    orderId: objectId,
    rating: z.coerce.number().int().min(1).max(5),
    comment: z.string().trim().max(1000).optional(),
    type: z.enum(['buyer_to_seller', 'seller_to_buyer']).default('buyer_to_seller'),
  })
  .strict();
