import { z } from 'zod';
import { booleanParam, limitParam, pageParam } from '../../utils/validate';

const idParams = z.object({ id: z.string().uuid() });

// Upper bounds follow the column types, so a large value is a 400 and not a database error.
const money = z.number().positive().max(9_999_999_999.99);
const weight = z.number().positive().max(99_999_999.99);
/** A fraction: 0.2 means 20 %. */
const taxRate = z.number().min(0).max(1);
const stock = z.number().int().min(0).max(1_000_000_000);
const slug = z
  .string()
  .max(255)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'must be lowercase words joined by hyphens');

const createBody = z.object({
  sku: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(255),
  slug: slug.optional(),
  description: z.string().max(20_000).nullable().optional(),
  categoryId: z.string().uuid(),
  brandId: z.string().uuid().nullable().optional(),
  basePrice: money,
  compareAtPrice: money.nullable().optional(),
  costPerItem: money.nullable().optional(),
  weight: weight.nullable().optional(),
  requiresShipping: z.boolean().optional(),
  isTaxable: z.boolean().optional(),
  taxRate: taxRate.nullable().optional(),
  tags: z.array(z.string().max(50)).max(50).optional(),
  images: z.array(z.string().min(1).max(2000)).max(20).optional(),
  videoUrl: z.string().url().max(500).nullable().optional(),
  metaTitle: z.string().max(70).nullable().optional(),
  metaDescription: z.string().max(160).nullable().optional(),
  isActive: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
  stock: stock.optional(),
});

export const createProductSchema = z.object({ body: createBody });

export const updateProductSchema = z.object({ params: idParams, body: createBody.partial() });

export const productQuerySchema = z.object({
  query: z.object({
    page: pageParam,
    limit: limitParam(20),
    search: z.string().trim().max(200).optional(),
    categoryId: z.string().uuid().optional(),
    brandId: z.string().uuid().optional(),
    minPrice: z.coerce.number().min(0).optional(),
    maxPrice: z.coerce.number().min(0).optional(),
    isFeatured: booleanParam.optional(),
    onSale: booleanParam.optional(),
    sort: z.enum(['newest', 'price_asc', 'price_desc', 'popular', 'rating']).default('newest'),
    /** Ignored unless the caller is an admin. */
    isActive: z.union([booleanParam, z.literal('all')]).optional(),
  }),
});

export const sellerProductQuerySchema = z.object({
  query: z.object({ page: pageParam, limit: limitParam(20) }),
});

export const featuredQuerySchema = z.object({ query: z.object({ limit: limitParam(10) }) });

const orderId = z.string().min(1).max(64);

export const deductStockSchema = z.object({
  body: z.object({
    orderId,
    items: z
      .array(
        z.object({
          productId: z.string().uuid(),
          variantId: z.string().uuid().nullable().optional(),
          quantity: z.number().int().positive().max(1_000_000),
        })
      )
      .min(1)
      .max(200),
  }),
});

/** `items` is accepted for symmetry; what is restored comes from the recorded deduct. */
export const restoreStockSchema = z.object({
  body: z.object({ orderId, items: z.array(z.unknown()).optional() }),
});

export const updateRatingSchema = z.object({
  params: idParams,
  body: z.object({
    averageRating: z.number().min(0).max(5),
    reviewCount: z.number().int().min(0),
  }),
});

export type CreateProductInput = z.infer<typeof createProductSchema>['body'];
export type UpdateProductInput = z.infer<typeof updateProductSchema>['body'];
export type ProductQueryInput = z.infer<typeof productQuerySchema>['query'];
export type DeductStockInput = z.infer<typeof deductStockSchema>['body'];
