import { z } from 'zod';
import { objectId } from './common.js';

export const PRODUCT_CATEGORIES = [
  'Electronics',
  'Clothing',
  'Books',
  'Furniture',
  'Vehicles',
  'Other',
];
export const PRODUCT_CONDITIONS = ['new', 'like-new', 'good', 'fair'];
export const PRODUCT_SORT_KEYS = ['newest', 'price_asc', 'price_desc'];

const locationSchema = z
  .object({
    city: z.string().trim().max(100).optional(),
    state: z.string().trim().max(100).optional(),
    pincode: z.string().trim().max(20).optional(),
  })
  .strict();

export const createProductBody = z
  .object({
    title: z.string().trim().min(3).max(100),
    description: z.string().trim().min(10).max(2000),
    priceInPaise: z.coerce.number().int().min(100).max(1_000_000_000),
    category: z.enum(PRODUCT_CATEGORIES),
    condition: z.enum(PRODUCT_CONDITIONS).default('good'),
    location: locationSchema.optional(),
    city: z.string().trim().max(100).optional(),
    state: z.string().trim().max(100).optional(),
    pincode: z.string().trim().max(20).optional(),
    tags: z
      .union([z.array(z.string().trim().max(50)).max(20), z.string().max(500)])
      .optional(),
    generateAiDescription: z.union([z.boolean(), z.enum(['true', 'false'])]).optional(),
  })
  .strict();

export const updateProductBody = z
  .object({
    title: z.string().trim().min(3).max(100).optional(),
    description: z.string().trim().min(10).max(2000).optional(),
    priceInPaise: z.coerce.number().int().min(100).max(1_000_000_000).optional(),
    category: z.enum(PRODUCT_CATEGORIES).optional(),
    condition: z.enum(PRODUCT_CONDITIONS).optional(),
    location: locationSchema.optional(),
    tags: z.array(z.string().trim().max(50)).max(20).optional(),
  })
  .strict();

export const productStatusBody = z
  .object({
    status: z.enum(['active', 'paused']),
  })
  .strict();

export const listProductsQuery = z
  .object({
    search: z.string().trim().max(100).optional(),
    category: z.enum(PRODUCT_CATEGORIES).optional(),
    minPriceInPaise: z.coerce.number().int().min(0).optional(),
    maxPriceInPaise: z.coerce.number().int().min(0).optional(),
    condition: z.enum(PRODUCT_CONDITIONS).optional(),
    seller: z.union([objectId, z.literal('me')]).optional(),
    status: z.enum(['active', 'sold', 'paused']).optional(),
    sort: z.enum(PRODUCT_SORT_KEYS).default('newest'),
    page: z.coerce.number().int().min(1).max(100).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(12),
  })
  .strict();
