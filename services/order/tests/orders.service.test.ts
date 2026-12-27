import { AppError, NotFoundError, ServiceUnavailableError } from '@ecommerce/common';

const repo: Record<string, jest.Mock> = {
  findById: jest.fn(),
  findByOrderNumber: jest.fn(),
  findMany: jest.fn(),
  findBySeller: jest.fn(),
  create: jest.fn(),
  transition: jest.fn(),
  setFinancialStatus: jest.fn(),
  createReturns: jest.fn(),
  lockCheckout: jest.fn(),
  unlockCheckout: jest.fn(),
};
const upstream: Record<string, jest.Mock> = {
  getCart: jest.fn(),
  clearCart: jest.fn(),
  getAddress: jest.fn(),
  getProduct: jest.fn(),
  moveStock: jest.fn(),
};
const publish = jest.fn();

jest.mock('../src/repositories', () => ({ orderRepository: repo }));
jest.mock('../src/lib/upstream', () => upstream);
jest.mock('../src/lib/events', () => ({ eventBus: { publish } }));
jest.mock('../src/lib/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));
jest.mock('../src/config', () => ({ config: { tax: { rate: 0.1 } } }));

import { ordersService } from '../src/modules/orders/orders.service';

const caller = { userId: 'u1', email: 'u@example.com', role: 'user' };
const input = { cartId: 'cart-1', shippingAddressId: 'a1', billingAddressId: 'a1' };
const row = (over: object = {}) => ({
  id: 'o1', orderNumber: 'ORD-1', userId: 'u1', userEmail: 'u@example.com', status: 'pending', financialStatus: 'pending',
  subtotal: '100.00', taxTotal: '10.00', shippingTotal: '0', discountTotal: '0', total: '110.00', currency: 'USD',
  items: [{ id: 'i1', productId: 'p1', variantId: null, quantity: 2, unitPrice: '50.00', totalPrice: '100.00' }],
  ...over,
});

beforeEach(() => {
  jest.resetAllMocks();
  repo.lockCheckout.mockResolvedValue(true);
  repo.unlockCheckout.mockResolvedValue(undefined);
  // The cart's own price is stale on purpose.
  upstream.getCart.mockResolvedValue({ items: [{ productId: 'p1', variantId: null, quantity: 2, unitPrice: 1, totalPrice: 2 }] });
  upstream.getAddress.mockResolvedValue({ firstName: 'A', city: 'Dhaka', userId: 'u1' });
  upstream.getProduct.mockResolvedValue({
    id: 'p1', sku: 'LAMP', name: 'Lamp', basePrice: 50, sellerId: 's1', images: ['a.png'], isActive: true,
    variants: [{ id: 'v1', sku: 'LAMP-R', name: 'Red', price: 60, isActive: true }],
  });
  upstream.moveStock.mockResolvedValue({});
  upstream.clearCart.mockResolvedValue({});
  repo.create.mockImplementation(async (data) => ({ ...row(), ...data, items: data.items.create, statusHistory: [] }));
});

describe('reading orders', () => {
  it('returns own orders with numeric money', async () => {
    repo.findById.mockResolvedValue(row());
    const order = await ordersService.getOrderById('o1', 'u1');
    expect(order).toMatchObject({ total: 110, subtotal: 100, items: [{ unitPrice: 50, totalPrice: 100 }] });
  });

  it("answers 404 for someone else's order", async () => {
    repo.findById.mockResolvedValue(row());
    repo.findByOrderNumber.mockResolvedValue(row());
    await expect(ordersService.getOrderById('o1', 'u2')).rejects.toMatchObject({ statusCode: 404 });
    await expect(ordersService.getOrderByNumber('ORD-1', 'u2')).rejects.toMatchObject({ statusCode: 404 });
    await expect(ordersService.cancelOrder('o1', 'u2')).rejects.toMatchObject({ statusCode: 404 });
    await expect(ordersService.createReturn('o1', 'u2', { reason: 'x', items: [] })).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.transition).not.toHaveBeenCalled();
  });

  it('lists orders with pagination and status filter', async () => {
    repo.findMany.mockResolvedValue({ orders: [row()], total: 1 });
    const result = await ordersService.getOrdersByUserId('u1', 10, 0, 'pending');
    expect(result.pagination).toEqual({ total: 1, limit: 10, offset: 0 });
    expect(repo.findMany).toHaveBeenCalledWith({ userId: 'u1', status: 'pending' }, 10, 0);
  });

  it("shows a seller the sum of their own lines, not the order's total", async () => {
    repo.findBySeller.mockResolvedValue({ orders: [row({ total: '999.00' })], total: 1 });
    const { orders } = await ordersService.getSellerOrders('s1', 10, 0);
    expect(orders[0].total).toBe(100);
    expect(orders[0]).not.toHaveProperty('shippingAddress');
  });
});

describe('createOrder', () => {
  it('refuses a second checkout of the same cart while one is running', async () => {
    repo.lockCheckout.mockResolvedValue(false);
    await expect(ordersService.createOrder(caller, input)).rejects.toMatchObject({ statusCode: 409 });
    expect(upstream.moveStock).not.toHaveBeenCalled();
    expect(repo.unlockCheckout).not.toHaveBeenCalled();
  });

  it('releases the checkout lock when creation fails', async () => {
    upstream.getCart.mockResolvedValueOnce({ items: [] });
    await expect(ordersService.createOrder(caller, input)).rejects.toThrow('Cart is empty');
    expect(repo.unlockCheckout).toHaveBeenCalledWith('cart-1');
  });

  it('prices from the product service, deducts stock, publishes and clears the cart', async () => {
    const order = await ordersService.createOrder(caller, { ...input, shippingMethod: 'express' });
    expect(order).toMatchObject({ subtotal: 100, taxTotal: 10, shippingTotal: 10, total: 120 });
    expect(order.items[0]).toMatchObject({ name: 'Lamp', sku: 'LAMP', imageUrl: 'a.png', unitPrice: 50 });
    expect(order.shippingAddress).toMatchObject({ city: 'Dhaka' });

    const created = repo.create.mock.calls[0][0];
    expect(upstream.moveStock).toHaveBeenCalledWith('deduct', created.id, [{ productId: 'p1', quantity: 2 }]);
    expect(created.items.create[0].sellerId).toBe('s1');
    expect(publish).toHaveBeenCalledWith('order.created', expect.objectContaining({ id: created.id, userEmail: 'u@example.com', total: 120 }));
    expect(upstream.clearCart).toHaveBeenCalledWith(caller, 'cart-1');
  });

  it('uses the variant price and rejects an unknown variant', async () => {
    upstream.getCart.mockResolvedValueOnce({ items: [{ productId: 'p1', variantId: 'v1', quantity: 1 }] });
    expect(await ordersService.createOrder(caller, input)).toMatchObject({ subtotal: 60, shippingTotal: 0 });
    upstream.getCart.mockResolvedValueOnce({ items: [{ productId: 'p1', variantId: 'nope', quantity: 1 }] });
    await expect(ordersService.createOrder(caller, input)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('rejects an empty cart before touching stock', async () => {
    upstream.getCart.mockResolvedValue({ items: [] });
    await expect(ordersService.createOrder(caller, input)).rejects.toThrow('Cart is empty');
    expect(upstream.moveStock).not.toHaveBeenCalled();
  });

  it("rejects an address that is not the caller's, billing included", async () => {
    upstream.getAddress.mockImplementation(async (_c, id) => {
      if (id === 'a2') throw new NotFoundError('Address');
      return {};
    });
    await expect(ordersService.createOrder(caller, { ...input, billingAddressId: 'a2' })).rejects.toThrow('Address not found');
    expect(upstream.moveStock).not.toHaveBeenCalled();
  });

  it('passes on insufficient stock without creating or restoring', async () => {
    upstream.moveStock.mockRejectedValue(new AppError(409, 'INSUFFICIENT_STOCK', 'Not enough stock'));
    await expect(ordersService.createOrder(caller, input)).rejects.toMatchObject({ errorCode: 'INSUFFICIENT_STOCK' });
    expect(repo.create).not.toHaveBeenCalled();
    expect(upstream.moveStock).toHaveBeenCalledTimes(1);
  });

  it('restores stock when the order cannot be saved', async () => {
    repo.create.mockRejectedValue(new Error('db down'));
    await expect(ordersService.createOrder(caller, input)).rejects.toThrow('db down');
    const [deduct, restore] = upstream.moveStock.mock.calls;
    expect(restore).toEqual(['restore', deduct[1], deduct[2]]);
    expect(publish).not.toHaveBeenCalled();
  });

  it('releases stock when the deduct outcome is unknown', async () => {
    upstream.moveStock.mockRejectedValueOnce(new ServiceUnavailableError('timeout'));
    await expect(ordersService.createOrder(caller, input)).rejects.toMatchObject({ statusCode: 503 });
    expect(upstream.moveStock.mock.calls[1][0]).toBe('restore');
  });

  it('keeps the order when the cart cannot be cleared', async () => {
    upstream.clearCart.mockRejectedValue(new Error('cart down'));
    await expect(ordersService.createOrder(caller, input)).resolves.toMatchObject({ total: 110 });
  });
});

describe('status changes', () => {
  it('cancels an own order from pending or confirmed and restores stock', async () => {
    repo.findById.mockResolvedValue(row());
    repo.transition.mockResolvedValue(row({ status: 'cancelled' }));
    await ordersService.cancelOrder('o1', 'u1');
    expect(repo.transition).toHaveBeenCalledWith('o1', ['pending', 'confirmed'], 'cancelled', 'u1', expect.any(String));
    expect(upstream.moveStock).toHaveBeenCalledWith('restore', 'o1', [{ productId: 'p1', quantity: 2 }]);
    expect(publish).toHaveBeenCalledWith('order.status_changed', expect.objectContaining({ status: 'cancelled' }));
  });

  it('answers 409 and leaves stock alone when the order moved on', async () => {
    repo.findById.mockResolvedValue(row({ status: 'shipped' }));
    repo.transition.mockResolvedValue(null);
    await expect(ordersService.cancelOrder('o1', 'u1')).rejects.toMatchObject({ statusCode: 409 });
    expect(upstream.moveStock).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it.each([
    ['confirmed', ['pending']],
    ['processing', ['confirmed']],
    ['shipped', ['processing']],
    ['delivered', ['shipped']],
    ['cancelled', ['pending', 'confirmed', 'processing']],
    ['pending', []],
  ] as const)('admin may set %s only from %j', async (to, from) => {
    repo.findById.mockResolvedValue(row());
    repo.transition.mockResolvedValue(row({ status: to }));
    await ordersService.updateOrderStatus('o1', 'admin-1', { status: to });
    expect(repo.transition).toHaveBeenCalledWith('o1', from, to, 'admin-1', undefined);
  });
});

describe('createReturn', () => {
  const lines = [
    { id: 'i1', productId: 'p1', quantity: 2, returns: [{ quantity: 1, status: 'requested' }] },
    { id: 'i2', productId: 'p1', quantity: 1, returns: [{ quantity: 1, status: 'rejected' }] },
  ];
  beforeEach(() => {
    repo.findById.mockResolvedValue(row({ status: 'delivered' }));
    repo.createReturns.mockImplementation(async (orderId, reason, allocate) =>
      allocate(lines).map((l: object, n: number) => ({ id: `r${n}`, orderId, reason, status: 'requested', ...l }))
    );
  });
  const give = (quantity: number, productId = 'p1') =>
    ordersService.createReturn('o1', 'u1', { reason: 'broken', items: [{ productId, quantity }] });

  it('spreads over lines and ignores rejected returns', async () => {
    expect((await give(2)).map((r) => [r.orderItemId, r.quantity])).toEqual([['i1', 1], ['i2', 1]]);
  });
  it('counts what was already returned', async () => {
    await expect(give(3)).rejects.toMatchObject({ statusCode: 400 });
  });
  it('rejects products that were not ordered', async () => {
    await expect(give(1, 'p9')).rejects.toMatchObject({ statusCode: 404 });
  });
  it('needs a delivered order', async () => {
    repo.findById.mockResolvedValue(row());
    await expect(give(1)).rejects.toThrow('Can only return delivered orders');
  });
});

describe('payment events', () => {
  it('completed marks paid and confirms', async () => {
    repo.transition.mockResolvedValue(row({ status: 'confirmed' }));
    await ordersService.handlePaymentEvent('payment.completed', { orderId: 'o1' });
    expect(repo.setFinancialStatus).toHaveBeenCalledWith('o1', ['pending', 'failed'], 'paid');
    expect(repo.transition).toHaveBeenCalledWith('o1', ['pending'], 'confirmed', 'payment-service', expect.any(String));
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('a repeated completed event publishes nothing', async () => {
    repo.transition.mockResolvedValue(null);
    repo.findById.mockResolvedValue(row({ status: 'confirmed' }));
    await ordersService.handlePaymentEvent('payment.completed', { orderId: 'o1' });
    expect(publish).not.toHaveBeenCalled();
  });

  it('failed only touches unpaid orders; refunds are full or partial', async () => {
    await ordersService.handlePaymentEvent('payment.failed', { orderId: 'o1' });
    expect(repo.setFinancialStatus).toHaveBeenLastCalledWith('o1', ['pending'], 'failed');
    await ordersService.handlePaymentEvent('payment.refunded', { orderId: 'o1', fullyRefunded: true });
    expect(repo.setFinancialStatus).toHaveBeenLastCalledWith('o1', expect.any(Array), 'refunded');
    await ordersService.handlePaymentEvent('payment.refunded', { orderId: 'o1', fullyRefunded: false });
    expect(repo.setFinancialStatus).toHaveBeenLastCalledWith('o1', expect.any(Array), 'partially_refunded');
  });

  it('throws on a malformed event so it is not acknowledged', async () => {
    await expect(ordersService.handlePaymentEvent('payment.completed', {})).rejects.toThrow('no orderId');
  });
});
