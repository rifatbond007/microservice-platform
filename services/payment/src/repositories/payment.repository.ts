import { Prisma } from '@prisma/payment';
import prisma from './prisma.client';
import { NotFoundError, ValidationError } from '@ecommerce/common';

/** A claim this old was abandoned (the process died mid-charge). */
const STALE_CLAIM_MS = 5 * 60 * 1000;

export interface ClaimInput {
  orderId: string;
  userId: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  paymentIntentId: string;
  metadata: Prisma.InputJsonObject;
}

const cents = (value: unknown) => Math.round(Number(value) * 100);

export class PaymentRepository {
  async findById(paymentId: string) {
    const payment = await prisma.payment.findUnique({ where: { id: paymentId }, include: { refunds: true } });
    if (!payment) throw new NotFoundError('Payment');
    return payment;
  }

  async findByOrderId(orderId: string) {
    const payment = await prisma.payment.findUnique({ where: { orderId }, include: { refunds: true } });
    if (!payment) throw new NotFoundError('Payment');
    return payment;
  }

  async findByUserId(userId: string, limit: number, offset: number) {
    return prisma.payment.findMany({
      where: { userId },
      include: { refunds: true },
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    });
  }

  async countByUserId(userId: string) {
    return prisma.payment.count({ where: { userId } });
  }

  /**
   * Takes the exclusive right to charge an order. Of several parallel
   * attempts one gets the payment; the others get null. A failed payment can
   * be claimed again.
   */
  async claim({ orderId, ...attempt }: ClaimInput) {
    const { count } = await prisma.payment.updateMany({
      where: {
        orderId,
        OR: [
          { status: { in: ['pending', 'failed'] } },
          { status: 'processing', updatedAt: { lt: new Date(Date.now() - STALE_CLAIM_MS) } },
        ],
      },
      data: { ...attempt, status: 'processing', failureMessage: null, failedAt: null },
    });
    if (count === 1) return this.findByOrderId(orderId);

    try {
      return await prisma.payment.create({
        data: { orderId, ...attempt, status: 'processing' },
        include: { refunds: true },
      });
    } catch (error) {
      // Unique violation on orderId: someone else holds or finished it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return null;
      throw error;
    }
  }

  /** Ends the given attempt. Returns null when it is not the one in progress. */
  async settle(paymentIntentId: string, data: Prisma.PaymentUpdateManyMutationInput) {
    const { count } = await prisma.payment.updateMany({ where: { paymentIntentId, status: 'processing' }, data });
    if (count === 0) return null;
    return prisma.payment.findFirst({ where: { paymentIntentId }, include: { refunds: true } });
  }

  /** The payment row is locked, so parallel refunds cannot exceed what was paid. */
  async refund(paymentId: string, refund: { amount?: number; reason: string; refundId: string }) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId} FOR UPDATE`;
      const payment = await tx.payment.findUnique({ where: { id: paymentId }, include: { refunds: true } });
      if (!payment) throw new NotFoundError('Payment');
      if (!['completed', 'partially_refunded'].includes(payment.status)) {
        throw new ValidationError('Payment must be completed to issue a refund');
      }

      const before = payment.refunds
        .filter((r) => r.status === 'completed')
        .reduce((sum, r) => sum + cents(r.amount), 0);
      const remaining = cents(payment.amount) - before;
      const amount = refund.amount === undefined ? remaining : cents(refund.amount);
      if (amount <= 0 || amount > remaining) {
        throw new ValidationError(`Refund amount exceeds remaining balance of ${remaining / 100}`);
      }

      const fullyRefunded = amount === remaining;
      const updated = await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: fullyRefunded ? 'refunded' : 'partially_refunded',
          refunds: {
            create: {
              amount: amount / 100,
              currency: payment.currency,
              reason: refund.reason,
              status: 'completed',
              refundId: refund.refundId,
              refundedAt: new Date(),
            },
          },
        },
        include: { refunds: true },
      });
      return { payment: updated, amount: amount / 100, totalRefunded: (before + amount) / 100, fullyRefunded };
    });
  }
}

export const paymentRepository = new PaymentRepository();
