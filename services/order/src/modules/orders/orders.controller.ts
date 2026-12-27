import { Response, NextFunction } from 'express';
import { ordersService } from './orders.service';
import type { AuthenticatedRequest } from './orders.types';

/** Runs a handler and answers with the success envelope. Inputs are already validated. */
const respond =
  (status: number, handler: (req: AuthenticatedRequest) => unknown) =>
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.status(status).json({ success: true, data: await handler(req) });
    } catch (error) {
      next(error);
    }
  };

const page = (req: AuthenticatedRequest) =>
  req.query as unknown as { limit: number; offset: number; status?: any; search?: string };

export const ordersController = {
  getConfig: respond(200, () => ordersService.getConfig()),
  getOrders: respond(200, (req) => {
    const { limit, offset, status } = page(req);
    return ordersService.getOrdersByUserId(req.user!.userId, limit, offset, status);
  }),
  getSellerOrders: respond(200, (req) => {
    const { limit, offset } = page(req);
    return ordersService.getSellerOrders(req.user!.userId, limit, offset);
  }),
  getSellerStats: respond(200, (req) => ordersService.getSellerStats(req.user!.userId)),
  getOrderById: respond(200, (req) => ordersService.getOrderById(req.params.id, req.user!.userId)),
  getOrderByNumber: respond(200, (req) => ordersService.getOrderByNumber(req.params.orderNumber, req.user!.userId)),
  createOrder: respond(201, (req) => ordersService.createOrder(req.user!, req.body)),
  updateOrderStatus: respond(200, (req) => ordersService.updateOrderStatus(req.params.id, req.user!.userId, req.body)),
  cancelOrder: respond(200, (req) => ordersService.cancelOrder(req.params.id, req.user!.userId)),
  createReturn: respond(201, (req) => ordersService.createReturn(req.params.id, req.user!.userId, req.body)),

  getAdminOrders: respond(200, (req) => {
    const { limit, offset, status, search } = page(req);
    return ordersService.getAdminOrders({ status, search }, limit, offset);
  }),
  getAdminOrder: respond(200, (req) => ordersService.getAdminOrder(req.params.id)),
  cancelOrderAsAdmin: respond(200, (req) => ordersService.cancelOrderAsAdmin(req.params.id, req.user!.userId)),
};
