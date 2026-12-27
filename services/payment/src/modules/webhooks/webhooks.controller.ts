import { Request, Response, NextFunction } from 'express';
import { ValidationError } from '@ecommerce/common';
import { webhooksService } from './webhooks.service';
import { stripeWebhookSchema } from './webhooks.validator';

export class WebhooksController {
  /** Any non-2xx answer makes Stripe retry, so real failures go to the error handler. */
  async handleStripeWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      const event = stripeWebhookSchema.safeParse(req.body);
      if (!event.success) throw new ValidationError('Invalid Stripe event');
      await webhooksService.processStripeEvent(event.data);
      res.status(200).json({ success: true, data: { received: true } });
    } catch (error) {
      next(error);
    }
  }
}

export const webhooksController = new WebhooksController();
