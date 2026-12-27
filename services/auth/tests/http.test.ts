import type { AddressInfo } from 'net';
import type { Server } from 'http';

const users = { findById: jest.fn(), update: jest.fn(), list: jest.fn(), countCreatedSince: jest.fn(), findByEmail: jest.fn() };
const sessions = { deleteByUserId: jest.fn() };

jest.mock('../src/repositories', () => ({
  prisma: {},
  userRepository: users,
  sessionRepository: sessions,
  loginAttemptRepository: {},
}));
jest.mock('../src/repositories/prisma.client', () => ({
  prisma: { $queryRaw: () => Promise.reject(new Error('password authentication failed for user "postgres"')) },
}));
jest.mock('../src/lib/events', () => ({ eventBus: { publish: jest.fn() } }));

import { createApp } from '../src/app';
import { buildServiceRequest } from '../src/lib/inter-service';
import { generateAccessToken, generateRefreshToken } from '../src/utils/jwt';

const ADMIN = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const row = (id: string, role: string, extra = {}) => ({ id, role, email: `${role}@x.test`, isActive: true, passwordHash: 'secret-hash', ...extra });

let server: Server;
let base: string;

const call = async (method: string, path: string, as?: string, body?: unknown) => {
  const request = buildServiceRequest({
    method, path: `/api/v1/auth${path.split('?')[0]}`, body,
    query: Object.fromEntries(new URLSearchParams(path.split('?')[1])),
    authorization: as && `Bearer ${generateAccessToken({ userId: as, email: 'e', role: 'admin' })}`,
  });
  const response = await fetch(base + request.url, { method, headers: request.headers, body: request.data });
  return { status: response.status, body: await response.json() as any };
};

beforeAll((done) => {
  server = createApp().listen(0, () => {
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    done();
  });
});
afterAll((done) => { server.close(done); server.closeAllConnections(); });

beforeEach(() => {
  jest.resetAllMocks();
  users.findById.mockImplementation(async (id: string) =>
    id === ADMIN ? row(ADMIN, 'admin') : id === USER ? row(USER, 'user') : null);
  users.update.mockImplementation(async (id: string, data: object) => ({ ...(await users.findById(id)), ...data }));
});

describe('auth over HTTP', () => {
  it('rejects unsigned requests, login included', async () => {
    const response = await fetch(`${base}/api/v1/auth/login`, { method: 'POST' });
    expect(response.status).toBe(401);
  });

  it('drops fields the profile schema does not name', async () => {
    const { status } = await call('PUT', '/users/profile', USER, {
      firstName: 'New', role: 'admin', isVerified: true, sellerStatus: 'APPROVED',
    });
    expect(status).toBe(200);
    expect(JSON.parse(JSON.stringify(users.update.mock.calls[0]))).toEqual([USER, { firstName: 'New' }]);
  });

  it('checks the stored role, not the one in the token', async () => {
    expect((await call('GET', '/admin/users', USER)).status).toBe(403);
  });

  it('lists users with pagination, clamped limit and no password hashes', async () => {
    users.list.mockResolvedValue({ users: [row(USER, 'user')], total: 101 });
    const { status, body } = await call('GET', '/admin/users?limit=5000&role=user', ADMIN);
    expect(status).toBe(200);
    expect(body.data.pagination).toEqual({ page: 1, limit: 100, total: 101, totalPages: 2 });
    expect(users.list).toHaveBeenCalledWith(expect.objectContaining({ limit: 100, role: 'user' }));
    expect(JSON.stringify(body)).not.toContain('secret-hash');
  });

  it.each([
    ['PUT', { role: 'user' }],
    ['PUT', { isActive: false }],
    ['DELETE', undefined],
  ])('stops an admin from removing their own access (%s %j)', async (method, body) => {
    expect((await call(method, `/admin/users/${ADMIN}`, ADMIN, body)).status).toBe(409);
    expect(users.update).not.toHaveBeenCalled();
  });

  it('revokes sessions when a role changes or an account is deactivated', async () => {
    expect((await call('PUT', `/admin/users/${USER}`, ADMIN, { role: 'admin' })).status).toBe(200);
    expect((await call('DELETE', `/admin/users/${USER}`, ADMIN)).body.data.isActive).toBe(false);
    expect((await call('PUT', `/admin/users/${USER}`, ADMIN, { firstName: 'X' })).status).toBe(200);
    expect(sessions.deleteByUserId).toHaveBeenCalledTimes(2);
  });

  it('answers 400 for a malformed id', async () => {
    expect((await call('GET', '/admin/users/nope', ADMIN)).status).toBe(400);
  });

  it('does not expose database errors on /health', async () => {
    const response = await fetch(`${base}/health`);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('postgres');
  });
});

describe('refresh tokens', () => {
  it('are unique within the same second', () => {
    const payload = { userId: USER, email: 'e', role: 'user' };
    expect(generateRefreshToken(payload)).not.toBe(generateRefreshToken(payload));
  });
});

describe('promoteAdmin', () => {
  it('promotes a registered account and fails for a missing one', async () => {
    const { promoteAdmin } = await import('../src/scripts/promote-admin');
    users.findByEmail.mockResolvedValueOnce(row(USER, 'user', { isVerified: true })).mockResolvedValueOnce(null);
    await promoteAdmin(' Admin@X.test');
    expect(users.findByEmail).toHaveBeenCalledWith('admin@x.test');
    expect(users.update).toHaveBeenCalledWith(USER, expect.objectContaining({ role: 'admin' }));
    await expect(promoteAdmin('admin@x.test')).rejects.toThrow('No account');
    expect(sessions.deleteByUserId).toHaveBeenCalledWith(USER);
    await expect(promoteAdmin('')).rejects.toThrow('not set');
  });

  it('refuses an unverified account unless told it is ours', async () => {
    const { promoteAdmin } = await import('../src/scripts/promote-admin');
    users.update.mockClear();
    users.findByEmail.mockResolvedValue(row(USER, 'user', { isVerified: false }));
    await expect(promoteAdmin('admin@x.test')).rejects.toThrow('not verified');
    expect(users.update).not.toHaveBeenCalled();
    await promoteAdmin('admin@x.test', true);
    expect(users.update).toHaveBeenCalledWith(USER, expect.objectContaining({ role: 'admin' }));
  });
});
