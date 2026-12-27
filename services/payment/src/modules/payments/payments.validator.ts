import { z } from 'zod';

export const processPaymentSchema = z.object({
  orderId: z.string().uuid(),
  paymentMethod: z.string().min(1).max(50),
  paymentMethodId: z.string().max(255).optional(),
  savePaymentMethod: z.boolean().optional(),
});

export const refundPaymentSchema = z.object({
  amount: z.number().positive().multipleOf(0.01, 'Amount can have at most 2 decimals').optional(),
  reason: z.string().trim().min(1).max(1000),
});

export const paymentIdSchema = z.object({
  id: z.string().uuid(),
});

export const orderIdParamSchema = z.object({
  orderId: z.string().uuid(),
});

/** Out-of-range limits are clamped to 1..100 rather than rejected. */
export const paymentQuerySchema = z.object({
  limit: z.coerce.number().int().default(10).transform((n) => Math.min(100, Math.max(1, n))),
  offset: z.coerce.number().int().default(0).transform((n) => Math.max(0, n)),
});
