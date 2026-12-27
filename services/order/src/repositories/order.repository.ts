import { Prisma } from '@prisma/order';
import prisma from './prisma.client';
import { NotFoundError } from '@ecommerce/common';

const detailInclude = {
  items: { include: { returns: true } },
  statusHistory: { orderBy: { createdAt: 'desc' as const } },
  returns: true,
};

export interface OrderFilter {
  userId?: string;
  status?: string;
  search?: string;
}

export interface ReturnLine {
  orderItemId: string;
  quantity: number;
}

export interface ReturnableItem {
  id: string;
  productId: string;
  quantity: number;
  returns: { quantity: number; status: string }[];
}

const whereFrom = ({ userId, status, search }: OrderFilter): Prisma.OrderWhereInput => ({
  userId,
  status,
  ...(search && {
    OR: [
      { orderNumber: { contains: search, mode: 'insensitive' } },
      { userEmail: { contains: search, mode: 'insensitive' } },
    ],
  }),
});

/** Orders whose money counts as revenue. */
const earning: Prisma.OrderWhereInput = {
  status: { not: 'cancelled' },
  financialStatus: { not: 'refunded' },
};

export class OrderRepository {
  /** Returns false when the cart is already being checked out. A lock left by a crash expires. */
  async lockCheckout(cartId: string): Promise<boolean> {
    const rows = await prisma.$executeRaw`
      INSERT INTO checkout_locks (cart_id, created_at) VALUES (${cartId}, now())
      ON CONFLICT (cart_id) DO UPDATE SET created_at = now()
      WHERE checkout_locks.created_at < now() - interval '2 minutes'`;
    return rows === 1;
  }

  async unlockCheckout(cartId: string): Promise<void> {
    await prisma.checkoutLock.deleteMany({ where: { cartId } });
  }

  async findById(orderId: string) {
    const order = await prisma.order.findUnique({ where: { id: orderId }, include: detailInclude });
    if (!order) throw new NotFoundError('Order');
    return order;
  }

  async findByOrderNumber(orderNumber: string) {
    const order = await prisma.order.findUnique({ where: { orderNumber }, include: detailInclude });
    if (!order) throw new NotFoundError('Order');
    return order;
  }

  async findMany(filter: OrderFilter, limit: number, offset: number) {
    const where = whereFrom(filter);
    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: { items: true },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      prisma.order.count({ where }),
    ]);
    return { orders, total };
  }

  async create(data: Prisma.OrderCreateInput) {
    return prisma.order.create({ data, include: { items: true, statusHistory: true } });
  }

  /**
   * Moves an order to `to` only if it is still in one of `from`, and records
   * the change. Returns null when another request got there first.
   */
  async transition(orderId: string, from: readonly string[], to: string, changedBy?: string, note?: string) {
    return prisma.$transaction(async (tx) => {
      const [current] = await tx.$queryRaw<{ status: string }[]>`
        SELECT status FROM orders WHERE id = ${orderId} FOR UPDATE`;
      if (!current || !from.includes(current.status)) return null;

      return tx.order.update({
        where: { id: orderId },
        data: {
          status: to,
          ...(to === 'cancelled' && { cancelledAt: new Date() }),
          ...(to === 'shipped' && { fulfillmentStatus: 'fulfilled' }),
          ...(to === 'delivered' && { completedAt: new Date() }),
          statusHistory: { create: { status: current.status, newStatus: to, changedBy, note } },
        },
        include: detailInclude,
      });
    });
  }

  /** Conditional, so late or repeated payment events cannot undo a newer state. */
  async setFinancialStatus(orderId: string, from: readonly string[], to: string): Promise<boolean> {
    const { count } = await prisma.order.updateMany({
      where: { id: orderId, financialStatus: { in: [...from] } },
      data: { financialStatus: to },
    });
    return count === 1;
  }

  /** The order row is locked, so parallel requests cannot return an item twice. */
  async createReturns(orderId: string, reason: string, allocate: (items: ReturnableItem[]) => ReturnLine[]) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
      const items = await tx.orderItem.findMany({ where: { orderId }, include: { returns: true } });
      const created = [];
      for (const line of allocate(items)) {
        created.push(await tx.return.create({ data: { orderId, reason, ...line } }));
      }
      return created;
    });
  }

  async findBySeller(sellerId: string, limit: number, offset: number) {
    const where: Prisma.OrderWhereInput = { items: { some: { sellerId } } };
    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: { items: { where: { sellerId } } },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      prisma.order.count({ where }),
    ]);
    return { orders, total };
  }

  async sellerStats(sellerId: string) {
    const revenue = async (order: Prisma.OrderWhereInput) => {
      const { _sum } = await prisma.orderItem.aggregate({ where: { sellerId, order }, _sum: { totalPrice: true } });
      return Number(_sum.totalPrice ?? 0);
    };
    const sold: Prisma.OrderWhereInput = { items: { some: { sellerId } } };
    const [totalOrders, pendingOrders, totalRevenue, paidRevenue] = await Promise.all([
      prisma.order.count({ where: { ...sold, status: { not: 'cancelled' } } }),
      prisma.order.count({ where: { ...sold, status: 'pending' } }),
      revenue(earning),
      revenue({ status: { not: 'cancelled' }, financialStatus: { in: ['paid', 'partially_refunded'] } }),
    ]);
    return {
      totalOrders,
      totalRevenue,
      paidRevenue,
      pendingRevenue: Math.round((totalRevenue - paidRevenue) * 100) / 100,
      pendingOrders,
    };
  }

  async adminStats(since: Date) {
    const recent: Prisma.OrderWhereInput = { createdAt: { gte: since } };
    // created_at is a UTC timestamp without time zone, so compare it as one.
    const sinceUtc = since.toISOString().replace('Z', '');
    const [total, fresh, revenue, breakdown, series] = await Promise.all([
      prisma.order.count(),
      prisma.order.count({ where: recent }),
      prisma.order.aggregate({ where: { ...recent, ...earning }, _sum: { total: true } }),
      prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.$queryRaw<{ date: string; revenue: number; orders: number }[]>`
        SELECT to_char(created_at, 'YYYY-MM-DD') AS date,
               SUM(total)::float8 AS revenue,
               COUNT(*)::int AS orders
        FROM orders
        WHERE created_at >= ${sinceUtc}::text::timestamp
          AND status <> 'cancelled' AND financial_status <> 'refunded'
        GROUP BY 1 ORDER BY 1`,
    ]);
    return {
      total,
      new: fresh,
      revenue: Number(revenue._sum.total ?? 0),
      revenueSeries: series,
      statusBreakdown: breakdown.map((row) => ({ status: row.status, count: row._count._all })),
    };
  }
}

export const orderRepository = new OrderRepository();
