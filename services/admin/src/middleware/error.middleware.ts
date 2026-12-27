import { Request, Response, NextFunction } from 'express';
import { AppError, isPrismaError, handlePrismaError } from '@ecommerce/common';
import { logger } from '../lib/logger';

export const errorHandler = (
  err: Error | AppError,
  req: Request,
  res: Response,
  _next: NextFunction
) => {
  const isAppError = err instanceof AppError;
  const known = isAppError ? err : isPrismaError(err) ? handlePrismaError(err) : undefined;
  const statusCode = known?.statusCode ?? 500;
  // Anything we did not raise ourselves may carry internals in its message.
  const exposable = known !== undefined && (isAppError || statusCode !== 500);

  logger[statusCode >= 500 ? 'error' : 'warn'](err.message, {
    path: req.path,
    method: req.method,
    statusCode,
    ...(statusCode >= 500 && { stack: err.stack }),
  });

  res.status(statusCode).json({
    success: false,
    error: {
      code: known?.errorCode ?? 'INTERNAL_ERROR',
      message: exposable ? known.message : 'An unexpected error occurred',
      ...(known?.details ? { details: known.details } : {}),
    },
  });
};

export const notFoundHandler = (req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.path} not found`,
    },
  });
};
