import { config } from '../../config';
import { callService } from '../../lib/service-client';
import type { Caller } from '../../middleware';
import type {
  SellerEarnings,
  SellerOrderStats,
  SellerRequest,
  SellerStats,
  SellerStatusResponse,
} from './sellers.types';

const authCall = <T>(caller: Caller, method: string, path: string) =>
  callService<T>({ baseURL: config.authService.url, method, path: `/api/v1/auth${path}`, ...caller });

const orderStats = (caller: Caller) =>
  callService<SellerOrderStats>({
    baseURL: config.orderService.url,
    method: 'GET',
    path: '/api/v1/orders/seller/stats',
    ...caller,
  });

/** Seller state lives in auth, catalogue in product, sales in order. */
export class SellersService {
  getSellerStatus(caller: Caller) {
    return authCall<SellerStatusResponse>(caller, 'GET', '/seller/status');
  }

  async requestSeller(caller: Caller): Promise<void> {
    await authCall(caller, 'POST', '/seller/request');
  }

  getSellerRequests(caller: Caller) {
    return authCall<SellerRequest[]>(caller, 'GET', '/admin/seller-requests');
  }

  async approveSeller(caller: Caller, userId: string): Promise<void> {
    await authCall(caller, 'POST', `/admin/seller-requests/${userId}/approve`);
  }

  async rejectSeller(caller: Caller, userId: string): Promise<void> {
    await authCall(caller, 'POST', `/admin/seller-requests/${userId}/reject`);
  }

  getProducts(caller: Caller, query: { page: number; limit: number }) {
    return callService<{ products: unknown[]; pagination: { total: number } }>({
      baseURL: config.productService.url,
      method: 'GET',
      path: '/api/v1/products/seller/mine',
      query,
      ...caller,
    });
  }

  getOrders(caller: Caller, query: { limit: number; offset: number }) {
    return callService<{ orders: unknown[]; pagination: unknown }>({
      baseURL: config.orderService.url,
      method: 'GET',
      path: '/api/v1/orders/seller',
      query,
      ...caller,
    });
  }

  async getStats(caller: Caller): Promise<SellerStats> {
    const [products, { totalOrders, totalRevenue, pendingOrders }] = await Promise.all([
      this.getProducts(caller, { page: 1, limit: 1 }),
      orderStats(caller),
    ]);
    return { totalProducts: products.pagination.total, totalOrders, totalRevenue, pendingOrders };
  }

  async getEarnings(caller: Caller): Promise<SellerEarnings> {
    const { totalRevenue, paidRevenue, pendingRevenue } = await orderStats(caller);
    return { totalRevenue, paidRevenue, pendingRevenue };
  }
}

export const sellersService = new SellersService();
