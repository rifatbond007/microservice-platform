import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config';
import { logger } from '../lib/logger';

export interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
}

let transporter: Transporter | null = null;

const getTransporter = (): Transporter => {
  const { host, port, secure, user, pass } = config.email;
  transporter ??= nodemailer.createTransport({
    host,
    port,
    secure,
    auth: user ? { user, pass } : undefined,
  });
  return transporter;
};

/**
 * Sends best effort: the in-app notification is the record, so a mail failure
 * is logged and not thrown. Without EMAIL_HOST nothing is sent.
 */
export async function sendEmail({ to, subject, html }: SendEmailParams): Promise<boolean> {
  if (!config.email.host) {
    logger.debug('EMAIL_HOST is not set, skipping email', { subject });
    return false;
  }
  try {
    await getTransporter().sendMail({
      from: `"E-Commerce" <${config.email.from}>`,
      to,
      subject,
      html,
    });
    logger.info('Email sent', { subject });
    return true;
  } catch (error) {
    logger.error('Failed to send email', { error: error instanceof Error ? error.message : String(error), subject });
    return false;
  }
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Product names, usernames and order fields are user input; escape all of them. */
export const escapeHtml = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPES[char]);

export const formatMoney = (amount: unknown, currency = 'USD'): string => {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(Number(amount));
  } catch {
    // Not an ISO 4217 code.
    return `${currency} ${Number(amount).toFixed(2)}`;
  }
};

const link = (path: string): string => `${config.frontend.url.replace(/\/+$/, '')}${path}`;

const button = (href: string, label: string): string =>
  `<p style="text-align: center; margin: 24px 0;"><a href="${escapeHtml(href)}" style="background: #4F46E5; color: white; padding: 10px 20px; border-radius: 6px; text-decoration: none;">${label}</a></p>`;

/** `content` is trusted markup; callers escape every value they put into it. */
const layout = (heading: string, content: string, footer: string): string => `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: #4F46E5; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0; }
    .content { padding: 20px; border: 1px solid #e5e7eb; border-top: none; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 8px; border-bottom: 1px solid #eee; text-align: left; }
    .total { font-size: 18px; font-weight: bold; text-align: right; margin-top: 16px; }
    .footer { margin-top: 20px; font-size: 12px; color: #666; text-align: center; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header"><h1>${heading}</h1></div>
    <div class="content">${content}</div>
    <div class="footer"><p>${footer}</p></div>
  </div>
</body>
</html>`;

export interface OrderConfirmation {
  id: string;
  orderNumber: string;
  total: number;
  currency?: string;
  items: Array<{ name: string; quantity: number; totalPrice: number }>;
}

export function buildOrderConfirmationHtml(order: OrderConfirmation): string {
  const rows = order.items
    .map(
      (item) =>
        `<tr><td>${escapeHtml(item.name)}</td><td>${escapeHtml(item.quantity)}</td><td>${escapeHtml(formatMoney(item.totalPrice, order.currency))}</td></tr>`
    )
    .join('');
  return layout(
    'Order received',
    `<p>Thank you for your order!</p>
    <p><strong>Order number:</strong> ${escapeHtml(order.orderNumber)}</p>
    <table><thead><tr><th>Item</th><th>Qty</th><th>Price</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="total">Total: ${escapeHtml(formatMoney(order.total, order.currency))}</div>
    ${button(link(`/orders/${encodeURIComponent(order.id)}`), 'View your order')}`,
    'If you have any questions, please contact our support team.'
  );
}

export function buildOrderStatusHtml(order: { id: string; orderNumber: string; status: string }): string {
  return layout(
    'Order update',
    `<p>Your order <strong>${escapeHtml(order.orderNumber)}</strong> has been updated.</p>
    <p>Status: <strong>${escapeHtml(order.status.toUpperCase())}</strong></p>
    ${button(link(`/orders/${encodeURIComponent(order.id)}`), 'Track your order')}`,
    'You can change which emails you receive in your account settings.'
  );
}

export function buildWelcomeEmailHtml(username: string): string {
  return layout(
    'Welcome to E-Commerce!',
    `<p>Hi ${escapeHtml(username)},</p>
    <p>Thank you for creating an account! We're excited to have you on board.</p>
    ${button(link('/products'), 'Start shopping')}`,
    "If you didn't create this account, please ignore this email."
  );
}
