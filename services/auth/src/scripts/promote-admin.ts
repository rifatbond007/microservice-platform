/**
 * Grants the admin role to the already registered ADMIN_EMAIL account.
 * Run by an operator with database access: `node dist/scripts/promote-admin.js`.
 */
import { config } from '../config';
import { logger } from '../lib/logger';
import { prisma, userRepository } from '../repositories';

export const promoteAdmin = async (rawEmail: string): Promise<void> => {
  const email = rawEmail.trim().toLowerCase();
  if (!email) throw new Error('ADMIN_EMAIL is not set');

  const user = await userRepository.findByEmail(email);
  if (!user) throw new Error('No account is registered for ADMIN_EMAIL; register it first');

  await userRepository.update(user.id, {
    role: 'admin',
    isActive: true,
    isVerified: true,
    verificationToken: null,
    verificationTokenExpires: null,
  });
  logger.info('Admin role granted', { userId: user.id });
};

if (require.main === module) {
  promoteAdmin(config.admin.email)
    .catch((error) => {
      logger.error('Could not promote admin', {
        error: error instanceof Error ? error.message : String(error),
      });
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
