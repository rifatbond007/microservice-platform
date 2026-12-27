import { randomUUID } from 'crypto';

/**
 * Stand-in for a payment provider: approves every charge and moves no money.
 * Replace this call to integrate a real one; the claim/settle steps around it
 * already allow a webhook to finish the payment instead.
 */
export async function chargeWithMock(_charge: { paymentIntentId: string; amount: number }): Promise<{ transactionId: string }> {
  return { transactionId: `txn_${randomUUID().replace(/-/g, '')}` };
}
