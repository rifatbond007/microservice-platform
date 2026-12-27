const sendMail = jest.fn().mockResolvedValue(undefined);
jest.mock('nodemailer', () => ({ createTransport: () => ({ sendMail }) }));

import { config } from '../src/config';
import { sendPasswordResetEmail, sendVerificationEmail } from '../src/utils/email';

describe('account emails', () => {
  beforeEach(() => {
    sendMail.mockClear();
    config.app.frontendUrl = 'https://shop.test/, https://other.test';
  });

  it('link to the frontend and escape the username', async () => {
    await sendVerificationEmail({ email: 'a@b.c', username: '<img src=x>', token: 't1' });
    await sendPasswordResetEmail('a@b.c', 't2');
    const [verify, reset] = sendMail.mock.calls.map(([mail]) => mail.html);
    expect(verify).toContain('"https://shop.test/verify-email?token=t1"');
    expect(verify).not.toContain('<img');
    expect(reset).toContain('"https://shop.test/reset-password?token=t2"');
  });
});
