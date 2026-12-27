import { Router } from 'express';
import internalRoutes from '../modules/products/internal.route';
import productsRoutes from '../modules/products/products.route';
import categoriesRoutes from '../modules/categories/categories.route';
import brandsRoutes from '../modules/brands/brands.route';
import variantsRoutes from '../modules/variants/variants.route';
import inventoryRoutes from '../modules/inventory/inventory.route';
import { adminRoutes } from '../modules/admin';

export {
  productsRoutes,
  categoriesRoutes,
  brandsRoutes,
  variantsRoutes,
  inventoryRoutes,
  adminRoutes,
};

const router = Router();

// Before productsRoutes, whose /:id would otherwise claim these paths.
router.use('/products/internal', internalRoutes);
router.use('/products/admin', adminRoutes);
router.use('/products', productsRoutes);
router.use('/categories', categoriesRoutes);
router.use('/brands', brandsRoutes);
router.use('/variants', variantsRoutes);
router.use('/inventory', inventoryRoutes);

export default router;
