import { Request, Response, NextFunction } from 'express';
import { z, ZodError, ZodTypeAny } from 'zod';
import { ValidationError } from '@ecommerce/common';

const toValidationError = (error: ZodError) =>
  new ValidationError(error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(', '));

/** `?brandId=&page=2` means "no brand filter", not an invalid brand id. */
const dropEmpty = (query: Request['query']) =>
  Object.fromEntries(Object.entries(query).filter(([, value]) => value !== ''));

/** Validates one part of the request and puts the parsed value back on it. */
const validatePart = (part: 'body' | 'params' | 'query', schema: ZodTypeAny) => {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(part === 'query' ? dropEmpty(req.query) : req[part]);
    if (!result.success) return next(toValidationError(result.error));
    req[part] = result.data;
    next();
  };
};

export const validate = (schema: ZodTypeAny) => validatePart('body', schema);
export const validateParams = (schema: ZodTypeAny) => validatePart('params', schema);
export const validateQuery = (schema: ZodTypeAny) => validatePart('query', schema);

export const pageParam = z.coerce.number().int().min(1).default(1);

/** Page size, clamped to 1..100 instead of rejected. */
export const limitParam = (fallback: number) =>
  z.coerce
    .number()
    .int()
    .default(fallback)
    .transform((value) => Math.min(Math.max(value, 1), 100));
