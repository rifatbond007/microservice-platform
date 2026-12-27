import { Request, Response, NextFunction } from 'express';
import { AppError, handlePrismaError, isPrismaError } from '@ecommerce/common';
import { logger } from '../lib/logger';

const isBodyParserError = (err: unknown): err is { status: number; message: string } => {
  const { status, type } = err as { status?: unknown; type?: unknown };
  return typeof status === 'number' && status >= 400 && status < 500 && typeof type === 'string';
};

/** Maps anything thrown to an AppError, or null when it is unexpected. */
const toAppError = (err: unknown): AppError | null => {
  if (err instanceof AppError) return err;
  if (isPrismaError(err)) {
    const mapped = handlePrismaError(err);
    // The generic mapping carries raw database text; keep that in the logs only.
    return mapped.errorCode === 'DATABASE_ERROR' ? null : mapped;
  }
  if (isBodyParserError(err)) {
    return err.status === 413
      ? new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large')
      : new AppError(err.status, 'BAD_REQUEST', 'Malformed request body');
  }
  return null;
};

export const errorHandler = (err: Error, req: Request, res: Response, _next: NextFunction) => {
  const appError = toAppError(err);

  if (!appError) {
    logger.error('Unhandled error', {
      error: err.message,
      stack: err.stack,
      path: req.path,
      method: req.method,
    });
    return res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
    });
  }

  logger.log(appError.statusCode >= 500 ? 'error' : 'warn', `${appError.errorCode}: ${appError.message}`, {
    statusCode: appError.statusCode,
    path: req.path,
    method: req.method,
  });
  return res.status(appError.statusCode).json({
    success: false,
    error: {
      code: appError.errorCode,
      message: appError.message,
      ...(appError.details ? { details: appError.details } : {}),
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
