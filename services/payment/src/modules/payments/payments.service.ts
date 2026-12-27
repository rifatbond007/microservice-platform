import axios from 'axios';
import { randomUUID } from 'crypto';
import { config } from '../../config';
import { paymentRepository } from '../../repositories';
import {
  AppError,
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '@ecommerce/common';
import { eventBus } from '../../lib/events';
import { logger } from '../../lib/logger';
import { buildServiceRequest } from '../../lib/inter-service';
import type { AuthUser } from '../../middleware/auth.middleware';
import type { StripeWebhookEvent } from '../webhooks/webhooks.validator';
import { chargeWithMock } from './mock-provider';
import type { ProcessPaymentInput, RefundInput, PaymentResponse, RefundResponse } from './payments.types';

const providerId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, '')}`;

function toPaymentResponse(payment: any): PaymentResponse {
  return {
    id: payment.id,
    orderId: payment.orderId,
    userId: payment.userId,
    amount: Number(payment.amount),
    currency: payment.currency,
    status: payment.status,
    paymentMethod: payment.paymentMethod,
    paymentIntentId: payment.paymentIntentId,
    transactionId: payment.transactionId,
    metadata: payment.metadata as Record<string, unknown>,
    failureMessage: payment.failureMessage,
    paidAt: payment.paidAt?.toISOString() || null,
    failedAt: payment.failedAt?.toISOString() || null,
    createdAt: payment.createdAt.toISOString(),
    updatedAt: payment.updatedAt.toISOString(),
    refunds: payment.refunds?.map(toRefundResponse),
  };
}

function toRefundResponse(refund: any): RefundResponse {
  return {
    id: refund.id,
    paymentId: refund.paymentId,
    amount: Number(refund.amount),
    currency: refund.currency,
    reason: refund.reason,
    status: refund.status,
    refundId: refund.refundId,
    refundedAt: refund.refundedAt?.toISOString() || null,
    createdAt: refund.createdAt.toISOString(),
  };
}

const eventFields = (payment: any) => ({
  userId: payment.userId,
  orderId: payment.orderId,
  paymentId: payment.id,
  amount: Number(payment.amount),
  currency: payment.currency,
});

export class PaymentsService {
  /** Someone else's payment is reported as missing; admins see all. */
  private visibleTo(caller: AuthUser, payment: any): PaymentResponse {
    if (payment.userId !== caller.userId && caller.role !== 'admin') throw new NotFoundError('Payment');
    return toPaymentResponse(payment);
  }

  async getPaymentById(caller: AuthUser, paymentId: string): Promise<PaymentResponse> {
    return this.visibleTo(caller, await paymentRepository.findById(paymentId));
  }

  async getPaymentByOrderId(caller: AuthUser, orderId: string): Promise<PaymentResponse> {
    return this.visibleTo(caller, await paymentRepository.findByOrderId(orderId));
  }

  async getPaymentsByUser(userId: string, limit: number, offset: number): Promise<{ payments: PaymentResponse[]; total: number }> {
    const [payments, total] = await Promise.all([
      paymentRepository.findByUserId(userId, limit, offset),
      paymentRepository.countByUserId(userId),
    ]);
    return { payments: payments.map(toPaymentResponse), total };
  }

  /** No real provider exists, so never pretend to move money in production. */
  private assertPaymentsConfigured(): void {
    if (!config.allowMockPayments) {
      throw new AppError(503, 'PAYMENTS_NOT_CONFIGURED', 'No payment provider is configured');
    }
  }

  /** The order service answers 404 unless the order belongs to the caller. */
  private async getOrder(caller: AuthUser, orderId: string) {
    try {
      const response = await axios.request({
        baseURL: config.orderService.url,
        timeout: 5000,
        ...buildServiceRequest({
          method: 'GET',
          path: `/api/v1/orders/${orderId}`,
          user: { id: caller.userId, role: caller.role, email: caller.email },
        }),
      });
      return response.data.data;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) throw new NotFoundError('Order');
      logger.error('Order lookup failed', { orderId, error: error instanceof Error ? error.message : String(error) });
      throw new ServiceUnavailableError('Order service is unavailable');
    }
  }

  async processPayment(caller: AuthUser, input: ProcessPaymentInput): Promise<PaymentResponse> {
    this.assertPaymentsConfigured();

    const order = await this.getOrder(caller, input.orderId);
    if (order.status === 'cancelled') throw new ConflictError('Order is cancelled');
    const amount = Number(order.total);
    if (!(amount > 0)) throw new ValidationError('Order has nothing to pay');

    const paymentIntentId = providerId('pi');
    const claimed = await paymentRepository.claim({
      orderId: input.orderId,
      userId: caller.userId,
      amount,
      currency: order.currency || 'USD',
      paymentMethod: input.paymentMethod,
      paymentIntentId,
      metadata: {
        provider: 'mock',
        ...(input.paymentMethodId && { paymentMethodId: input.paymentMethodId }),
      },
    });
    if (!claimed) {
      const { status } = await paymentRepository.findByOrderId(input.orderId);
      throw new ConflictError(
        status === 'processing'
          ? 'Payment is already being processed for this order'
          : 'Payment already completed for this order'
      );
    }

    let transactionId: string;
    try {
      ({ transactionId } = await chargeWithMock({ paymentIntentId, amount }));
    } catch (error) {
      const failed = await this.fail(paymentIntentId, error instanceof Error ? error.message : 'Payment failed');
      return toPaymentResponse(failed ?? (await paymentRepository.findByOrderId(input.orderId)));
    }
    const completed = await this.complete(paymentIntentId, transactionId);
    // null: a webhook settled this attempt first, so report the stored result.
    return toPaymentResponse(completed ?? (await paymentRepository.findByOrderId(input.orderId)));
  }

  private async complete(paymentIntentId: string, transactionId?: string) {
    const payment = await paymentRepository.settle(paymentIntentId, {
      status: 'completed',
      transactionId,
      paidAt: new Date(),
    });
    if (payment) {
      eventBus.publish('payment.completed', { ...eventFields(payment), transactionId: payment.transactionId });
      logger.info('Payment completed', { orderId: payment.orderId, paymentId: payment.id });
    }
    return payment;
  }

  private async fail(paymentIntentId: string, failureMessage: string) {
    const payment = await paymentRepository.settle(paymentIntentId, {
      status: 'failed',
      failureMessage,
      failedAt: new Date(),
    });
    if (payment) {
      eventBus.publish('payment.failed', { ...eventFields(payment), failureMessage });
      logger.warn('Payment failed', { orderId: payment.orderId, paymentId: payment.id, failureMessage });
    }
    return payment;
  }

  /** Admin only (enforced by the route). Records the refund; the mock moves no money. */
  async refundPayment(adminId: string, paymentId: string, input: RefundInput): Promise<PaymentResponse> {
    this.assertPaymentsConfigured();
    const { payment, amount, totalRefunded, fullyRefunded } = await paymentRepository.refund(paymentId, {
      ...input,
      refundId: providerId('rf'),
    });
    eventBus.publish('payment.refunded', {
      ...eventFields(payment),
      amount,
      transactionId: payment.transactionId,
      totalRefunded,
      fullyRefunded,
    });
    logger.info('Refund completed', { paymentId, amount, adminId });
    return toPaymentResponse(payment);
  }

  /** Only a payment still in progress changes; repeated or late events do nothing. */
  async handleStripeEvent({ type, data: { object } }: StripeWebhookEvent): Promise<void> {
    if (type === 'payment_intent.succeeded') {
      await this.complete(object.id, object.latest_charge ?? undefined);
    } else if (type === 'payment_intent.payment_failed') {
      await this.fail(object.id, object.last_payment_error?.message ?? 'Payment failed');
    } else {
      logger.debug(`Unhandled webhook event type: ${type}`);
    }
  }
}

export const paymentsService = new PaymentsService();
