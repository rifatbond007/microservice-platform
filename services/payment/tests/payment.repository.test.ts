const payment = { findUnique: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn(), create: jest.fn(), update: jest.fn() };
const $queryRaw = jest.fn();
const client = { payment, $queryRaw, $transaction: (fn: any) => fn(client) } as any;
jest.mock('../src/repositories/prisma.client', () => ({ __esModule: true, prisma: client, default: client }));

import { Prisma } from '@prisma/payment';
import { paymentRepository } from '../src/repositories/payment.repository';

const attempt = { orderId: 'o1', userId: 'u1', amount: 10, currency: 'USD', paymentMethod: 'card', paymentIntentId: 'pi_1', metadata: {} };
beforeEach(() => jest.resetAllMocks());

describe('claim', () => {
  it('gives exactly one of several parallel attempts the payment', async () => {
    let taken = false;
    payment.updateMany.mockResolvedValue({ count: 0 });
    payment.create.mockImplementation(async ({ data }) => {
      if (taken) throw new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });
      taken = true;
      return data;
    });
    const results = await Promise.all([1, 2, 3].map(() => paymentRepository.claim(attempt)));
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('retakes a failed payment without creating a second row', async () => {
    payment.updateMany.mockResolvedValue({ count: 1 });
    payment.findUnique.mockResolvedValue({ id: 'pay1' });
    expect(await paymentRepository.claim(attempt)).toEqual({ id: 'pay1' });
    expect(payment.updateMany.mock.calls[0][0].where.OR[0]).toEqual({ status: { in: ['pending', 'failed'] } });
    expect(payment.create).not.toHaveBeenCalled();
  });

  it('passes on other database errors', async () => {
    payment.updateMany.mockResolvedValue({ count: 0 });
    payment.create.mockRejectedValue(new Error('db down'));
    await expect(paymentRepository.claim(attempt)).rejects.toThrow('db down');
  });
});

it('settle only touches the attempt in progress', async () => {
  payment.updateMany.mockResolvedValue({ count: 0 });
  expect(await paymentRepository.settle('pi_1', { status: 'failed' })).toBeNull();
  expect(payment.updateMany.mock.calls[0][0].where).toEqual({ paymentIntentId: 'pi_1', status: 'processing' });
});

describe('refund', () => {
  const stored = (over = {}) => ({ id: 'pay1', amount: '10.10', currency: 'USD', status: 'partially_refunded', refunds: [{ status: 'completed', amount: '10.00' }], ...over });
  const refund = (amount?: number) => paymentRepository.refund('pay1', { amount, reason: 'x', refundId: 'rf_1' });
  beforeEach(() => payment.update.mockResolvedValue({}));

  it('locks the row, then refunds the exact remainder', async () => {
    payment.findUnique.mockResolvedValue(stored());
    expect(await refund()).toMatchObject({ amount: 0.1, totalRefunded: 10.1, fullyRefunded: true });
    expect($queryRaw.mock.calls[0][0].join('?')).toContain('FOR UPDATE');
    expect($queryRaw.mock.invocationCallOrder[0]).toBeLessThan(payment.findUnique.mock.invocationCallOrder[0]);
  });

  it('rejects more than what is left, and unpaid payments', async () => {
    payment.findUnique.mockResolvedValue(stored());
    await expect(refund(0.11)).rejects.toMatchObject({ statusCode: 400 });
    payment.findUnique.mockResolvedValue(stored({ status: 'refunded' }));
    await expect(refund()).rejects.toMatchObject({ statusCode: 400 });
    expect(payment.update).not.toHaveBeenCalled();
  });
});
