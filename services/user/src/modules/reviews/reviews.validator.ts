import { z } from 'zod';

const imageUrl = z.string().url().regex(/^https?:\/\//i, 'Image URL must use http or https');

export const createReviewSchema = z.object({
  body: z.object({
    productId: z.string().uuid(),
    orderId: z.string().uuid().optional(),
    rating: z.number().int().min(1).max(5),
    title: z.string().trim().max(255).optional(),
    content: z.string().trim().min(1).max(5000),
    images: z.array(imageUrl).max(10).optional(),
  }),
});

export const updateReviewSchema = z.object({
  body: z.object({
    rating: z.number().int().min(1).max(5).optional(),
    title: z.string().trim().max(255).optional(),
    content: z.string().trim().min(1).max(5000).optional(),
    images: z.array(imageUrl).max(10).optional(),
  }),
});

export const reviewIdSchema = z.object({
  params: z.object({
    id: z.string().uuid(),
  }),
});

export const productIdSchema = z.object({
  params: z.object({
    productId: z.string().uuid(),
  }),
});

export const productReviewsSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).catch(1),
    limit: z.coerce.number().int().catch(10).transform((n) => Math.min(100, Math.max(1, n))),
  }),
});

export type CreateReviewInput = z.infer<typeof createReviewSchema>['body'];
export type UpdateReviewInput = z.infer<typeof updateReviewSchema>['body'];
