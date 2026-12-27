import { callerOf } from '../../middleware';
import { audit } from '../../lib/audit';
import { idParam } from '../../utils/params';
import { respond } from '../../utils/respond';
import { validate, validateQuery } from '../../utils/validate';
import { ordersService } from './orders.service';
import { orderQuerySchema, orderStatsQuerySchema, updateOrderStatusSchema } from './orders.types';

export const ordersController = {
  getOrders: respond(async (req) =>
    ordersService.findAll(callerOf(req), validateQuery(orderQuerySchema, req.query))
  ),

  getOrderById: respond(async (req) => ordersService.findById(callerOf(req), idParam(req))),

  updateOrderStatus: respond(async (req) => {
    const id = idParam(req);
    const changes = validate(updateOrderStatusSchema, req.body);
    const order = await ordersService.updateStatus(callerOf(req), id, changes);
    await audit(req, { action: 'UPDATE_ORDER_STATUS', entityType: 'order', entityId: id, details: { changes } });
    return order;
  }),

  cancelOrder: respond(async (req) => {
    const id = idParam(req);
    const order = await ordersService.cancel(callerOf(req), id);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 500) : undefined;
    await audit(req, { action: 'CANCEL_ORDER', entityType: 'order', entityId: id, details: { reason } });
    return order;
  }),

  getStats: respond(async (req) =>
    ordersService.getStats(callerOf(req), validateQuery(orderStatsQuerySchema, req.query).period)
  ),
};
