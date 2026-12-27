import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';

const service: Record<string, jest.Mock> = {
  refundPayment: jest.fn(async () => ({})),
  getPaymentsByUser: jest.fn(async () => ({ payments: [], total: 0 })),
  handleStripeEvent: jest.fn(async () => undefined),
};
jest.mock('../src/modules/payments/payments.service', () => ({ paymentsService: service }));
jest.mock('../src/repositories/prisma.client', () => ({ prisma: {}, default: {} }));

import { createApp } from '../src/app';
import { config } from '../src/config';
import { buildServiceRequest } from '../src/lib/inter-service';

const ID = '11111111-1111-4111-8111-111111111111';
const SECRET = 'whsec_test';
let server: http.Server;
let base: string;
beforeAll((done) => {
  server = createApp().listen(0, () => {
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    done();
  });
});
afterAll((done) => { server.close(done); });
beforeEach(() => {
  jest.clearAllMocks();
  config.stripe.webhookSecret = SECRET;
  config.nodeEnv = 'test';
});

const send = async (method: string, path: string, role: string, body?: unknown, query?: Record<string, unknown>) => {
  const r = buildServiceRequest({ method, path: `/api/v1${path}`, query, body, user: { id: 'u1', role } });
  const res = await fetch(`${base}${r.url}`, { method: r.method, headers: r.headers, body: r.data });
  return { status: res.status, body: (await res.json()) as any };
};

describe('payments routes', () => {
  it('only an admin can refund', async () => {
    const body = { amount: 5, reason: 'broken' };
    expect((await send('POST', `/payments/${ID}/refund`, 'user', body)).status).toBe(403);
    expect(service.refundPayment).not.toHaveBeenCalled();
    expect((await send('POST', `/payments/${ID}/refund`, 'admin', body)).status).toBe(200);
  });

  it('puts pagination inside data and clamps the limit', async () => {
    const { body } = await send('GET', '/payments', 'user', undefined, { limit: 999 });
    expect(body).toEqual({ success: true, data: { payments: [], pagination: { total: 0, limit: 100, offset: 0 } } });
  });
});

describe('Stripe webhook', () => {
  const event = { id: 'evt_1', type: 'payment_intent.succeeded', data: { object: { id: 'pi_1', last_payment_error: null } } };
  const post = (options: { secret?: string; age?: number; signature?: string; body?: string } = {}) => {
    const body = options.body ?? JSON.stringify(event);
    const t = Math.floor(Date.now() / 1000) - (options.age ?? 0);
    const v1 = options.signature ?? crypto.createHmac('sha256', options.secret ?? SECRET).update(`${t}.${body}`).digest('hex');
    return fetch(`${base}/api/v1/webhooks/stripe`, { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${v1}` }, body });
  };

  it('accepts a correctly signed event without a gateway signature', async () => {
    expect((await post()).status).toBe(200);
    expect(service.handleStripeEvent).toHaveBeenCalledTimes(1);
  });

  it('rejects wrong, short and old signatures and unusable bodies', async () => {
    expect((await post({ secret: 'other' })).status).toBe(400);
    expect((await post({ signature: 'abc' })).status).toBe(400);
    expect((await post({ age: 301 })).status).toBe(400);
    expect((await post({ body: '{"type":1}' })).status).toBe(400);
    expect((await fetch(`${base}/api/v1/webhooks/stripe`, { method: 'POST', body: '{}' })).status).toBe(400);
    expect(service.handleStripeEvent).not.toHaveBeenCalled();
  });

  it('rejects an empty secret, and the published placeholder in production', async () => {
    config.stripe.webhookSecret = '';
    expect((await post({ secret: 'x' })).status).toBe(400);
    config.stripe.webhookSecret = 'whsec_replace_in_production';
    config.nodeEnv = 'production';
    expect((await post({ secret: 'whsec_replace_in_production' })).status).toBe(400);
  });

  it('answers 5xx when processing fails, so Stripe retries', async () => {
    service.handleStripeEvent.mockRejectedValueOnce(new Error('db down'));
    expect((await post()).status).toBe(500);
  });

  it('no longer has the unauthenticated generic webhook', async () => {
    const res = await fetch(`${base}/api/v1/webhooks/generic`, { method: 'POST', body: '{}' });
    expect(res.status).not.toBe(200);
    expect(service.handleStripeEvent).not.toHaveBeenCalled();
  });
});
