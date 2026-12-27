import { Response, NextFunction } from 'express';
import { paymentsService } from './payments.service';
import { AuthenticatedRequest } from '../../middleware';
import type { ProcessPaymentInput, RefundInput } from './payments.types';

export class PaymentsController {
  async getPaymentById(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const payment = await paymentsService.getPaymentById(req.user!, id);
      res.status(200).json({ success: true, data: payment });
    } catch (error) {
      next(error);
    }
  }

  async getPaymentByOrderId(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { orderId } = req.params;
      const payment = await paymentsService.getPaymentByOrderId(req.user!, orderId);
      res.status(200).json({ success: true, data: payment });
    } catch (error) {
      next(error);
    }
  }

  async getMyPayments(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.userId;
      const { limit, offset } = req.query as unknown as { limit: number; offset: number };
      const { payments, total } = await paymentsService.getPaymentsByUser(userId, limit, offset);
      res.status(200).json({ success: true, data: { payments, pagination: { total, limit, offset } } });
    } catch (error) {
      next(error);
    }
  }

  async processPayment(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const input: ProcessPaymentInput = req.body;
      const payment = await paymentsService.processPayment(req.user!, input);
      res.status(201).json({ success: true, data: payment });
    } catch (error) {
      next(error);
    }
  }

  async refundPayment(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const input: RefundInput = req.body;
      const payment = await paymentsService.refundPayment(req.user!.userId, id, input);
      res.status(200).json({ success: true, data: payment });
    } catch (error) {
      next(error);
    }
  }
}

export const paymentsController = new PaymentsController();
