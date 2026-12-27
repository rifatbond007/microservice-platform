import { Response, NextFunction } from 'express';
import { productsService, type Viewer } from './products.service';
import { isInternalCall, type AuthenticatedRequest } from '../../middleware';
import type { ProductQueryInput } from './products.validator';

const viewerOf = (req: AuthenticatedRequest): Viewer => ({
  caller: req.user,
  internal: isInternalCall(req),
});

export class ProductsController {
  async getProducts(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const query = req.query as unknown as ProductQueryInput;
      const data = await productsService.getProducts(query, viewerOf(req));
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async getSellerProducts(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { page, limit } = req.query as unknown as { page: number; limit: number };
      const data = await productsService.getSellerProducts(req.user!, page, limit);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async getProductById(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const data = await productsService.getProductById(req.params.id, viewerOf(req));
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async getProductBySlug(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const data = await productsService.getProductBySlug(req.params.slug, viewerOf(req));
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async getFeaturedProducts(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { limit } = req.query as unknown as { limit: number };
      const data = await productsService.getFeaturedProducts(limit);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async createProduct(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const data = await productsService.createProduct(req.body, req.user!);
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateProduct(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const data = await productsService.updateProduct(req.params.id, req.body, req.user!);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async deleteProduct(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      await productsService.deleteProduct(req.params.id, req.user!);
      res.status(200).json({ success: true, message: 'Product deleted successfully' });
    } catch (error) {
      next(error);
    }
  }

  async deductStock(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const data = await productsService.deductStock(req.body);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async restoreStock(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const data = await productsService.restoreStock(req.body.orderId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateRating(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { averageRating, reviewCount } = req.body;
      await productsService.updateRating(req.params.id, averageRating, reviewCount);
      res.status(200).json({ success: true, data: { averageRating, reviewCount } });
    } catch (error) {
      next(error);
    }
  }
}

export const productsController = new ProductsController();
