import { z } from 'zod';
import { objectId, paise } from './common.js';
import { isValidAccountKey } from '../services/ledgerAccounts.js';

const postingSchema = z
  .object({
    accountKey: z.string().refine(isValidAccountKey, 'Invalid ledger accountKey'),
    side: z.enum(['debit', 'credit']),
    amountInPaise: paise,
    userId: objectId.optional(),
    orderId: objectId.optional(),
    refundId: objectId.optional(),
    payoutId: objectId.optional(),
  })
  .strict();

export const journalEntrySchema = z
  .object({
    idempotencyKey: z.string().min(3).max(200),
    eventType: z.enum([
      'FUND',
      'RELEASE',
      'REFUND_DECISION',
      'ORPHAN_CAPTURE',
      'REFUND_SETTLED',
      'PAYOUT_REQUESTED',
      'PAYOUT_COMPLETED',
      'PAYOUT_REVERSED',
      'OPENING_BALANCE',
      'REVERSAL',
      'ADJUSTMENT',
    ]),
    postings: z.array(postingSchema).min(2),
    currency: z.literal('INR').default('INR'),
    refs: z
      .object({
        orderId: objectId.optional(),
        paymentAttemptId: objectId.optional(),
        refundId: objectId.optional(),
        payoutId: objectId.optional(),
        disputeId: objectId.optional(),
        paymentEventId: objectId.optional(),
        reversalOf: objectId.optional(),
      })
      .strict()
      .optional()
      .default({}),
    actor: z
      .object({
        kind: z.enum(['user', 'system']),
        userId: objectId.optional(),
        role: z.enum(['buyer', 'seller', 'admin']).optional(),
        job: z.string().min(1).max(100).optional(),
      })
      .strict(),
    memo: z.string().max(200).optional(),
  })
  .strict()
  .refine(
    (entry) => {
      let debits = 0;
      let credits = 0;
      for (const p of entry.postings) {
        if (p.side === 'debit') debits += p.amountInPaise;
        else credits += p.amountInPaise;
      }
      return debits > 0 && debits === credits;
    },
    { message: 'Journal entry must balance (sum of debits must equal sum of credits)' }
  );

export const reconQuery = z
  .object({
    checks: z.string().trim().max(100).optional(),
  })
  .strict();

export const rebuildBody = z
  .object({
    accountKey: z.string().refine(isValidAccountKey, 'Invalid ledger accountKey'),
  })
  .strict();

export const correctionBody = z
  .object({
    originalEntryId: objectId,
    adjustment: z
      .object({
        postings: z.array(postingSchema).min(2),
      })
      .strict()
      .optional(),
    reason: z.string().trim().min(20).max(500),
  })
  .strict();
