import type { AddressInfo } from 'net';
import type { Server } from 'http';

jest.mock('axios', () => ({
  request: jest.fn(),
  isAxiosError: (error: { response?: unknown }) => Boolean(error.response),
}));

const adminLog = { create: jest.fn(), findMany: jest.fn(), count: jest.fn() };
const systemSetting = { findMany: jest.fn(), upsert: jest.fn(), findUnique: jest.fn(), delete: jest.fn() };
const prisma = { adminLog, systemSetting, $transaction: (work: Promise<unknown>[]) => Promise.all(work) };
jest.mock('../src/repositories/prisma.client', () => ({ __esModule: true, default: prisma }));

import axios from 'axios';
import { createApp } from '../src/app';
import { buildServiceRequest, verifyInterServiceSignature } from '../src/lib/inter-service';
import { identityCache } from '../src/middleware/auth.middleware';

const ID = '22222222-2222-4222-8222-222222222222';
const request = axios.request as jest.Mock;

type Upstream = { data?: unknown; status?: number; error?: { code: string; message: string } };
let role: string;
let upstream: Record<string, Upstream>;
let server: Server;
let base: string;

const call = async (method: string, path: string, body?: unknown) => {
  const [pathname, search] = path.split('?');
  const signed = buildServiceRequest({
    method, path: `/api/v1/admin${pathname}`, body, query: Object.fromEntries(new URLSearchParams(search)), authorization: 'Bearer t',
  });
  const response = await fetch(base + signed.url, { method, headers: signed.headers, body: signed.data });
  return { status: response.status, body: await response.json() as any };
};
const sent = () => request.mock.calls.map(([c]) => c).filter((c) => c.url !== '/api/v1/auth/me');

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
  role = 'admin';
  upstream = {};
  adminLog.findMany.mockResolvedValue([]);
  adminLog.count.mockResolvedValue(0);
  request.mockImplementation(async (config: any) => {
    verifyInterServiceSignature({
      method: config.method, path: config.url, body: config.data ?? '',
      signature: config.headers['x-inter-service-signature'],
      timestamp: config.headers['x-inter-service-timestamp'],
      keyId: config.headers['x-inter-service-key-id'],
      now: Math.floor(Date.now() / 1000),
    });
    expect(config.headers.Authorization).toBe('Bearer t');
    if (config.url === '/api/v1/auth/me') return { data: { data: { id: 'admin-id', email: 'a@x.test', role } } };
    const answer = upstream[`${config.method} ${config.url.split('?')[0]}`];
    if (!answer) throw new Error('connect ECONNREFUSED 10.0.0.7:3005');
    if (answer.error) throw Object.assign(new Error('bad'), { response: { status: answer.status, data: { error: answer.error } } });
    return { data: { success: true, data: answer.data } };
  });
});

describe('access', () => {
  it('no longer accepts the internal-call header in place of a signature', async () => {
    const response = await fetch(`${base}/api/v1/admin/users`, {
      headers: { 'x-internal-admin-call': 'true', 'x-user-id': 'x', 'x-user-role': 'admin' },
    });
    expect(response.status).toBe(401);
    expect(request).not.toHaveBeenCalled();
  });

  it('refuses a signed non-admin', async () => {
    role = 'user';
    expect((await call('GET', '/users')).status).toBe(403);
  });
});

describe('proxying', () => {
  it('sends user queries to auth and returns the data in one envelope', async () => {
    const data = { users: [], pagination: { page: 2, limit: 20, total: 0, totalPages: 0 } };
    upstream['GET /api/v1/auth/admin/users'] = { data };
    expect((await call('GET', '/users?page=2&search=jo&role=')).body).toEqual({ success: true, data });
    expect(sent()[0]).toMatchObject({ baseURL: 'http://localhost:3001', url: '/api/v1/auth/admin/users?page=2&limit=20&search=jo' });
  });

  it.each([
    ['POST', `/users/${ID}/approve-seller`, `POST /api/v1/auth/admin/seller-requests/${ID}/approve`],
    ['POST', `/users/${ID}/reject-seller`, `POST /api/v1/auth/admin/seller-requests/${ID}/reject`],
    ['PUT', `/users/${ID}`, `PUT /api/v1/auth/admin/users/${ID}`],
    ['DELETE', `/users/${ID}`, `DELETE /api/v1/auth/admin/users/${ID}`],
    ['PUT', `/orders/${ID}/status`, `PUT /api/v1/orders/${ID}/status`],
    ['POST', `/orders/${ID}/cancel`, `POST /api/v1/orders/admin/${ID}/cancel`],
    ['PUT', `/products/${ID}`, `PUT /api/v1/products/${ID}`],
    ['DELETE', `/products/${ID}`, `DELETE /api/v1/products/${ID}`],
  ])('%s %s changes the owner and writes one log entry', async (method, path, target) => {
    upstream[target] = { data: { id: ID } };
    expect((await call(method, path, method === 'PUT' ? { status: 'shipped' } : undefined)).status).toBe(200);
    expect(adminLog.create).toHaveBeenCalledTimes(1);
    expect(adminLog.create.mock.calls[0][0].data).toMatchObject({ entityId: ID, userId: 'admin-id' });
  });

  it('keeps the status and code of an upstream 4xx and logs nothing', async () => {
    upstream[`DELETE /api/v1/auth/admin/users/${ID}`] = { status: 409, error: { code: 'CONFLICT', message: 'You cannot' } };
    const { status, body } = await call('DELETE', `/users/${ID}`);
    expect(status).toBe(409);
    expect(body.error).toEqual({ code: 'CONFLICT', message: 'You cannot' });
    expect(adminLog.create).not.toHaveBeenCalled();
  });

  it('hides connection details behind a 503', async () => {
    const { status, body } = await call('GET', `/orders/${ID}`);
    expect(status).toBe(503);
    expect(JSON.stringify(body)).not.toContain('ECONNREFUSED');
  });

  it('rejects ids that would change the upstream path', async () => {
    expect((await call('GET', '/orders/..%2Fseller')).status).toBe(400);
    expect(sent()).toHaveLength(0);
  });

  it('flips a product flag, or sets the given value', async () => {
    upstream[`GET /api/v1/products/${ID}`] = { data: { isActive: true } };
    upstream[`PUT /api/v1/products/${ID}`] = { data: {} };
    await call('PATCH', `/products/${ID}/active`, {});
    await call('PATCH', `/products/${ID}/featured`, { value: true });
    expect(sent().filter((c) => c.method === 'PUT').map((c) => JSON.parse(c.data))).toEqual([{ isActive: false }, { isFeatured: true }]);
  });

  it('still succeeds when only the log entry fails', async () => {
    upstream[`DELETE /api/v1/products/${ID}`] = {};
    adminLog.create.mockRejectedValue(new Error('db down'));
    expect((await call('DELETE', `/products/${ID}`)).status).toBe(200);
  });
});

it('marks a failed dashboard source as unavailable instead of zero', async () => {
  upstream['GET /api/v1/auth/admin/stats'] = { data: { total: 5, new: 1 } };
  upstream['GET /api/v1/products/admin/stats'] = { data: { total: 9, new: 0 } };
  expect((await call('GET', '/dashboard/stats?period=month')).body.data).toEqual({
    users: { total: 5, new: 1 }, products: { total: 9, new: 0 }, orders: null, recentActivity: [], unavailable: ['orders'],
  });
  expect(sent().every((c) => c.url.endsWith('?period=month'))).toBe(true);
});

describe('settings', () => {
  it('saves a batch without overwriting what was left out', async () => {
    systemSetting.findMany.mockResolvedValue([{ key: 'tax' }]);
    const { body } = await call('PUT', '/settings', { settings: [{ key: 'tax', value: 5 }, { key: 'name', value: 'Shop', isPublic: true }] });
    expect(body.data).toEqual([{ key: 'tax' }]);
    expect(systemSetting.upsert.mock.calls[0][0].update).toEqual({ value: '5' });
    expect(systemSetting.upsert.mock.calls[1][0].update).toEqual({ value: 'Shop', isPublic: true });
  });

  it('publishes only public rows', async () => {
    systemSetting.findMany.mockResolvedValue([]);
    await call('GET', '/settings/public');
    expect(systemSetting.findMany.mock.calls[0][0].where).toEqual({ isPublic: true });
  });
});
