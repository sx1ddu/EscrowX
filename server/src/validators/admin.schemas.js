import { z } from 'zod';
import { cursorQuery } from './common.js';
import { ESCROW_STATES } from '../services/escrowStateMachine.js';

export const banBody = z
  .object({
    banned: z.boolean(),
    reason: z.string().trim().min(5).max(300),
  })
  .strict();

export const adminUsersQuery = cursorQuery
  .extend({
    search: z.string().trim().max(100).optional(),
    role: z.enum(['buyer', 'seller', 'admin']).optional(),
  })
  .strict();

export const adminProductsQuery = cursorQuery
  .extend({
    status: z.enum(['active', 'sold', 'paused', 'deleted']).optional(),
  })
  .strict();

export const adminOrdersQuery = cursorQuery
  .extend({
    status: z.enum(Object.values(ESCROW_STATES)).optional(),
  })
  .strict();
