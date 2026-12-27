import http from 'http';
import type { AddressInfo } from 'net';
import { admin, productRow, seller } from './helpers';

const SECRET = 'test-secret-do-not-use-in-prod';
process.env.INTER_SERVICE_SECRET = SECRET;

const mockPrisma = {
  $queryRaw: jest.fn(),
  product: { findUnique: jest.fn(), findMany: jest.fn(), count: jest.fn(), create: jest.fn(), fields: {} },
  category: { findMany: jest.fn(), create: jest.fn() },
  brand: { create: jest.fn() },
};
jest.mock('../src/repositories/prisma.client', () => ({ __esModule: true, default: mockPrisma }));
jest.mock('@ecommerce/events', () => ({ createEventBus: () => ({ publish: jest.fn() }) }));

const mockMe = jest.fn();
jest.mock('axios', () => ({
  __esModule: true,
  default: { get: (...args: unknown[]) => mockMe(...args), isAxiosError: () => false },
}));

import { createApp } from '../src/app';
import { buildServiceRequest } from '../src/lib/inter-service';

let server: http.Server;
beforeAll((done) => {
  server = createApp().listen(0, done);
});
afterAll((done) => {
  server.close(done);
});
beforeEach(() => {
  jest.resetAllMocks();
  mockPrisma.product.findMany.mockResolvedValue([]);
  mockPrisma.product.count.mockResolvedValue(0);
});

interface Options {
  body?: unknown;
  token?: string;
  user?: { id: string; role?: string };
  internal?: boolean;
}
const call = async (method: string, path: string, { body, token, user, internal }: Options = {}) => {
  const { url, data, headers } = buildServiceRequest({
    method,
    path: `/api/v1${path}`,
    body,
    user,
    authorization: token && `Bearer ${token}`,
  });
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}${url}`, {
    method,
    body: data,
    headers: { ...headers, ...(internal ? { 'x-internal-service': 'test' } : {}) },
  });
  return { status: response.status, json: (await response.json()) as any };
};

it('parses filters, clamps the limit and forces active products for the public', async () => {
  const { status, json } = await call(
    'GET',
    '/products?limit=5000&page=2&isFeatured=true&isActive=false&minPrice=5&brandId=&sort=price_asc'
  );
  expect(status).toBe(200);
  expect(json.data.pagination).toEqual({ page: 2, limit: 100, total: 0, totalPages: 0 });
  expect(mockPrisma.product.findMany.mock.calls[0][0]).toMatchObject({
    take: 100,
    skip: 100,
    where: { isActive: true, isFeatured: true, basePrice: { gte: 5 } },
    orderBy: [{ basePrice: 'asc' }, { id: 'asc' }],
  });
});

it('answers 400 for a malformed id without touching the database', async () => {
  const { status, json } = await call('GET', '/products/not-a-uuid');
  expect(status).toBe(400);
  expect(json.error.code).toBe('VALIDATION_ERROR');
  expect(mockPrisma.product.findUnique).not.toHaveBeenCalled();
});

it('returns categories with children, image and product count', async () => {
  const now = new Date(0).toISOString();
  const child = { id: 'c2', name: 'Lamps', slug: 'lamps', parentId: 'c1', _count: { products: 1 }, createdAt: now };
  mockPrisma.category.findMany.mockResolvedValue([
    { ...child, id: 'c1', parentId: null, imageUrl: 'https://img/c.png', children: [child], _count: { products: 4 } },
  ]);
  const { status, json } = await call('GET', '/categories');
  expect(status).toBe(200);
  expect(json.data[0]).toMatchObject({ imageUrl: 'https://img/c.png', productCount: 4 });
  expect(json.data[0].children[0]).toMatchObject({ id: 'c2', productCount: 1 });
});

describe('internal endpoints', () => {
  const body = { orderId: 'o1', items: [{ productId: productRow().id, quantity: 0 }] };

  it('do not exist without the internal header', async () => {
    expect((await call('POST', '/products/internal/stock/deduct', { body })).status).toBe(404);
    expect((await call('POST', '/products/internal/stock/deduct', { body, user: { id: 'a', role: 'admin' } })).status).toBe(404);
  });

  it('validate their input', async () => {
    expect((await call('POST', '/products/internal/stock/deduct', { body, internal: true })).status).toBe(400);
  });
});

describe('roles', () => {
  const brand = { name: 'Acme', slug: 'acme' };
  const signIn = (role: string, sellerStatus: string, id: string) =>
    mockMe.mockResolvedValue({ data: { data: { id, email: 'x@y.z', role, sellerStatus } } });

  it('asks anonymous callers to sign in (401)', async () => {
    expect((await call('POST', '/brands', { body: brand })).status).toBe(401);
  });

  it('forbids sellers from writing brands (403) and allows admins', async () => {
    signIn('user', 'APPROVED', seller.userId);
    expect((await call('POST', '/brands', { body: brand, token: 'seller' })).status).toBe(403);
    signIn('admin', 'NONE', admin.userId);
    mockPrisma.brand.create.mockResolvedValue({ id: 'b1', ...brand });
    (mockPrisma.brand as any).findFirst = jest.fn().mockResolvedValue(null);
    (mockPrisma.brand as any).findUnique = jest.fn().mockResolvedValue(null);
    expect((await call('POST', '/brands', { body: brand, token: 'admin' })).status).toBe(201);
  });

  it('forbids plain users from creating products and reading inventory', async () => {
    signIn('user', 'NONE', 'u1');
    expect((await call('POST', '/products', { body: {}, token: 'user' })).status).toBe(403);
    expect((await call('GET', '/inventory', { token: 'user' })).status).toBe(403);
  });

  it('rejects a tax rate the column cannot hold', async () => {
    signIn('user', 'APPROVED', seller.userId);
    const body = { sku: 'S', name: 'N', categoryId: productRow().categoryId, basePrice: 1, taxRate: 20 };
    const { status, json } = await call('POST', '/products', { body, token: 'seller' });
    expect(status).toBe(400);
    expect(json.error.message).toContain('taxRate');
  });
});

describe('failures', () => {
  it('maps a unique violation to 409 and hides unknown database errors', async () => {
    mockPrisma.product.findMany.mockRejectedValueOnce({ code: 'P2002', message: 'x', meta: { target: ['sku'] } });
    expect((await call('GET', '/products')).status).toBe(409);
    mockPrisma.product.findMany.mockRejectedValueOnce({ code: 'P2010', message: 'host db.internal' });
    const { status, json } = await call('GET', '/products');
    expect(status).toBe(500);
    expect(JSON.stringify(json)).not.toContain('db.internal');
  });

  it('keeps database details out of /health', async () => {
    mockPrisma.$queryRaw.mockRejectedValue(new Error('password authentication failed for user "postgres"'));
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/health`);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('postgres');
  });
});
