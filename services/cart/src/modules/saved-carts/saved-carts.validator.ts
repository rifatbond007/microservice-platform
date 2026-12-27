import { z } from 'zod';

const name = z.string().trim().min(1, 'Name is required').max(100);
const params = z.object({ id: z.string().uuid('Invalid cart ID') });

export const createSavedCartSchema = z.object({
  body: z.object({
    name,
    cartId: z.string().uuid('Invalid cart ID'),
  }),
});

export const updateSavedCartSchema = z.object({
  params,
  body: z.object({
    name,
    items: z
      .array(
        z.object({
          productId: z.string().uuid('Invalid product ID'),
          variantId: z.string().uuid().optional(),
          quantity: z.number().int().positive().max(999),
        })
      )
      .max(100)
      .optional(),
  }),
});

export const savedCartIdSchema = z.object({ params });

export type CreateSavedCartInput = z.infer<typeof createSavedCartSchema>['body'];
export type UpdateSavedCartInput = z.infer<typeof updateSavedCartSchema>['body'];
