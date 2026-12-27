import { z } from 'zod';

/** The product service owns the field rules; this only insists on an object. */
export const updateProductSchema = z.record(z.unknown());

export const toggleSchema = z.object({ value: z.boolean().optional() });

const flag = z.enum(['true', 'false']).or(z.literal('')).optional();

export const productQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().optional(),
  categoryId: z.string().optional(),
  brandId: z.string().optional(),
  minPrice: z.string().optional(),
  maxPrice: z.string().optional(),
  sort: z.string().optional(),
  isActive: flag,
  isFeatured: flag,
  onSale: flag,
});

export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type ProductQueryInput = z.infer<typeof productQuerySchema>;
