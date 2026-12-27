import { z } from 'zod';

// type, category and isPublic keep their stored value when left out.
export const settingSchema = z.object({
  key: z.string().trim().min(1).max(100),
  // Stored as text; `type` tells readers how to interpret it.
  value: z
    .unknown()
    .refine((value) => value !== undefined && value !== null, 'Required')
    .transform((value) => (typeof value === 'string' ? value : JSON.stringify(value)))
    .pipe(z.string().max(10_000)),
  type: z.enum(['string', 'number', 'boolean', 'json']).optional(),
  category: z.string().trim().min(1).max(100).optional(),
  isPublic: z.boolean().optional(),
});

export const updateSettingsSchema = z.object({
  settings: z.array(settingSchema).min(1).max(100),
});

export const settingQuerySchema = z.object({
  category: z.string().optional(),
});

export type SettingInput = z.infer<typeof settingSchema>;
export type SettingQueryInput = z.infer<typeof settingQuerySchema>;
