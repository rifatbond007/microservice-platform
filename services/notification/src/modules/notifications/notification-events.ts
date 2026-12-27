import { z } from 'zod';
import { preferenceRepository } from '../../repositories';
import { eventBus } from '../../lib/events';
import { logger } from '../../lib/logger';
import {
  buildOrderConfirmationHtml,
  buildOrderStatusHtml,
  buildWelcomeEmailHtml,
  formatMoney,
  sendEmail,
} from '../../utils/email';
import { notificationsService } from './notifications.service';

const QUEUE = 'notification-service-queue';

const orderCreated = z.object({
  id: z.string(),
  orderNumber: z.string(),
  userId: z.string(),
  userEmail: z.string().nullish(),
  total: z.coerce.number(),
  currency: z.string().default('USD'),
  items: z
    .array(z.object({ name: z.string(), quantity: z.number(), totalPrice: z.coerce.number() }))
    .default([]),
});

const orderStatusChanged = z.object({
  id: z.string(),
  orderNumber: z.string(),
  userId: z.string(),
  userEmail: z.string().nullish(),
  status: z.string(),
});

const paymentEvent = z.object({
  userId: z.string(),
  orderId: z.string(),
  paymentId: z.string(),
  amount: z.coerce.number(),
  currency: z.string().default('USD'),
  transactionId: z.string().nullish(),
  failureMessage: z.string().nullish(),
});

const userRegistered = z.object({
  userId: z.string(),
  email: z.string().nullish(),
  username: z.string().nullish(),
});

/** The in-app row is always written; the preference only decides about email. */
const emailUser = async (
  userId: string,
  to: string | null | undefined,
  subject: string,
  html: string
): Promise<void> => {
  if (!to) return;
  const preferences = await preferenceRepository.findByUserId(userId);
  if (preferences?.emailEnabled === false) return;
  await sendEmail({ to, subject, html });
};

const handlers: Record<string, (data: unknown) => Promise<void>> = {
  'order.created': async (data) => {
    const order = orderCreated.parse(data);
    await notificationsService.createNotification({
      userId: order.userId,
      type: 'order_confirmation',
      channel: 'in_app',
      title: `Order #${order.orderNumber} received`,
      content: `Your order ${order.orderNumber} has been placed successfully.`,
      data: { orderId: order.id, orderNumber: order.orderNumber },
    });
    await emailUser(
      order.userId,
      order.userEmail,
      `Order #${order.orderNumber} received`,
      buildOrderConfirmationHtml(order)
    );
  },

  'order.status_changed': async (data) => {
    const order = orderStatusChanged.parse(data);
    await notificationsService.createNotification({
      userId: order.userId,
      type: 'order_status',
      channel: 'in_app',
      title: `Order #${order.orderNumber} update`,
      content: `Your order ${order.orderNumber} is now ${order.status}.`,
      data: { orderId: order.id, orderNumber: order.orderNumber, status: order.status },
    });
    await emailUser(
      order.userId,
      order.userEmail,
      `Order #${order.orderNumber} - ${order.status}`,
      buildOrderStatusHtml(order)
    );
  },

  'payment.completed': async (data) => {
    const payment = paymentEvent.parse(data);
    await notificationsService.createNotification({
      userId: payment.userId,
      type: 'payment_receipt',
      channel: 'in_app',
      title: 'Payment received',
      content: `Your payment of ${formatMoney(payment.amount, payment.currency)} was completed.`,
      data: {
        orderId: payment.orderId,
        paymentId: payment.paymentId,
        transactionId: payment.transactionId ?? null,
      },
    });
  },

  'payment.failed': async (data) => {
    const payment = paymentEvent.parse(data);
    await notificationsService.createNotification({
      userId: payment.userId,
      type: 'payment_failed',
      channel: 'in_app',
      title: 'Payment failed',
      content: payment.failureMessage || 'Your payment could not be processed.',
      data: { orderId: payment.orderId, paymentId: payment.paymentId },
    });
  },

  'user.registered': async (data) => {
    const user = userRegistered.parse(data);
    await notificationsService.createNotification({
      userId: user.userId,
      type: 'welcome',
      channel: 'in_app',
      title: 'Welcome to E-Commerce!',
      content: 'Thank you for creating an account.',
    });
    await emailUser(
      user.userId,
      user.email,
      'Welcome to E-Commerce!',
      buildWelcomeEmailHtml(user.username || 'there')
    );
  },
};

/** Throws on a bad payload or a failed write, so the bus can reject the message. */
export const handleEvent = async (routingKey: string, data: unknown): Promise<void> => {
  const handler = handlers[routingKey];
  if (!handler) {
    logger.warn(`No handler for event ${routingKey}`);
    return;
  }
  await handler(data);
};

export const subscribeToEvents = (): Promise<void> =>
  eventBus.subscribe(QUEUE, Object.keys(handlers), handleEvent);
