import { z } from 'zod';

/** The order service owns the list of statuses and the allowed transitions. */
export const updateOrderStatusSchema = z.object({
  status: z.string().min(1),
  note: z.string().max(1000).optional(),
});

export const orderQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  status: z.string().optional(),
  search: z.string().optional(),
});

export const orderStatsQuerySchema = z.object({
  period: z.enum(['day', 'week', 'month', 'year']).default('week'),
});

export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
export type OrderQueryInput = z.infer<typeof orderQuerySchema>;
