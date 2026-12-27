import { verifyInterServiceSignature } from '../src/lib/inter-service';

jest.mock('axios', () => ({
  request: jest.fn(),
  isAxiosError: (e: any) => Boolean(e?.isAxiosError),
}));

jest.mock('../src/config', () => ({
  config: {
    authService: { url: 'http://auth:3001' },
    interService: {
      secret: 'test-secret-do-not-use-in-prod',
      keyId: 'v1',
      clockSkewSeconds: 60,
    },
  },
}));

import axios from 'axios';
import { authenticate, requireAdmin } from '../src/middleware/auth.middleware';

const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('auth middleware outbound /me signing (payment)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedAxios.request.mockResolvedValue({
      data: { data: { id: 'u1', email: 'u@example.com', role: 'user' } },
    } as never);
  });

  it('sends x-inter-service-* headers on /me call', async () => {
    const req = {
      headers: { authorization: 'Bearer t' },
    } as never;
    const next = jest.fn();
    await authenticate(req, {} as never, next);

    expect(mockedAxios.request).toHaveBeenCalledTimes(1);
    const [cfg] = mockedAxios.request.mock.calls[0];
    const h = (cfg as { headers: Record<string, string> }).headers;
    expect(h['x-inter-service-signature']).toMatch(/^[a-f0-9]{64}$/);
    expect(h['x-inter-service-timestamp']).toBeDefined();
    expect(h['x-inter-service-key-id']).toBe('v1');

    expect(() =>
      verifyInterServiceSignature({
        method: 'GET',
        path: '/api/v1/auth/me',
        body: '',
        signature: h['x-inter-service-signature'],
        timestamp: h['x-inter-service-timestamp'],
        keyId: h['x-inter-service-key-id'],
        now: Math.floor(Date.now() / 1000),
      })
    ).not.toThrow();
  });

  const run = async (token: string) => {
    const req = { headers: { authorization: `Bearer ${token}` } } as any;
    const next = jest.fn();
    await authenticate(req, {} as never, next);
    return { req, error: next.mock.calls[0][0] as any };
  };

  it('asks auth once for repeated requests with the same token', async () => {
    await run('cached');
    const { req } = await run('cached');
    expect(req.user).toEqual({ userId: 'u1', email: 'u@example.com', role: 'user' });
    expect(mockedAxios.request).toHaveBeenCalledTimes(1);
  });

  it('answers 401 for a rejected token and 503 when auth is down', async () => {
    mockedAxios.request.mockRejectedValueOnce({ isAxiosError: true, response: { status: 401 } });
    expect((await run('bad')).error.statusCode).toBe(401);
    mockedAxios.request.mockRejectedValueOnce({ isAxiosError: true });
    expect((await run('down')).error.statusCode).toBe(503);
  });

  it('requireAdmin answers 403 to a signed-in user and 401 to nobody', () => {
    const next = jest.fn();
    requireAdmin({ user: { role: 'user' } } as never, {} as never, next);
    requireAdmin({} as never, {} as never, next);
    requireAdmin({ user: { role: 'admin' } } as never, {} as never, next);
    expect(next.mock.calls.map(([e]: any) => e?.statusCode)).toEqual([403, 401, undefined]);
  });
});
