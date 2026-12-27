import { config } from '../../config';
import { callService } from '../../lib/service-client';
import type { Caller } from '../../middleware';
import type { OrderQueryInput, UpdateOrderStatusInput } from './orders.types';

const orderCall = (
  caller: Caller,
  method: string,
  path: string,
  extra: { query?: Record<string, unknown>; body?: unknown } = {}
) =>
  callService<unknown>({
    baseURL: config.orderService.url,
    method,
    path: `/api/v1/orders${path}`,
    ...extra,
    ...caller,
  });

/** Orders belong to the order service; this only forwards. */
export class OrdersService {
  findAll(caller: Caller, query: OrderQueryInput) {
    return orderCall(caller, 'GET', '/admin', { query });
  }

  findById(caller: Caller, id: string) {
    return orderCall(caller, 'GET', `/admin/${id}`);
  }

  updateStatus(caller: Caller, id: string, body: UpdateOrderStatusInput) {
    return orderCall(caller, 'PUT', `/${id}/status`, { body });
  }

  cancel(caller: Caller, id: string) {
    return orderCall(caller, 'POST', `/admin/${id}/cancel`);
  }

  getStats(caller: Caller, period: string) {
    return orderCall(caller, 'GET', '/admin/stats', { query: { period } });
  }
}

export const ordersService = new OrdersService();
