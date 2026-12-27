const repo: Record<string, jest.Mock> = {
  findById: jest.fn(),
  findByOrderId: jest.fn(),
  findByUserId: jest.fn(),
  countByUserId: jest.fn(),
  claim: jest.fn(),
  settle: jest.fn(),
  refund: jest.fn(),
};
const publish = jest.fn();
const charge = jest.fn();
const request = jest.fn();
const config = {
  allowMockPayments: true,
  orderService: { url: 'http://order' },
  interService: { secret: 'test-secret', keyId: 'v1', clockSkewSeconds: 60 },
};

jest.mock('../src/repositories', () => ({ paymentRepository: repo }));
jest.mock('../src/lib/events', () => ({ eventBus: { publish } }));
jest.mock('../src/lib/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../src/config', () => ({ config }));
jest.mock('../src/modules/payments/mock-provider', () => ({ chargeWithMock: charge }));
jest.mock('axios', () => ({ request, isAxiosError: (e: any) => Boolean(e?.isAxiosError) }));

import { paymentsService } from '../src/modules/payments/payments.service';

const owner = { userId: 'u1', email: 'u@example.com', role: 'user' };
const now = new Date();
const row = (over: object = {}) => ({
  id: 'pay1', orderId: 'o1', userId: 'u1', amount: '110.00', currency: 'USD', status: 'completed',
  transactionId: 'txn_1', metadata: {}, createdAt: now, updatedAt: now, refunds: [], ...over,
});
const pay = () => paymentsService.processPayment(owner, { orderId: 'o1', paymentMethod: 'card' });

beforeEach(() => {
  jest.resetAllMocks();
  config.allowMockPayments = true;
  request.mockResolvedValue({ data: { data: { id: 'o1', status: 'pending', total: 110, currency: 'USD' } } });
  repo.claim.mockResolvedValue(row({ status: 'processing' }));
  charge.mockResolvedValue({ transactionId: 'txn_1' });
  repo.settle.mockImplementation(async (_intent, data) => row(data));
});

describe('ownership', () => {
  it('owner and admin can read; anyone else gets 404', async () => {
    repo.findById.mockResolvedValue(row());
    repo.findByOrderId.mockResolvedValue(row());
    expect((await paymentsService.getPaymentById(owner, 'pay1')).amount).toBe(110);
    expect((await paymentsService.getPaymentById({ ...owner, userId: 'a', role: 'admin' }, 'pay1')).id).toBe('pay1');
    const other = { ...owner, userId: 'u2' };
    await expect(paymentsService.getPaymentById(other, 'pay1')).rejects.toMatchObject({ statusCode: 404 });
    await expect(paymentsService.getPaymentByOrderId(other, 'o1')).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('processPayment', () => {
  it("charges the order's total and publishes payment.completed", async () => {
    expect((await pay()).status).toBe('completed');
    expect(repo.claim).toHaveBeenCalledWith(expect.objectContaining({ orderId: 'o1', userId: 'u1', amount: 110 }));
    expect(repo.settle.mock.calls[0][0]).toBe(repo.claim.mock.calls[0][0].paymentIntentId);
    expect(publish).toHaveBeenCalledWith('payment.completed', {
      userId: 'u1', orderId: 'o1', paymentId: 'pay1', amount: 110, currency: 'USD', transactionId: 'txn_1',
    });
  });

  it.each(['processing', 'completed', 'refunded'])('does not charge when the claim is lost (%s)', async (status) => {
    repo.claim.mockResolvedValue(null);
    repo.findByOrderId.mockResolvedValue(row({ status }));
    await expect(pay()).rejects.toMatchObject({ statusCode: 409 });
    expect(charge).not.toHaveBeenCalled();
  });

  it('refuses a cancelled order', async () => {
    request.mockResolvedValue({ data: { data: { status: 'cancelled', total: 110 } } });
    await expect(pay()).rejects.toMatchObject({ statusCode: 409 });
    expect(repo.claim).not.toHaveBeenCalled();
  });

  it('records a declined charge and publishes payment.failed', async () => {
    charge.mockRejectedValue(new Error('declined'));
    expect((await pay()).status).toBe('failed');
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith('payment.failed', expect.objectContaining({ failureMessage: 'declined', userId: 'u1' }));
  });

  it('maps an unknown order to 404 and an outage to 503', async () => {
    request.mockRejectedValueOnce({ isAxiosError: true, response: { status: 404 } });
    await expect(pay()).rejects.toMatchObject({ statusCode: 404 });
    request.mockRejectedValueOnce({ isAxiosError: true });
    await expect(pay()).rejects.toMatchObject({ statusCode: 503 });
  });

  it('answers 503 for payments and refunds when the mock is not allowed', async () => {
    config.allowMockPayments = false;
    await expect(pay()).rejects.toMatchObject({ statusCode: 503, errorCode: 'PAYMENTS_NOT_CONFIGURED' });
    await expect(paymentsService.refundPayment('a', 'pay1', { reason: 'x' })).rejects.toMatchObject({ statusCode: 503 });
    expect(request).not.toHaveBeenCalled();
  });
});

describe('refund and Stripe events', () => {
  it('publishes the refund with running totals', async () => {
    repo.refund.mockResolvedValue({ payment: row({ status: 'partially_refunded' }), amount: 10, totalRefunded: 30, fullyRefunded: false });
    await paymentsService.refundPayment('admin', 'pay1', { amount: 10, reason: 'x' });
    expect(publish).toHaveBeenCalledWith('payment.refunded', expect.objectContaining({ amount: 10, totalRefunded: 30, fullyRefunded: false, userId: 'u1' }));
  });

  const event = (type: string) => ({ id: 'evt', type, data: { object: { id: 'pi_1', latest_charge: 'ch_1' } } });
  it('settles by intent id, and stays silent when nothing was in progress', async () => {
    await paymentsService.handleStripeEvent(event('payment_intent.succeeded'));
    expect(repo.settle).toHaveBeenCalledWith('pi_1', expect.objectContaining({ status: 'completed', transactionId: 'ch_1' }));
    expect(publish).toHaveBeenCalledTimes(1);

    repo.settle.mockResolvedValue(null);
    await paymentsService.handleStripeEvent(event('payment_intent.payment_failed'));
    expect(publish).toHaveBeenCalledTimes(1);
  });
});
