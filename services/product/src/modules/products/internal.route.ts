import { Router } from 'express';
import { productsController } from './products.controller';
import { requireInternal } from '../../middleware';
import { validate } from '../../utils/validate';
import { deductStockSchema, restoreStockSchema, updateRatingSchema } from './products.validator';

/** Service-to-service endpoints, mounted at /products/internal. */
const router = Router();

router.use(requireInternal);

/**
 * @swagger
 * /products/internal/stock/deduct:
 *   post:
 *     tags: [Internal]
 *     summary: Take stock for an order (all lines or none, idempotent per order)
 *     responses:
 *       200:
 *         description: Stock taken, or already taken for this order
 *       409:
 *         description: INSUFFICIENT_STOCK or ORDER_STOCK_RELEASED
 */
router.post('/stock/deduct', validate(deductStockSchema), productsController.deductStock);

/**
 * @swagger
 * /products/internal/stock/restore:
 *   post:
 *     tags: [Internal]
 *     summary: Give back what an order took (idempotent per order)
 *     responses:
 *       200:
 *         description: Stock restored, or already restored for this order
 */
router.post('/stock/restore', validate(restoreStockSchema), productsController.restoreStock);

/**
 * @swagger
 * /products/internal/{id}/rating:
 *   post:
 *     tags: [Internal]
 *     summary: Store the review summary computed by the user service
 *     responses:
 *       200:
 *         description: Rating stored
 *       404:
 *         description: Product not found
 */
router.post('/:id/rating', validate(updateRatingSchema), productsController.updateRating);

export default router;
