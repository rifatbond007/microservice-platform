import { z } from 'zod';
import { validateParams } from './validate';

const idSchema = z.object({ id: z.string().uuid() });

/** The `:id` of the route. It becomes part of an upstream path, so it must be a UUID. */
export const idParam = (req: { params: unknown }): string => validateParams(idSchema, req.params).id;
