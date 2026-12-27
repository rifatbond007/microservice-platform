import { config } from '../../config';
import { callService } from '../../lib/service-client';
import type { Caller } from '../../middleware';
import { adminLogRepository } from '../../repositories';
import type { DashboardStats } from './dashboard.types';

export class DashboardService {
  /** A source that fails is reported as null and listed in `unavailable`, never as zero. */
  async getStats(caller: Caller, period: DashboardStats['period']) {
    const sources = {
      users: { baseURL: config.authService.url, path: '/api/v1/auth/admin/stats' },
      products: { baseURL: config.productService.url, path: '/api/v1/products/admin/stats' },
      orders: { baseURL: config.orderService.url, path: '/api/v1/orders/admin/stats' },
    };
    const names = Object.keys(sources) as (keyof typeof sources)[];

    const [recent, ...results] = await Promise.all([
      adminLogRepository.findAll(10),
      ...names.map((name) =>
        callService<unknown>({ ...sources[name], method: 'GET', query: { period }, ...caller }).catch(
          () => null // already logged by callService
        )
      ),
    ]);

    const stats = Object.fromEntries(names.map((name, i) => [name, results[i] ?? null])) as Record<
      keyof typeof sources,
      unknown
    >;
    return {
      ...stats,
      recentActivity: recent.logs,
      unavailable: names.filter((name) => stats[name] === null),
    };
  }

  async getActivity(limit = 20) {
    return (await adminLogRepository.findAll(limit)).logs;
  }
}

export const dashboardService = new DashboardService();
