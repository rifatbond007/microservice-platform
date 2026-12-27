import { Router } from 'express';
import { authRoutes, usersRoutes } from '../modules';
import { adminRoutes } from '../modules/admin';

const router = Router();

router.use('/', authRoutes);
router.use('/users', usersRoutes);
router.use('/admin', adminRoutes);

export default router;
