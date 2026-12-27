const request = jest.fn();
jest.mock('axios', () => ({
  __esModule: true,
  default: { request, isAxiosError: (e: { isAxiosError?: boolean }) => Boolean(e?.isAxiosError) },
}));

import { authenticate } from '../src/middleware/auth.middleware';

const run = async (token: string) => {
  const req = { headers: { authorization: `Bearer ${token}` } } as never as { user?: unknown };
  const next = jest.fn();
  await authenticate(req as never, {} as never, next);
  return { user: req.user, error: next.mock.calls[0][0] };
};
const refuse = (status?: number, code = 'UNAUTHORIZED') =>
  request.mockRejectedValueOnce({ isAxiosError: true, response: status && { status, data: { error: { code } } } });

describe('authenticate', () => {
  it('takes the user from auth, through a signed call', async () => {
    request.mockResolvedValueOnce({ data: { data: { id: 'u1', email: 'a@x.test' } } });
    expect(await run('good')).toEqual({ user: { id: 'u1', email: 'a@x.test' }, error: undefined });
    expect(request.mock.calls[0][0].headers).toHaveProperty('x-inter-service-signature');
  });

  it('locks out a disabled account', async () => {
    refuse(401);
    expect((await run('disabled')).error).toMatchObject({ statusCode: 401 });
  });

  it('answers 503 when auth is down or rejects our signature', async () => {
    refuse();
    expect((await run('down')).error).toMatchObject({ statusCode: 503 });
    refuse(401, 'INTER_SERVICE_SIGNATURE_INVALID');
    expect((await run('unsigned')).error).toMatchObject({ statusCode: 503 });
  });
});
