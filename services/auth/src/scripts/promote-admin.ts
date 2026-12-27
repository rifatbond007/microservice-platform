/**
 * Grants the admin role to the already registered ADMIN_EMAIL account.
 * Run by an operator with database access: `node dist/scripts/promote-admin.js`.
 *
 * Anyone can register an address they do not own, so the account must have a
 * verified email. Set ALLOW_UNVERIFIED=true only for an account you just
 * registered yourself.
 */
import { config } from '../config';
import { logger } from '../lib/logger';
import { prisma, sessionRepository, userRepository } from '../repositories';

export const promoteAdmin = async (rawEmail: string, allowUnverified = false): Promise<void> => {
  const email = rawEmail.trim().toLowerCase();
  if (!email) throw new Error('ADMIN_EMAIL is not set');

  const user = await userRepository.findByEmail(email);
  if (!user) throw new Error('No account is registered for ADMIN_EMAIL; register it first');
  if (!user.isVerified && !allowUnverified) {
    throw new Error('This account has not verified its email, so it may not belong to the admin');
  }

  await userRepository.update(user.id, {
    role: 'admin',
    isActive: true,
    isVerified: true,
    verificationToken: null,
    verificationTokenExpires: null,
  });
  await sessionRepository.deleteByUserId(user.id);
  logger.info('Admin role granted', { userId: user.id });
};

if (require.main === module) {
  promoteAdmin(config.admin.email, process.env.ALLOW_UNVERIFIED === 'true')
    .catch((error) => {
      logger.error('Could not promote admin', {
        error: error instanceof Error ? error.message : String(error),
      });
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
