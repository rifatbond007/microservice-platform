import { Router } from 'express';
import { ordersRoutes, adminRoutes } from '../modules';

const router = Router();

// Before /orders, whose /:id would otherwise swallow "admin".
router.use('/orders/admin', adminRoutes);
router.use('/orders', ordersRoutes);

export default router;
