import { z } from 'zod';

export const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

export const objectId = z
  .string()
  .trim()
  .regex(OBJECT_ID_RE, 'Must be a valid 24-character hex ObjectId');

export const paise = z
  .number()
  .int('Amount must be an integer in paise')
  .positive('Amount must be positive')
  .max(1_000_000_000, 'Amount exceeds maximum limit');

export const idParams = z.object({ id: objectId }).strict();
export const orderIdParams = z.object({ orderId: objectId }).strict();

export const cursorQuery = z
  .object({
    cursor: objectId.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
