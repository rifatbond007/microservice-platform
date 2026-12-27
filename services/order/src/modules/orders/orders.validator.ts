import { z } from 'zod';
import { ORDER_STATUSES } from './orders.types';

/** Out-of-range limits are clamped to 1..100 rather than rejected. */
export const paginationFields = {
  limit: z.coerce.number().int().default(10).transform((n) => Math.min(100, Math.max(1, n))),
  offset: z.coerce.number().int().default(0).transform((n) => Math.max(0, n)),
};

export const createOrderSchema = z.object({
  cartId: z.string().uuid(),
  shippingAddressId: z.string().uuid(),
  billingAddressId: z.string().uuid(),
  shippingMethod: z.enum(['standard', 'express']).default('standard'),
  notes: z.string().max(1000).optional(),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES),
  note: z.string().max(1000).optional(),
});

export const orderIdSchema = z.object({
  id: z.string().uuid(),
});

export const orderNumberSchema = z.object({
  orderNumber: z.string().min(1).max(50),
});

export const createReturnSchema = z.object({
  reason: z.string().trim().min(1).max(1000),
  items: z.array(z.object({
    productId: z.string().uuid(),
    quantity: z.number().int().positive(),
  })).min(1, 'At least one item is required').max(100),
});

export const orderQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  ...paginationFields,
});

export const sellerQuerySchema = z.object(paginationFields);
