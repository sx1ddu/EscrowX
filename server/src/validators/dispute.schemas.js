import { z } from 'zod';
import { objectId, cursorQuery } from './common.js';
import { DISPUTE_REASONS } from '../models/dispute.model.js';

export const DISPUTE_STATUSES = ['open', 'under_review', 'resolved_buyer', 'resolved_seller'];

export const raiseDisputeBody = z
  .object({
    orderId: objectId,
    reason: z.enum(DISPUTE_REASONS),
    description: z.string().trim().min(20).max(2000),
  })
  .strict();

export const listDisputesQuery = cursorQuery
  .extend({
    status: z.enum(DISPUTE_STATUSES).optional(),
  })
  .strict();

export const resolveDisputeBody = z
  .object({
    resolution: z.enum(['buyer', 'seller']),
    adminNotes: z.string().trim().min(10).max(2000),
  })
  .strict();
