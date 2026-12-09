import { z } from 'zod';
import { objectId } from './common.js';

export const createOrderBody = z
  .object({
    orderId: objectId,
  })
  .strict();

export const verifyBody = z
  .object({
    razorpay_order_id: z.string().trim().min(1).max(64),
    razorpay_payment_id: z.string().trim().min(1).max(64),
    razorpay_signature: z.string().trim().min(1).max(256),
  })
  .strict();
