import { z } from 'zod';

const dateOfBirth = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid date');
const website = z
  .string()
  .url()
  .max(255)
  .regex(/^https?:\/\//i, 'Website must use http or https');

export const createProfileSchema = z.object({
  body: z.object({
    dateOfBirth: dateOfBirth.optional(),
    gender: z.string().max(20).optional(),
    language: z.string().max(10).optional(),
    timezone: z.string().max(50).optional(),
    currency: z.string().max(3).optional(),
    bio: z.string().max(2000).optional(),
    website: website.optional(),
    company: z.string().max(255).optional(),
    jobTitle: z.string().max(100).optional(),
    newsletterSubscribed: z.boolean().optional(),
    notificationPreferences: z.record(z.unknown()).optional(),
  }),
});

export const updateProfileSchema = z.object({
  body: z.object({
    dateOfBirth: dateOfBirth.nullable().optional(),
    gender: z.string().max(20).nullable().optional(),
    language: z.string().max(10).optional(),
    timezone: z.string().max(50).optional(),
    currency: z.string().max(3).optional(),
    bio: z.string().max(2000).nullable().optional(),
    website: website.nullable().optional(),
    company: z.string().max(255).nullable().optional(),
    jobTitle: z.string().max(100).nullable().optional(),
    newsletterSubscribed: z.boolean().optional(),
    notificationPreferences: z.record(z.unknown()).optional(),
  }),
});

export type CreateProfileInput = z.infer<typeof createProfileSchema>['body'];
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>['body'];
