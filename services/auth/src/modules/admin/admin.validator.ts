import { z } from 'zod';

const blankToUndefined = (value: unknown) => (value === '' ? undefined : value);

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).catch(1),
  limit: z.coerce.number().int().catch(20).transform((n) => Math.min(100, Math.max(1, n))),
  search: z.preprocess(blankToUndefined, z.string().trim().max(100).optional()),
  role: z.preprocess(blankToUndefined, z.enum(['user', 'admin']).optional()),
  sellerStatus: z.preprocess(
    blankToUndefined,
    z.enum(['NONE', 'PENDING', 'APPROVED', 'REJECTED']).optional()
  ),
});

export const userIdParamsSchema = z.object({ id: z.string().uuid() });
export const sellerParamsSchema = z.object({ userId: z.string().uuid() });

export const updateUserSchema = z.object({
  firstName: z.string().trim().min(1).max(100).optional(),
  lastName: z.string().trim().min(1).max(100).optional(),
  phone: z.string().max(20).optional(),
  role: z.enum(['user', 'admin']).optional(),
  isActive: z.boolean().optional(),
});

export const statsQuerySchema = z.object({
  period: z.enum(['day', 'week', 'month', 'year']).default('week'),
});

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type StatsPeriod = z.infer<typeof statsQuerySchema>['period'];
