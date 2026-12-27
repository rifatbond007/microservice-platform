import { Response, NextFunction } from 'express';
import { sellersService } from './sellers.service';
import { AuthenticatedRequest, callerOf } from '../../middleware';

export class SellersController {
  async getSellerStatus(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const status = await sellersService.getSellerStatus(callerOf(req));
      res.status(200).json({ success: true, data: status });
    } catch (error) {
      next(error);
    }
  }

  async requestSeller(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      await sellersService.requestSeller(callerOf(req));
      res.status(200).json({
        success: true,
        message: 'Seller request submitted successfully',
      });
    } catch (error) {
      next(error);
    }
  }

  async getSellerRequests(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const requests = await sellersService.getSellerRequests(callerOf(req));
      res.status(200).json({ success: true, data: requests });
    } catch (error) {
      next(error);
    }
  }

  async approveSeller(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { userId } = req.params;
      await sellersService.approveSeller(callerOf(req), userId);
      res.status(200).json({
        success: true,
        message: 'Seller approved successfully',
      });
    } catch (error) {
      next(error);
    }
  }

  async rejectSeller(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { userId } = req.params;
      await sellersService.rejectSeller(callerOf(req), userId);
      res.status(200).json({
        success: true,
        message: 'Seller request rejected',
      });
    } catch (error) {
      next(error);
    }
  }

  async getProducts(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const data = await sellersService.getProducts(callerOf(req), req.query as unknown as { page: number; limit: number });
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async getOrders(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const data = await sellersService.getOrders(callerOf(req), req.query as unknown as { limit: number; offset: number });
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async getStats(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const data = await sellersService.getStats(callerOf(req));
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async getEarnings(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const data = await sellersService.getEarnings(callerOf(req));
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
}

export const sellersController = new SellersController();
