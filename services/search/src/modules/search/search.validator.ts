import { z } from 'zod';
import { limitParam, pageParam } from '../../utils/validate';

export const searchQuerySchema = z.object({
  q: z.string().trim().max(200).default(''),
  category: z.string().max(100).optional(),
  brand: z.string().max(100).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sort: z.enum(['relevance', 'newest', 'price_asc', 'price_desc']).default('relevance'),
  page: pageParam,
  limit: limitParam(20),
});

export const suggestionsQuerySchema = z.object({
  q: z.string().trim().min(1).max(100),
  limit: limitParam(5),
});

export const trendingQuerySchema = z.object({ limit: limitParam(10) });

export const clickBodySchema = z.object({
  productId: z.string().uuid(),
  logId: z.string().uuid().optional(),
});

export const indexedProductSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  slug: z.string().nullish(),
  description: z.string().nullish(),
  categoryName: z.string().nullish(),
  brandName: z.string().nullish(),
  sku: z.string().nullish(),
  price: z.coerce.number(),
  imageUrl: z.string().nullish(),
  tags: z.array(z.string()).nullish().transform((tags) => tags ?? []),
  isActive: z.boolean().default(true),
});

export const deletedProductSchema = z.object({ id: z.string().uuid() });

export type SearchQuery = z.infer<typeof searchQuerySchema>;
