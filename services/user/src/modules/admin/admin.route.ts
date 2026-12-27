import { Router } from 'express';
import { adminController } from './admin.controller';
import { authenticate, requireAdmin } from '../../middleware';
import { validateParams } from '../../utils/validate';
import { userIdSchema } from '../addresses/addresses.validator';

const router = Router();

/**
 * @swagger
 * /users/admin/stats:
 *   get:
 *     tags: [Admin]
 *     summary: User counts for the admin dashboard
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: period
 *         schema: { type: string, enum: [day, week, month, year] }
 *     responses:
 *       '200': { description: OK }
 *       '401': { description: Unauthorized }
 *       '403': { description: Forbidden }
 */
router.get('/stats', authenticate, requireAdmin, adminController.getUserStats);

router.get(
  '/:userId/addresses',
  authenticate,
  requireAdmin,
  validateParams(userIdSchema),
  adminController.getUserAddresses
);

export default router;
