import { adminLogRepository } from '../repositories';
import type { AuthRequest } from '../middleware';
import { logger } from './logger';

/**
 * Records a completed change. The change has already happened in another
 * service, so a failed write is reported in the log instead of failing the
 * request, which would invite a retry.
 */
export const audit = async (
  req: AuthRequest,
  entry: { action: string; entityType: string; entityId?: string; details?: Record<string, unknown> }
): Promise<void> => {
  try {
    await adminLogRepository.create({ ...entry, userId: req.user!.id, ipAddress: req.ip });
  } catch (error) {
    logger.error('Failed to write admin log', {
      ...entry,
      adminId: req.user!.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
