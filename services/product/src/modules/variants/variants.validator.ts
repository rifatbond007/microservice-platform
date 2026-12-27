import { z } from 'zod';

const money = z.number().positive().max(9_999_999_999.99);

export const createProductVariantSchema = z.object({
  body: z.object({
    productId: z.string().uuid(),
    sku: z.string().min(1).max(50),
    name: z.string().min(1).max(255),
    price: money,
    compareAtPrice: money.optional(),
    costPerItem: money.optional(),
    inventoryQuantity: z.number().int().min(0).optional(),
    inventoryPolicy: z.enum(['deny', 'continue']).optional(),
    weight: z.number().positive().max(99_999_999.99).optional(),
    barcode: z.string().max(50).optional(),
    options: z.record(z.string()).optional(),
    isActive: z.boolean().optional(),
  }),
});

export const updateProductVariantSchema = z.object({
  body: z.object({
    sku: z.string().min(1).max(50).optional(),
    name: z.string().min(1).max(255).optional(),
    price: money.optional(),
    compareAtPrice: money.nullable().optional(),
    costPerItem: money.nullable().optional(),
    inventoryQuantity: z.number().int().min(0).optional(),
    inventoryPolicy: z.enum(['deny', 'continue']).optional(),
    weight: z.number().positive().max(99_999_999.99).nullable().optional(),
    barcode: z.string().max(50).nullable().optional(),
    options: z.record(z.string()).optional(),
    isActive: z.boolean().optional(),
  }),
});

export type CreateProductVariantInput = z.infer<typeof createProductVariantSchema>['body'];
export type UpdateProductVariantInput = z.infer<typeof updateProductVariantSchema>['body'];
