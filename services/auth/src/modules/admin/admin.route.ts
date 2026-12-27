import { Router } from 'express';
import { authenticate, requireAdmin } from '../auth/auth.middleware';
import { validate, validateParams, validateQuery } from '../../utils/validate';
import { adminController } from './admin.controller';
import {
  listUsersQuerySchema,
  statsQuerySchema,
  updateUserSchema,
  userIdParamsSchema,
} from './admin.validator';

const router = Router();
const admin = [authenticate, requireAdmin];

router.get('/stats', admin, validateQuery(statsQuerySchema), adminController.getStats);
router.get('/users', admin, validateQuery(listUsersQuerySchema), adminController.listUsers);
router.get('/users/:id', admin, validateParams(userIdParamsSchema), adminController.getUser);
router.put(
  '/users/:id',
  admin,
  validateParams(userIdParamsSchema),
  validate(updateUserSchema),
  adminController.updateUser
);
router.delete('/users/:id', admin, validateParams(userIdParamsSchema), adminController.deactivateUser);

export default router;
