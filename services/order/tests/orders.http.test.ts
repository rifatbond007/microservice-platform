import http from 'http';
import { AddressInfo } from 'net';

const service: Record<string, jest.Mock> = {
  getConfig: jest.fn(() => ({ taxRate: 0.1 })),
  getOrdersByUserId: jest.fn(async () => ({ orders: [] })),
  getSellerOrders: jest.fn(async () => ({ orders: [] })),
  getAdminOrders: jest.fn(async () => ({ orders: [] })),
  updateOrderStatus: jest.fn(async () => ({})),
  createOrder: jest.fn(async () => ({})),
};
const adminStats = jest.fn(async (_since: Date) => ({ total: 0 }));
jest.mock('../src/modules/orders/orders.service', () => ({ ordersService: service }));
jest.mock('../src/repositories', () => ({ orderRepository: { adminStats }, prisma: {} }));
jest.mock('../src/repositories/prisma.client', () => ({ prisma: {}, default: {} }));

import { createApp } from '../src/app';
import { buildServiceRequest } from '../src/lib/inter-service';

const ID = '11111111-1111-4111-8111-111111111111';
let server: http.Server;
beforeAll((done) => { server = createApp().listen(0, done); });
afterAll((done) => { server.close(done); });
beforeEach(() => jest.clearAllMocks());

const send = async (method: string, path: string, role: string | null = 'user', body?: unknown, query?: Record<string, unknown>) => {
  const r = buildServiceRequest({ method, path: `/api/v1${path}`, query, body, ...(role && { user: { id: 'u1', role } }) });
  const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${r.url}`, { method: r.method, headers: r.headers, body: r.data });
  return { status: res.status, body: (await res.json()) as any };
};

it('rejects unsigned requests', async () => {
  const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/orders`, { headers: { 'x-user-id': 'u1' } });
  expect(res.status).toBe(401);
});

it('clamps limits and passes parsed numbers', async () => {
  expect((await send('GET', '/orders', 'user', undefined, { limit: 5000, offset: 5 })).status).toBe(200);
  expect(service.getOrdersByUserId).toHaveBeenCalledWith('u1', 100, 5, undefined);
  await send('GET', '/orders/seller', 'user', undefined, { limit: 0 });
  expect(service.getSellerOrders).toHaveBeenCalledWith('u1', 1, 0);
});

it('literal paths are not taken for order ids', async () => {
  expect((await send('GET', '/orders/config', null)).status).toBe(200);
  expect((await send('GET', '/orders/admin', 'admin')).status).toBe(200);
  expect((await send('GET', '/orders/not-a-uuid')).status).toBe(400);
});

it('admin routes answer 403 to users and 401 to nobody', async () => {
  for (const [method, path] of [['GET', '/orders/admin'], ['GET', '/orders/admin/stats'], ['GET', `/orders/admin/${ID}`], ['POST', `/orders/admin/${ID}/cancel`], ['PUT', `/orders/${ID}/status`]]) {
    expect((await send(method, path)).status).toBe(403);
    expect((await send(method, path, null)).status).toBe(401);
  }
});

it('validates status, period and shipping method', async () => {
  expect((await send('PUT', `/orders/${ID}/status`, 'admin', { status: 'lost' })).status).toBe(400);
  expect((await send('GET', '/orders/admin/stats', 'admin', undefined, { period: 'decade' })).status).toBe(400);
  expect((await send('GET', '/orders/admin/stats', 'admin')).status).toBe(200);
  const order = { cartId: ID, shippingAddressId: ID, billingAddressId: ID };
  expect((await send('POST', '/orders', 'user', { ...order, shippingMethod: 'teleport' })).status).toBe(400);
  expect((await send('POST', '/orders', 'user', { ...order, total: 1 })).status).toBe(201);
  expect(service.createOrder.mock.calls[0][1]).toEqual({ ...order, shippingMethod: 'standard' });
});
