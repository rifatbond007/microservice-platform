import { Router } from 'express';
import { productsController } from './products.controller';
import { authenticate, requireAdminOrSeller, optionalAuth } from '../../middleware';
import { validate, validateId } from '../../utils/validate';
import {
  createProductSchema,
  featuredQuerySchema,
  productQuerySchema,
  sellerProductQuerySchema,
  updateProductSchema,
} from './products.validator';

const router = Router();

/**
 * @swagger
 * /products:
 *   get:
 *     tags: [Products]
 *     summary: List products
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 20, maximum: 100 }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *       - in: query
 *         name: categoryId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: brandId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: minPrice
 *         schema: { type: number }
 *       - in: query
 *         name: maxPrice
 *         schema: { type: number }
 *       - in: query
 *         name: isFeatured
 *         schema: { type: boolean }
 *       - in: query
 *         name: onSale
 *         schema: { type: boolean }
 *       - in: query
 *         name: sort
 *         schema: { type: string, enum: [newest, price_asc, price_desc, popular, rating] }
 *       - in: query
 *         name: isActive
 *         schema: { type: string, enum: ["true", "false", all], description: Admins only }
 *     responses:
 *       200:
 *         description: List of products
 */
router.get('/', optionalAuth, validate(productQuerySchema), productsController.getProducts);

/**
 * @swagger
 * /products/featured:
 *   get:
 *     tags: [Products]
 *     summary: Get featured products
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Featured products
 */
router.get('/featured', validate(featuredQuerySchema), productsController.getFeaturedProducts);

/**
 * @swagger
 * /products/seller/mine:
 *   get:
 *     tags: [Products]
 *     summary: List the caller's own products, inactive ones included
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: List of products
 */
router.get('/seller/mine', authenticate, validate(sellerProductQuerySchema), productsController.getSellerProducts);

/**
 * @swagger
 * /products/slug/{slug}:
 *   get:
 *     tags: [Products]
 *     summary: Get product by slug
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: slug
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Product found
 *       404:
 *         description: Product not found
 */
router.get('/slug/:slug', optionalAuth, productsController.getProductBySlug);

/**
 * @swagger
 * /products/{id}:
 *   get:
 *     tags: [Products]
 *     summary: Get product by ID
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Product found
 *       404:
 *         description: Product not found
 */
router.get('/:id', validateId(), optionalAuth, productsController.getProductById);

/**
 * @swagger
 * /products:
 *   post:
 *     tags: [Products]
 *     summary: Create a product
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sku, name, basePrice, categoryId]
 *             properties:
 *               name: { type: string }
 *               description: { type: string }
 *               basePrice: { type: number }
 *               compareAtPrice: { type: number }
 *               stock: { type: integer, minimum: 0 }
 *               categoryId: { type: string }
 *               brandId: { type: string }
 *               images: { type: array, items: { type: string } }
 *     responses:
 *       201:
 *         description: Product created
 *       400:
 *         description: Validation error
 *       403:
 *         description: Forbidden
 */
router.post('/', authenticate, requireAdminOrSeller, validate(createProductSchema), productsController.createProduct);

/**
 * @swagger
 * /products/{id}:
 *   put:
 *     tags: [Products]
 *     summary: Update a product
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string }
 *               description: { type: string }
 *               basePrice: { type: number }
 *               compareAtPrice: { type: number }
 *               stock: { type: integer, minimum: 0 }
 *               categoryId: { type: string }
 *               brandId: { type: string }
 *               images: { type: array, items: { type: string } }
 *     responses:
 *       200:
 *         description: Product updated
 *       400:
 *         description: Validation error
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Product not found
 */
router.put('/:id', authenticate, requireAdminOrSeller, validate(updateProductSchema), productsController.updateProduct);

/**
 * @swagger
 * /products/{id}:
 *   delete:
 *     tags: [Products]
 *     summary: Delete a product
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Product deleted
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Product not found
 */
router.delete('/:id', authenticate, requireAdminOrSeller, validateId(), productsController.deleteProduct);

export default router;
