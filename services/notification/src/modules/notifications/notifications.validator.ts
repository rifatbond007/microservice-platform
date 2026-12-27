import { z } from 'zod';
import { limitParam } from '../../utils/validate';

export const notificationIdSchema = z.object({
  id: z.string().uuid(),
});

export const notificationQuerySchema = z.object({
  limit: limitParam(20),
  offset: z.coerce.number().int().min(0).default(0),
  unreadOnly: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
});

export type NotificationQuery = z.infer<typeof notificationQuerySchema>;
