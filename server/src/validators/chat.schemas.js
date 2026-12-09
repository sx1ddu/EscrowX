import { z } from 'zod';
import { objectId } from './common.js';

export const startChatBody = z
  .object({
    recipientId: objectId,
    productId: objectId,
  })
  .strict();

export const sendMessageBody = z
  .object({
    content: z.string().trim().min(1).max(2000),
  })
  .strict();

export const messagesQuery = z
  .object({
    before: objectId.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(30),
  })
  .strict();
