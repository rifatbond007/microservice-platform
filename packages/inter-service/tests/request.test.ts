import { IdentityCache, buildServiceRequest, verifyInterServiceSignature } from '../src';

const config = { secret: 's', keyId: 'v1', clockSkewSeconds: 60 };

describe('buildServiceRequest', () => {
  it('signs the exact url and body it returns', () => {
    const r = buildServiceRequest(config, { method: 'post', path: '/a', query: { q: 'x y', skip: undefined }, body: { n: 1 } });
    expect(r.url).toBe('/a?q=x+y');
    expect(() => verifyInterServiceSignature(config, {
      method: r.method, path: r.url, body: r.data!, signature: r.headers['x-inter-service-signature'],
      timestamp: r.headers['x-inter-service-timestamp'], keyId: r.headers['x-inter-service-key-id'],
    })).not.toThrow();
  });
  it('defaults an asserted identity to the user role', () => {
    const r = buildServiceRequest(config, { method: 'GET', path: '/a', user: { id: 'u' } });
    expect(r.headers['x-user-role']).toBe('user');
  });
});

describe('IdentityCache', () => {
  it('shares one lookup per token until the ttl passes', async () => {
    const load = jest.fn(async () => 'me');
    const cache = new IdentityCache<string>(20);
    await Promise.all([cache.get('t', load), cache.get('t', load)]);
    expect(load).toHaveBeenCalledTimes(1);
    await cache.get('other', load);
    expect(load).toHaveBeenCalledTimes(2);
    await new Promise((r) => setTimeout(r, 30));
    await cache.get('t', load);
    expect(load).toHaveBeenCalledTimes(3);
  });
  it('does not cache failures', async () => {
    const load = jest.fn().mockRejectedValueOnce(new Error('401')).mockResolvedValue('me');
    const cache = new IdentityCache<string>();
    await expect(cache.get('t', load)).rejects.toThrow('401');
    await expect(cache.get('t', load)).resolves.toBe('me');
  });
});
