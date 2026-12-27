process.env.FRONTEND_URL = 'https://shop.example/';
process.env.EMAIL_HOST = 'smtp.test';

const mockCreate = jest.fn();
const mockFindPreferences = jest.fn();
const mockSendMail = jest.fn();
const mockSubscribe = jest.fn();

jest.mock('../src/repositories', () => ({
  notificationRepository: { create: mockCreate },
  preferenceRepository: { findByUserId: mockFindPreferences },
}));
jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport: () => ({ sendMail: (...args: unknown[]) => mockSendMail(...args) }) },
}));
jest.mock('@ecommerce/events', () => ({ createEventBus: () => ({ subscribe: mockSubscribe }) }));

import { handleEvent, subscribeToEvents } from '../src/modules/notifications/notification-events';

const order = {
  id: 'o1',
  orderNumber: 'ORD-1',
  userId: 'u1',
  userEmail: 'buyer@example.com',
  total: 25,
  currency: 'EUR',
  items: [{ productId: 'p1', name: '<script>alert(1)</script>', quantity: 2, totalPrice: 25 }],
};
const payment = { userId: 'u1', orderId: 'o1', paymentId: 'pay1', amount: 25, currency: 'USD' };

beforeEach(() => {
  jest.resetAllMocks();
  mockFindPreferences.mockResolvedValue(null);
  mockCreate.mockImplementation(async (data) => ({ id: 'n1', readAt: null, createdAt: new Date(0), ...data }));
});

it('subscribes to all five events', async () => {
  await subscribeToEvents();
  expect(mockSubscribe.mock.calls[0][1]).toEqual([
    'order.created',
    'order.status_changed',
    'payment.completed',
    'payment.failed',
    'user.registered',
  ]);
});

it('stores a row and sends an escaped email that links to the storefront', async () => {
  await handleEvent('order.created', order);
  expect(mockCreate.mock.calls[0][0]).toMatchObject({
    userId: 'u1',
    type: 'order_confirmation',
    channel: 'in_app',
    data: { orderId: 'o1', orderNumber: 'ORD-1' },
  });
  const mail = mockSendMail.mock.calls[0][0];
  expect(mail.to).toBe('buyer@example.com');
  expect(mail.html).not.toContain('<script>');
  expect(mail.html).toContain('&lt;script&gt;');
  expect(mail.html).toContain('https://shop.example/orders/o1');
  expect(mail.html).toContain('€25.00');
});

it.each([
  ['order.created', order],
  ['order.status_changed', { ...order, status: 'shipped' }],
  ['user.registered', { userId: 'u1', email: 'buyer@example.com', username: 'bo' }],
])('%s: emailEnabled=false stops the email but not the in-app row', async (key, data) => {
  mockFindPreferences.mockResolvedValue({ emailEnabled: false });
  await handleEvent(key, data);
  expect(mockCreate).toHaveBeenCalledTimes(1);
  expect(mockSendMail).not.toHaveBeenCalled();
});

it.each([
  ['payment.completed', { ...payment, transactionId: 't1' }, 'payment_receipt', '$25.00'],
  ['payment.failed', { ...payment, failureMessage: 'Card declined' }, 'payment_failed', 'Card declined'],
])('%s stores a row', async (key, data, type, text) => {
  await handleEvent(key, data);
  expect(mockCreate.mock.calls[0][0]).toMatchObject({ type, content: expect.stringContaining(text) });
});

it('survives a mail failure, because the in-app row exists', async () => {
  mockSendMail.mockRejectedValue(new Error('smtp down'));
  await expect(handleEvent('order.created', order)).resolves.toBeUndefined();
});

it('rethrows when the row cannot be stored or the payload is wrong', async () => {
  mockCreate.mockRejectedValue(new Error('db down'));
  await expect(handleEvent('order.created', order)).rejects.toThrow('db down');
  await expect(handleEvent('order.created', { id: 'o1' })).rejects.toThrow();
});
