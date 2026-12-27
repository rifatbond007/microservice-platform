import { z } from 'zod';

/** The part of a Stripe event this service reads. Stripe sends null for unset fields. */
export const stripeWebhookSchema = z.object({
  id: z.string(),
  type: z.string(),
  data: z.object({
    object: z.object({
      id: z.string(),
      latest_charge: z.string().nullish(),
      last_payment_error: z.object({ message: z.string().nullish() }).nullish(),
    }),
  }),
});

export type StripeWebhookEvent = z.infer<typeof stripeWebhookSchema>;
