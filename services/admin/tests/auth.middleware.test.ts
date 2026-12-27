import { verifyInterServiceSignature } from '../src/lib/inter-service';

jest.mock('axios', () => ({
  request: jest.fn(),
  isAxiosError: (error: { response?: unknown }) => Boolean(error.response),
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
import { authenticate, identityCache, requireAdmin } from '../src/middleware/auth.middleware';

const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('auth middleware outbound /me signing (admin)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    identityCache.clear();
    mockedAxios.request.mockResolvedValue({
      data: { data: { id: 'u1', email: 'u@example.com', role: 'admin', sellerStatus: 'NONE' } },
    } as never);
  });

  it('sends x-inter-service-* headers on /me call when both headers and Bearer are present', async () => {
    const req = {
      headers: {
        authorization: 'Bearer t',
        'x-user-id': 'u1',
        'x-user-email': 'u@example.com',
        'x-user-role': 'admin',
      },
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

  it('asks auth once for a burst of requests with the same token', async () => {
    const req = () => ({ headers: { authorization: 'Bearer t' } }) as never;
    await Promise.all([1, 2, 3].map(() => authenticate(req(), {} as never, jest.fn())));
    expect(mockedAxios.request).toHaveBeenCalledTimes(1);
  });

  it.each([
    [401, 'INVALID_TOKEN', 401],
    [401, 'INTER_SERVICE_SIGNATURE_INVALID', 503],
    [500, 'INTERNAL_ERROR', 503],
  ])('fails closed when auth answers %i %s', async (status, code, expected) => {
    mockedAxios.request.mockRejectedValue({ response: { status, data: { error: { code, message: 'm' } } } });
    const next = jest.fn();
    const req = { headers: { authorization: 'Bearer t', 'x-user-id': 'u1', 'x-user-role': 'admin' } } as any;
    await authenticate(req, {} as never, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: expected }));
    expect(req.user).toBeUndefined();
  });

  it('answers 403 to a known user without the role', () => {
    const next = jest.fn();
    requireAdmin({ user: { role: 'user' } } as never, {} as never, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });
});
