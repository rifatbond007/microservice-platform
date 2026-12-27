import { Response, NextFunction } from 'express';
import { cartsService } from './carts.service';
import type { AuthenticatedRequest } from './carts.types';

export class CartsController {
  async getCart(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.id;
      
      const cart = await cartsService.getCart(userId);
      res.status(200).json({ success: true, data: cart });
    } catch (error) {
      next(error);
    }
  }

  async getCartById(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const cart = await cartsService.getCartById(req.user!.id, req.params.cartId);
      res.status(200).json({ success: true, data: cart });
    } catch (error) {
      next(error);
    }
  }

  async getOrCreateCart(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.id;
      
      const cart = await cartsService.getOrCreateCart(userId);
      res.status(200).json({ success: true, data: cart });
    } catch (error) {
      next(error);
    }
  }

  async addItem(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { cartId, productId, variantId, quantity } = req.body;
      const cart = await cartsService.addItem(req.user!.id, cartId, productId, variantId, quantity);
      res.status(200).json({ success: true, data: cart });
    } catch (error) {
      next(error);
    }
  }

  async updateItem(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { cartId, itemId } = req.params;
      const { quantity } = req.body;
      const cart = await cartsService.updateItem(req.user!.id, cartId, itemId, quantity);
      res.status(200).json({ success: true, data: cart });
    } catch (error) {
      next(error);
    }
  }

  async removeItem(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { cartId, itemId } = req.params;
      const cart = await cartsService.removeItem(req.user!.id, cartId, itemId);
      res.status(200).json({ success: true, data: cart });
    } catch (error) {
      next(error);
    }
  }

  async clearCart(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { cartId } = req.params;
      const cart = await cartsService.clearCart(req.user!.id, cartId);
      res.status(200).json({ success: true, data: cart });
    } catch (error) {
      next(error);
    }
  }

  async applyCoupon(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { cartId } = req.params;
      // Prefer `code` (api-test contract), fall back to legacy `couponCode`.
      const couponCode = req.body.code ?? req.body.couponCode;
      const cart = await cartsService.applyCoupon(req.user!.id, cartId, couponCode);
      res.status(200).json({ success: true, data: cart });
    } catch (error) {
      next(error);
    }
  }

  async removeCoupon(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { cartId } = req.params;
      const cart = await cartsService.removeCoupon(req.user!.id, cartId);
      res.status(200).json({ success: true, data: cart });
    } catch (error) {
      next(error);
    }
  }

  async deleteCart(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { cartId } = req.params;
      await cartsService.deleteCart(req.user!.id, cartId);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
}

export const cartsController = new CartsController();
