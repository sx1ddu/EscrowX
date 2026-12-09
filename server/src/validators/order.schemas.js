import { z } from 'zod';
import { objectId, cursorQuery } from './common.js';
import { ESCROW_STATES } from '../services/escrowStateMachine.js';

export const DELIVERY_METHODS = ['shipping', 'pickup', 'digital'];

const addressSchema = z
  .object({
    street: z.string().trim().min(2).max(200).optional(),
    city: z.string().trim().min(2).max(100),
    state: z.string().trim().min(2).max(100),
    pincode: z.string().trim().regex(/^\d{6}$/, 'Invalid 6-digit pincode'),
  })
  .strict();

export const placeOrderBody = z
  .object({
    productId: objectId,
    deliveryMethod: z.enum(DELIVERY_METHODS).default('shipping'),
    address: addressSchema.optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((b) => b.deliveryMethod !== 'shipping' || Boolean(b.address), {
    message: 'Address is required for shipping delivery',
    path: ['address'],
  });

export const listOrdersQuery = cursorQuery
  .extend({
    role: z.enum(['buyer', 'seller']).default('buyer'),
    status: z.enum(Object.values(ESCROW_STATES)).optional(),
  })
  .strict();

export const markDeliveredBody = z
  .object({
    trackingId: z.string().trim().max(100).optional(),
  })
  .strict();

export const cancelOrderBody = z
  .object({
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const sellerCancelBody = z
  .object({
    reason: z.string().trim().min(5).max(300),
  })
  .strict();

export const confirmBody = z
  .object({
    confirm: z.literal(true),
  })
  .strict();
