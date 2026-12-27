import { z } from 'zod';

const limit = z.coerce
  .number()
  .int()
  .catch(20)
  .transform((n) => Math.min(100, Math.max(1, n)));

export const sellerProductsSchema = z.object({
  query: z.object({ page: z.coerce.number().int().min(1).catch(1), limit }),
});

export const sellerOrdersSchema = z.object({
  query: z.object({ limit, offset: z.coerce.number().int().min(0).catch(0) }),
});
