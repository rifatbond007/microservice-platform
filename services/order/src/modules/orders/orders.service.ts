import { randomBytes, randomUUID } from 'crypto';
import { Prisma } from '@prisma/order';
import { config } from '../../config';
import { orderRepository } from '../../repositories';
import type { ReturnLine, ReturnableItem } from '../../repositories/order.repository';
import { AppError, NotFoundError, ValidationError, ConflictError } from '@ecommerce/common';
import { eventBus } from '../../lib/events';
import { logger } from '../../lib/logger';
import { Caller, StockLine, clearCart, getAddress, getCart, getProduct, moveStock } from '../../lib/upstream';
import { roundMoney } from '../../utils/money';
import { presentAdminOrder, presentOrder, presentReturn, presentSellerOrder } from './orders.presenter';
import { SHIPPING_RATES, STATUS_TRANSITIONS } from './orders.types';
import type { CreateOrderInput, OrderStatus, UpdateOrderStatusInput, CreateReturnInput } from './orders.types';

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const ADDRESS_FIELDS = [
  'firstName', 'lastName', 'company', 'addressLine1', 'addressLine2',
  'city', 'state', 'postalCode', 'country', 'phone', 'deliveryInstructions',
];

/** Statuses from which `to` can be reached. */
const sourcesOf = (to: OrderStatus) =>
  (Object.keys(STATUS_TRANSITIONS) as OrderStatus[]).filter((from) => STATUS_TRANSITIONS[from].includes(to));

const stockLines = (items: { productId: string; variantId?: string | null; quantity: number }[]): StockLine[] =>
  items.map(({ productId, variantId, quantity }) => ({ productId, ...(variantId && { variantId }), quantity }));

export class OrdersService {
  private generateOrderNumber(): string {
    return `ORD-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString('hex').toUpperCase()}`;
  }

  /** Someone else's order is reported as missing. */
  private async ownedOrder(orderId: string, userId: string) {
    const order = await orderRepository.findById(orderId);
    if (order.userId !== userId) throw new NotFoundError('Order');
    return order;
  }

  getConfig() {
    return { taxRate: config.tax.rate, shipping: SHIPPING_RATES };
  }

  async getOrderById(orderId: string, userId: string) {
    return presentOrder(await this.ownedOrder(orderId, userId));
  }

  async getOrderByNumber(orderNumber: string, userId: string) {
    const order = await orderRepository.findByOrderNumber(orderNumber);
    if (order.userId !== userId) throw new NotFoundError('Order');
    return presentOrder(order);
  }

  async getOrdersByUserId(userId: string, limit: number, offset: number, status?: OrderStatus) {
    const { orders, total } = await orderRepository.findMany({ userId, status }, limit, offset);
    return { orders: orders.map(presentOrder), pagination: { total, limit, offset } };
  }

  async getSellerOrders(sellerId: string, limit: number, offset: number) {
    const { orders, total } = await orderRepository.findBySeller(sellerId, limit, offset);
    return { orders: orders.map(presentSellerOrder), pagination: { total, limit, offset } };
  }

  getSellerStats(sellerId: string) {
    return orderRepository.sellerStats(sellerId);
  }

  async getAdminOrders(filter: { status?: OrderStatus; search?: string }, limit: number, offset: number) {
    const { orders, total } = await orderRepository.findMany(filter, limit, offset);
    return { orders: orders.map(presentAdminOrder), pagination: { total, limit, offset } };
  }

  async getAdminOrder(orderId: string) {
    return presentAdminOrder(await orderRepository.findById(orderId));
  }

  async createOrder(caller: Caller, input: CreateOrderInput) {
    if (!(await orderRepository.lockCheckout(input.cartId))) {
      throw new ConflictError('This cart is already being checked out');
    }
    try {
      return await this.checkout(caller, input);
    } finally {
      await orderRepository.unlockCheckout(input.cartId).catch((error) =>
        logger.warn('Checkout lock not released; it will expire', { cartId: input.cartId, error: errorMessage(error) })
      );
    }
  }

  private async checkout(caller: Caller, input: CreateOrderInput) {
    const [cart, shippingAddress] = await Promise.all([
      getCart(caller, input.cartId),
      getAddress(caller, input.shippingAddressId),
      input.billingAddressId === input.shippingAddressId
        ? undefined
        : getAddress(caller, input.billingAddressId),
    ]);
    if (!cart?.items?.length) throw new ValidationError('Cart is empty');

    const items = await this.priceItems(cart.items);
    const shippingMethod = input.shippingMethod ?? 'standard';
    const subtotal = roundMoney(items.reduce((sum, item) => sum + item.totalPrice, 0));
    const taxTotal = roundMoney(subtotal * config.tax.rate);
    const shippingTotal = SHIPPING_RATES[shippingMethod];

    // The id exists before the order does: it is the stock idempotency key.
    const id = randomUUID();
    const lines = stockLines(items);
    let order;
    try {
      await moveStock('deduct', id, lines);
      order = await orderRepository.create({
        id,
        orderNumber: this.generateOrderNumber(),
        userId: caller.userId,
        userEmail: caller.email || null,
        cartId: input.cartId,
        subtotal,
        taxTotal,
        shippingTotal,
        total: roundMoney(subtotal + taxTotal + shippingTotal),
        shippingAddressId: input.shippingAddressId,
        billingAddressId: input.billingAddressId,
        shippingAddress: Object.fromEntries(
          ADDRESS_FIELDS.map((field) => [field, shippingAddress[field] ?? null])
        ) as Prisma.InputJsonObject,
        shippingMethod,
        notes: input.notes,
        items: { create: items },
        statusHistory: { create: { status: '', newStatus: 'pending', note: 'Order created' } },
      });
    } catch (error) {
      // After a clear refusal nothing was taken. After a timeout we cannot know,
      // and restoring an order that never deducted is a no-op.
      const refused = error instanceof AppError && error.statusCode < 500;
      if (!refused) await this.restoreStock(id, lines);
      throw error;
    }
    logger.info('Order created', { orderId: id, orderNumber: order.orderNumber, userId: caller.userId });

    eventBus.publish('order.created', {
      id,
      orderNumber: order.orderNumber,
      userId: order.userId,
      userEmail: order.userEmail,
      total: Number(order.total),
      currency: order.currency,
      items: items.map(({ productId, name, quantity, totalPrice }) => ({ productId, name, quantity, totalPrice })),
    });

    // The order stands even if the cart could not be emptied.
    await clearCart(caller, input.cartId).catch((error) =>
      logger.warn('Cart was not cleared after checkout', { cartId: input.cartId, error: errorMessage(error) })
    );
    return presentOrder(order);
  }

  /** Name, SKU and price come from the product service, never from the cart. */
  private async priceItems(cartItems: { productId: string; variantId?: string | null; quantity: number }[]) {
    const ids = [...new Set(cartItems.map((item) => item.productId))];
    const products = new Map(
      await Promise.all(ids.map(async (productId) => [productId, await getProduct(productId)] as const))
    );
    return cartItems.map((item) => {
      const product = products.get(item.productId);
      const variant = item.variantId
        ? product.variants?.find((v: { id: string; isActive?: boolean }) => v.id === item.variantId)
        : undefined;
      if (item.variantId && (!variant || variant.isActive === false)) throw new NotFoundError('Product variant');

      const unitPrice = Number(variant?.price ?? product.basePrice);
      if (!Number.isFinite(unitPrice)) throw new ConflictError(`${product.name} has no valid price`);
      return {
        productId: item.productId,
        variantId: item.variantId ?? null,
        sellerId: product.sellerId ?? null,
        sku: variant?.sku ?? product.sku,
        name: variant?.name ? `${product.name} - ${variant.name}` : product.name,
        imageUrl: product.images?.[0] ?? null,
        quantity: item.quantity,
        unitPrice,
        totalPrice: roundMoney(unitPrice * item.quantity),
      };
    });
  }

  /** Retried once. Never throws: the caller's own outcome is already decided. */
  private async restoreStock(orderId: string, lines: StockLine[]): Promise<void> {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        await moveStock('restore', orderId, lines);
        return;
      } catch (error) {
        logger.error('Stock restore failed', { orderId, attempt, lines, error: errorMessage(error) });
      }
    }
  }

  private publishStatus(order: { id: string; orderNumber: string; userId: string; userEmail: string | null; status: string }) {
    eventBus.publish('order.status_changed', {
      id: order.id,
      orderNumber: order.orderNumber,
      userId: order.userId,
      userEmail: order.userEmail,
      status: order.status,
    });
  }

  private async moveTo(
    orderId: string,
    from: readonly OrderStatus[],
    to: OrderStatus,
    changedBy: string,
    note?: string
  ) {
    const updated = await orderRepository.transition(orderId, from, to, changedBy, note);
    if (!updated) {
      const { status } = await orderRepository.findById(orderId);
      throw new ConflictError(`Cannot change order from ${status} to ${to}`);
    }
    if (to === 'cancelled') await this.restoreStock(orderId, stockLines(updated.items));
    this.publishStatus(updated);
    logger.info('Order status updated', { orderId, status: to, changedBy });
    return updated;
  }

  /** Admin only (enforced by the route). */
  async updateOrderStatus(orderId: string, adminId: string, input: UpdateOrderStatusInput) {
    await orderRepository.findById(orderId);
    return presentAdminOrder(await this.moveTo(orderId, sourcesOf(input.status), input.status, adminId, input.note));
  }

  /** Cancelling does not refund: an admin refunds a paid order through the payment service. */
  async cancelOrder(orderId: string, userId: string) {
    await this.ownedOrder(orderId, userId);
    return presentOrder(
      await this.moveTo(orderId, ['pending', 'confirmed'], 'cancelled', userId, 'Cancelled by customer')
    );
  }

  async cancelOrderAsAdmin(orderId: string, adminId: string) {
    return this.updateOrderStatus(orderId, adminId, { status: 'cancelled', note: 'Cancelled by admin' });
  }

  async createReturn(orderId: string, userId: string, input: CreateReturnInput) {
    const order = await this.ownedOrder(orderId, userId);
    if (order.status !== 'delivered') {
      throw new ValidationError('Can only return delivered orders');
    }

    const created = await orderRepository.createReturns(orderId, input.reason, (items) =>
      this.allocateReturns(items, input.items)
    );
    logger.info('Return created', { orderId, returnIds: created.map((row) => row.id) });
    return created.map(presentReturn);
  }

  /** Spreads requested quantities over the order lines, less what was already returned. */
  private allocateReturns(items: ReturnableItem[], requested: CreateReturnInput['items']): ReturnLine[] {
    const left = new Map(
      items.map((item) => [
        item.id,
        item.quantity - item.returns.filter((r) => r.status !== 'rejected').reduce((sum, r) => sum + r.quantity, 0),
      ])
    );
    const allocated: ReturnLine[] = [];
    for (const { productId, quantity } of requested) {
      const lines = items.filter((item) => item.productId === productId);
      if (lines.length === 0) throw new NotFoundError(`Order item for product ${productId}`);

      let needed = quantity;
      for (const line of lines) {
        const take = Math.min(needed, left.get(line.id)!);
        if (take <= 0) continue;
        left.set(line.id, left.get(line.id)! - take);
        needed -= take;
        allocated.push({ orderItemId: line.id, quantity: take });
      }
      if (needed > 0) {
        throw new ValidationError(`Return quantity exceeds what is left to return for product ${productId}`);
      }
    }
    return allocated;
  }

  /** Payment outcomes. Safe to receive more than once or late. */
  async handlePaymentEvent(routingKey: string, data: unknown): Promise<void> {
    const event = data as { orderId?: string; fullyRefunded?: boolean } | null;
    if (typeof event?.orderId !== 'string') throw new Error(`${routingKey} event has no orderId`);
    const { orderId } = event;

    if (routingKey === 'payment.failed') {
      await orderRepository.setFinancialStatus(orderId, ['pending'], 'failed');
    } else if (routingKey === 'payment.refunded') {
      const to = event.fullyRefunded ? 'refunded' : 'partially_refunded';
      await orderRepository.setFinancialStatus(orderId, ['pending', 'failed', 'paid', 'partially_refunded'], to);
    } else if (routingKey === 'payment.completed') {
      await orderRepository.setFinancialStatus(orderId, ['pending', 'failed'], 'paid');
      const confirmed = await orderRepository.transition(orderId, ['pending'], 'confirmed', 'payment-service', 'Payment received');
      if (confirmed) {
        this.publishStatus(confirmed);
      } else {
        const order = await orderRepository.findById(orderId);
        if (order.status === 'cancelled') logger.error('Payment received for a cancelled order; refund it', { orderId });
      }
    }
  }
}

export const ordersService = new OrdersService();
