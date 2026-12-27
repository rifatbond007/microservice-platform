import { z } from 'zod';

export const updateProfileSchema = z.object({
  firstName: z.string().trim().min(1).max(100).optional(),
  lastName: z.string().trim().min(1).max(100).optional(),
  phone: z.string().max(20).optional(),
  avatarUrl: z
    .string()
    .url()
    .max(500)
    .regex(/^https?:\/\//i, 'Avatar URL must use http or https')
    .nullable()
    .optional(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
