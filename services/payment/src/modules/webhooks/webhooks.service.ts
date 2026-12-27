import crypto from 'crypto';
import { config } from '../../config';
import { logger } from '../../lib/logger';
import { ValidationError } from '@ecommerce/common';
import { paymentsService } from '../payments/payments.service';
import type { StripeWebhookEvent } from './webhooks.validator';

const PLACEHOLDER_SECRET = 'whsec_replace_in_production';
const TOLERANCE_SECONDS = 300;

export class WebhooksService {
  /**
   * Throws ValidationError unless the body was signed with our webhook secret
   * within the last five minutes. A missing secret (or, in production, the
   * published placeholder) rejects everything: otherwise anyone could forge a
   * successful payment.
   */
  verifyStripeSignature(rawBody: Buffer, signatureHeader: string | undefined): void {
    const secret = config.stripe?.webhookSecret;
    if (!secret || (config.nodeEnv === 'production' && secret === PLACEHOLDER_SECRET)) {
      logger.error('STRIPE_WEBHOOK_SECRET is not configured; rejecting webhook');
      throw new ValidationError('Webhook signing secret not configured');
    }
    if (!signatureHeader) {
      throw new ValidationError('Missing Stripe-Signature header');
    }

    // "t=...,v1=...,v1=...": several v1 values appear while a secret is rotated.
    const parts = signatureHeader.split(',').map((part) => part.trim().split('='));
    const timestamp = parts.find(([key]) => key === 't')?.[1];
    const signatures = parts.filter(([key, value]) => key === 'v1' && value).map(([, value]) => value);
    if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) {
      throw new ValidationError('Malformed Stripe-Signature header');
    }
    if (Math.abs(Date.now() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) {
      throw new ValidationError('Stripe webhook timestamp is outside the allowed window');
    }

    const computed = Buffer.from(
      crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest('hex')
    );
    const valid = signatures.some((signature) => {
      const given = Buffer.from(signature);
      // timingSafeEqual throws on different lengths.
      return given.length === computed.length && crypto.timingSafeEqual(computed, given);
    });
    if (!valid) throw new ValidationError('Invalid Stripe webhook signature');
  }

  async processStripeEvent(event: StripeWebhookEvent): Promise<void> {
    logger.info('Processing Stripe webhook event', { type: event.type, id: event.id });
    await paymentsService.handleStripeEvent(event);
  }
}

export const webhooksService = new WebhooksService();
