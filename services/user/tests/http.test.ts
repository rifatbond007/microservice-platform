import type { AddressInfo } from 'net';
import type { Server } from 'http';

jest.mock('axios', () => ({
  request: jest.fn(),
  isAxiosError: (error: { response?: unknown }) => Boolean(error.response),
}));

const address = { findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn() };
const wishlistItem = { deleteMany: jest.fn() };
const wishlist = { findUnique: jest.fn(), update: jest.fn() };
const review = { findUnique: jest.fn(), update: jest.fn(), aggregate: jest.fn() };
const prisma: any = { address, wishlist, wishlistItem, review };
prisma.$transaction = (work: any) => (typeof work === 'function' ? work(prisma) : Promise.all(work));
jest.mock('../src/repositories/prisma.client', () => ({ __esModule: true, prisma, default: prisma }));

import axios from 'axios';
import { createApp } from '../src/app';
import { buildServiceRequest, verifyInterServiceSignature } from '../src/lib/inter-service';
import { identityCache } from '../src/middleware/auth.middleware';

const ME = '11111111-1111-4111-8111-111111111111';
const ID = '22222222-2222-4222-8222-222222222222';
const PRODUCT = '33333333-3333-4333-8333-333333333333';
const request = axios.request as jest.Mock;

let me: Record<string, unknown>;
let upstream: Record<string, unknown>;
let server: Server;
let base: string;

const call = async (method: string, path: string, body?: unknown) => {
  const [pathname, search] = path.split('?');
  const signed = buildServiceRequest({
    method, path: `/api/v1${pathname}`, body, query: Object.fromEntries(new URLSearchParams(search)), authorization: 'Bearer t',
  });
  const response = await fetch(base + signed.url, { method, headers: signed.headers, body: signed.data });
  return { status: response.status, body: await response.json() as any };
};
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

beforeAll((done) => {
  server = createApp().listen(0, () => {
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    done();
  });
});
afterAll((done) => { server.close(done); server.closeAllConnections(); });

beforeEach(() => {
  jest.resetAllMocks();
  identityCache.clear();
  me = { id: ME, email: 'me@x.test', role: 'user', sellerStatus: 'NONE' };
  upstream = {};
  request.mockImplementation(async (config: any) => {
    // Every outgoing call must carry a signature over exactly what is sent.
    verifyInterServiceSignature({
      method: config.method, path: config.url, body: config.data ?? '',
      signature: config.headers['x-inter-service-signature'],
      timestamp: config.headers['x-inter-service-timestamp'],
      keyId: config.headers['x-inter-service-key-id'],
      now: Math.floor(Date.now() / 1000),
    });
    const path = config.url.split('?')[0];
    if (path === '/api/v1/auth/me') return { data: { success: true, data: me } };
    if (path in upstream) return { data: { success: true, data: upstream[path] } };
    throw Object.assign(new Error('refused'), {});
  });
});

describe('mass assignment', () => {
  it('cannot move an address to another user', async () => {
    address.findUnique.mockResolvedValue({ id: ID, userId: ME, type: 'billing' });
    address.update.mockResolvedValue({ id: ID, userId: ME });
    const { status } = await call('PUT', `/users/me/addresses/${ID}`, { city: 'Dhaka', userId: PRODUCT, id: PRODUCT });
    expect(status).toBe(200);
    expect(plain(address.update.mock.calls[0][0])).toEqual({ where: { id: ID }, data: { city: 'Dhaka' } });
  });

  it('cannot move a wishlist to another user', async () => {
    wishlist.findUnique.mockResolvedValue({ id: ID, userId: ME, items: [] });
    wishlist.update.mockResolvedValue({ id: ID, userId: ME, items: [] });
    await call('PUT', `/users/me/wishlists/${ID}`, { name: 'x', userId: PRODUCT });
    expect(plain(wishlist.update.mock.calls[0][0].data)).toEqual({ name: 'x' });
  });

  it('cannot approve, verify or inflate a review', async () => {
    review.findUnique.mockResolvedValue({ id: ID, userId: ME, productId: PRODUCT });
    review.update.mockResolvedValue({ id: ID, userId: ME });
    review.aggregate.mockResolvedValue({ _avg: { rating: 4 }, _count: { rating: 1 } });
    const { status } = await call('PUT', `/users/me/reviews/${ID}`, {
      rating: 4, isApproved: true, isVerifiedPurchase: true, helpfulCount: 999, productId: ID,
    });
    // The rating push fails here (product is "down") and must not fail the request.
    expect(status).toBe(200);
    expect(plain(review.update.mock.calls[0][0].data)).toEqual({ rating: 4 });
  });
});

it('keeps productId when removing a wishlist item', async () => {
  wishlist.findUnique.mockResolvedValue({ id: ID, userId: ME, items: [] });
  expect((await call('DELETE', `/users/me/wishlists/${ID}/items/${PRODUCT}`)).status).toBe(200);
  expect(wishlistItem.deleteMany).toHaveBeenCalledWith({ where: { wishlistId: ID, productId: PRODUCT, variantId: null } });
});

describe('sellers', () => {
  it('unwraps the status from auth', async () => {
    upstream['/api/v1/auth/seller/status'] = { sellerStatus: 'PENDING' };
    expect((await call('GET', '/sellers/status')).body).toEqual({ success: true, data: { sellerStatus: 'PENDING' } });
  });

  it('keeps non-sellers out with 403', async () => {
    for (const path of ['products', 'orders', 'stats', 'earnings']) {
      expect((await call('GET', `/sellers/${path}`)).status).toBe(403);
    }
  });

  it('combines product and order figures', async () => {
    me.sellerStatus = 'APPROVED';
    upstream['/api/v1/products/seller/mine'] = { products: [], pagination: { total: 7 } };
    upstream['/api/v1/orders/seller/stats'] = { totalOrders: 3, totalRevenue: 90, paidRevenue: 60, pendingRevenue: 30, pendingOrders: 1 };
    expect((await call('GET', '/sellers/stats')).body.data).toEqual({ totalProducts: 7, totalOrders: 3, totalRevenue: 90, pendingOrders: 1 });
    expect((await call('GET', '/sellers/earnings')).body.data).toEqual({ totalRevenue: 90, paidRevenue: 60, pendingRevenue: 30 });
  });

  it('reports an unavailable service instead of zeros', async () => {
    me.sellerStatus = 'APPROVED';
    const { status, body } = await call('GET', '/sellers/stats');
    expect(status).toBe(503);
    expect(body.error.code).toBe('UPSTREAM_UNAVAILABLE');
  });
});

it('shows the addresses of a user to admins only', async () => {
  address.findMany.mockResolvedValue([{ id: ID, userId: PRODUCT }]);
  expect((await call('GET', `/users/admin/${PRODUCT}/addresses`)).status).toBe(403);
  identityCache.clear();
  me.role = 'admin';
  expect((await call('GET', `/users/admin/${PRODUCT}/addresses`)).body.data).toHaveLength(1);
});
