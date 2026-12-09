import { z } from 'zod';
import { cursorQuery, paise } from './common.js';

export const idempotencyHeader = z
  .object({
    'idempotency-key': z.string().uuid('Idempotency-Key header must be a valid UUID'),
  })
  .passthrough();

export const payoutRequestBody = z
  .object({
    amountInPaise: paise,
    bankAccount: z
      .object({
        holderName: z
          .string()
          .trim()
          .regex(/^[A-Za-z .']{2,100}$/, 'Account holder name must be 2-100 letters/spaces'),
        ifsc: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Invalid IFSC code'),
        accountNumber: z
          .string()
          .trim()
          .regex(/^\d{9,18}$/, 'Account number must be 9-18 digits'),
        bankName: z.string().trim().max(80).optional(),
      })
      .strict(),
  })
  .strict();

export const cancelPayoutBody = z
  .object({
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const completePayoutBody = z
  .object({
    bankReference: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]{6,40}$/, 'Bank reference / UTR must be 6-40 alphanumeric chars'),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const failPayoutBody = z
  .object({
    failureReason: z.string().trim().min(10).max(300),
  })
  .strict();

export const rejectPayoutBody = z
  .object({
    reason: z.string().trim().min(10).max(300),
  })
  .strict();

export const manualSettleBody = z
  .object({
    reference: z.string().trim().min(4).max(100),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const adminPayoutsQuery = cursorQuery
  .extend({
    status: z.enum(['requested', 'processing', 'completed', 'failed', 'cancelled']).optional(),
  })
  .strict();

export const adminRefundsQuery = cursorQuery
  .extend({
    status: z.enum(['pending', 'processing', 'processed', 'failed', 'manual_settled']).optional(),
  })
  .strict();
