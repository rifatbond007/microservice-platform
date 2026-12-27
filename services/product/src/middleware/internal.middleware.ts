import { Request, Response, NextFunction } from 'express';
import { NotFoundError } from '@ecommerce/common';

/**
 * True when another service made the call itself. The gateway strips
 * x-internal-* from client requests, so this header cannot be forged there.
 */
export const isInternalCall = (req: Request): boolean => Boolean(req.headers['x-internal-service']);

/** Hides service-to-service endpoints from everything proxied by the gateway. */
export const requireInternal = (req: Request, _res: Response, next: NextFunction) => {
  next(isInternalCall(req) ? undefined : new NotFoundError('Route'));
};
