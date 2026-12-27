import { Router } from 'express';
import { z } from 'zod';
import { PERIODS, adminController } from './admin.controller';
import { ordersController } from '../orders/orders.controller';
import { orderIdSchema, orderQuerySchema } from '../orders/orders.validator';
import { validateParams, validateQuery } from '../../utils/validate';
import { authenticate, requireAdmin } from '../../middleware';

const statsQuerySchema = z.object({ period: z.enum(PERIODS).default('week') });
const adminOrderQuerySchema = orderQuerySchema.extend({ search: z.string().trim().max(100).optional() });

const router = Router();

router.use(authenticate, requireAdmin);

/**
 * @swagger
 * /orders/admin/stats:
 *   get:
 *     tags: [Admin]
 *     summary: Order counts + revenue for the admin dashboard
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: period
 *         schema: { type: string, enum: [day, week, month, year] }
 *     responses:
 *       '200': { description: OK }
 *       '401': { description: Unauthorized }
 *       '403': { description: Forbidden }
 */
router.get('/stats', validateQuery(statsQuerySchema), adminController.getOrderStats);

/**
 * @swagger
 * /orders/admin:
 *   get:
 *     tags: [Admin]
 *     summary: List all orders
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Success
 */
router.get('/', validateQuery(adminOrderQuerySchema), ordersController.getAdminOrders);

/**
 * @swagger
 * /orders/admin/{id}:
 *   get:
 *     tags: [Admin]
 *     summary: Get any order
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Success
 */
router.get('/:id', validateParams(orderIdSchema), ordersController.getAdminOrder);

/**
 * @swagger
 * /orders/admin/{id}/cancel:
 *   post:
 *     tags: [Admin]
 *     summary: Cancel an order that has not shipped
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Success
 */
router.post('/:id/cancel', validateParams(orderIdSchema), ordersController.cancelOrderAsAdmin);

export default router;
