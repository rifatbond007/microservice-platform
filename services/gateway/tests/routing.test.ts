import http from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';

jest.mock('../src/shared/prisma/prisma.client', () => ({ prisma: { $queryRaw: jest.fn() } }));
jest.mock('../src/shared/redis/redis.client', () => ({
  isRedisAvailable: () => false,
  getRedis: () => null,
}));

const listen = (handler: http.RequestListener) =>
  new Promise<{ server: http.Server; url: string }>((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () =>
      resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })
    );
  });

describe('gateway routing', () => {
  let upstream: http.Server;
  let gateway: http.Server;
  let base: string;
  let seen: http.IncomingMessage | undefined;
  const secret = 'test-secret';

  beforeAll(async () => {
    const up = await listen((req, res) => {
      seen = req;
      res.end('{}');
    });
    upstream = up.server;
    process.env.JWT_SECRET = secret;
    for (const name of ['AUTH', 'USER', 'PRODUCT', 'ORDER', 'ADMIN']) {
      process.env[`${name}_SERVICE_URL`] = up.url;
    }
    const { createApp } = await import('../src/app');
    const down = await listen(createApp());
    gateway = down.server;
    base = down.url;
  });

  beforeEach(() => {
    seen = undefined;
  });

  afterAll(async () => {
    const { closeProxy } = await import('../src/modules/router/router.controller');
    closeProxy();
    gateway.close();
    upstream.close();
  });

  it('drops identity and trust headers sent by the client', async () => {
    await fetch(`${base}/api/v1/products`, {
      headers: { 'x-user-id': 'victim', 'x-user-role': 'admin', 'x-internal-service': 'order' },
    });
    expect(seen).toBeDefined();
    expect(seen!.headers['x-user-id']).toBeUndefined();
    expect(seen!.headers['x-user-role']).toBeUndefined();
    expect(seen!.headers['x-internal-service']).toBeUndefined();
    expect(seen!.headers['x-inter-service-signature']).toBeTruthy();
  });

  it('sets identity from the verified token', async () => {
    const token = jwt.sign({ userId: 'u1', email: 'a@b.c', role: 'user' }, secret);
    await fetch(`${base}/api/v1/orders`, {
      headers: { Authorization: `Bearer ${token}`, 'x-user-id': 'victim' },
    });
    expect(seen!.headers['x-user-id']).toBe('u1');
    expect(seen!.headers['x-user-role']).toBe('user');
  });

  it.each(['/api/v1/orders', '/api/v1/users/me', '/api/v1/admin/settings'])(
    'rejects %s without a token',
    async (path) => {
      const res = await fetch(base + path);
      expect(res.status).toBe(401);
      expect(seen).toBeUndefined();
    }
  );

  it.each(['/api/v1/users/me/reviews/product/p1', '/api/v1/admin/settings/public', '/api/v1/products'])(
    'lets anonymous visitors read %s',
    async (path) => {
      const res = await fetch(base + path);
      expect(res.status).toBe(200);
      expect(seen!.url).toBe(path);
    }
  );

  it('answers /live without touching the database', async () => {
    expect((await fetch(`${base}/live`)).status).toBe(200);
  });
});
