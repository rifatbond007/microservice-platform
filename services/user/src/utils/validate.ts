import { ZodSchema } from 'zod';
import { Request, Response, NextFunction } from 'express';
import { ValidationError } from '@ecommerce/common';

/**
 * Schemas wrap their part of the request, e.g. `z.object({ body: ... })`.
 * The parsed value replaces the original, so fields the schema does not name
 * never reach a controller.
 */
const validatePart =
  (part: 'body' | 'params' | 'query') =>
  (schema: ZodSchema) =>
  (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse({ [part]: req[part] });
    if (!result.success) {
      const errors = result.error.errors.map((err) => ({
        field: err.path.join('.'),
        message: err.message,
      }));
      return next(new ValidationError('Validation failed', { errors }));
    }
    req[part] = result.data[part];
    return next();
  };

export const validate = validatePart('body');
export const validateParams = validatePart('params');
export const validateQuery = validatePart('query');
