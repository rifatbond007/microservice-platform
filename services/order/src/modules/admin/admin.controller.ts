import { Response, NextFunction } from 'express';
import { orderRepository } from '../../repositories';
import { AuthenticatedRequest } from '../../middleware';

export const PERIODS = ['day', 'week', 'month', 'year'] as const;
const PERIOD_DAYS: Record<(typeof PERIODS)[number], number> = { day: 1, week: 7, month: 30, year: 365 };

export class AdminController {
  /** GET /orders/admin/stats?period=week. The route validates `period`. */
  async getOrderStats(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const period = req.query.period as (typeof PERIODS)[number];
      const since = new Date(Date.now() - PERIOD_DAYS[period] * 24 * 60 * 60 * 1000);
      res.status(200).json({ success: true, data: await orderRepository.adminStats(since) });
    } catch (error) {
      next(error);
    }
  }
}

export const adminController = new AdminController();
