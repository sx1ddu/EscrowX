import { z } from 'zod';

const addressSchema = z
  .object({
    street: z.string().trim().max(200).optional(),
    city: z.string().trim().max(100).optional(),
    state: z.string().trim().max(100).optional(),
    pincode: z.string().trim().max(20).optional(),
  })
  .strict();

export const updateMeBody = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    bio: z.string().trim().max(500).optional(),
    address: addressSchema.optional(),
  })
  .strict();
