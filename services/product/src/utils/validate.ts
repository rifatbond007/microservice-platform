import { Request, Response, NextFunction } from 'express';
import { z, ZodError, ZodTypeAny } from 'zod';
import { ValidationError } from '@ecommerce/common';

const toValidationError = (error: ZodError) =>
  new ValidationError(error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(', '));

/** `?brandId=&page=2` means "no brand filter", not an invalid brand id. */
const dropEmpty = (query: Request['query']) =>
  Object.fromEntries(Object.entries(query).filter(([, value]) => value !== ''));

/** Validates `{ body, query, params }` and puts the parsed values back on the request. */
export const validate = (schema: ZodTypeAny) => {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse({
      body: req.body,
      query: dropEmpty(req.query),
      params: req.params,
    });
    if (!result.success) return next(toValidationError(result.error));
    const { body, query, params } = result.data;
    if (body !== undefined) req.body = body;
    if (query !== undefined) req.query = query;
    if (params !== undefined) req.params = params;
    next();
  };
};

export const pageParam = z.coerce.number().int().min(1).default(1);

/** Page size, clamped to 1..100 instead of rejected. */
export const limitParam = (fallback: number) =>
  z.coerce
    .number()
    .int()
    .default(fallback)
    .transform((value) => Math.min(Math.max(value, 1), 100));

export const booleanParam = z.enum(['true', 'false']).transform((value) => value === 'true');

const uuidParams = (name: string) => z.object({ params: z.object({ [name]: z.string().uuid() }) });

/** Rejects a malformed UUID path parameter with 400 before it reaches Postgres. */
export const validateId = (name = 'id') => validate(uuidParams(name));
