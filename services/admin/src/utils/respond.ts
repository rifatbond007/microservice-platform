import { Response, NextFunction } from 'express';
import type { AuthRequest } from '../middleware';

/** Wraps an action into a handler that answers with the standard envelope. */
export const respond =
  (action: (req: AuthRequest) => Promise<unknown>) =>
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: (await action(req)) ?? null });
    } catch (error) {
      next(error);
    }
  };
