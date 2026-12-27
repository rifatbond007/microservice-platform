import { cartRepository, cartItemRepository } from '../../repositories';
import { AppError, NotFoundError } from '@ecommerce/common';
import { logger } from '../../lib/logger';
import { config } from '../../config';
import { getProductSummaries, getUnitPrice } from '../../lib/product-client';
import { roundMoney } from '../../utils/money';

export interface CartItemResponse {
  id: string;
  cartId: string;
  productId: string;
  variantId: string | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  /** From the product service; null when it could not be reached. */
  productName: string | null;
  productImage: string | null;
  stock: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CartResponse {
  id: string;
  sessionId: string | null;
  userId: string | null;
  currency: string;
  subtotal: number;
  taxTotal: number;
  shippingTotal: number;
  discountTotal: number;
  total: number;
  couponCode: string | null;
  items: CartItemResponse[];
  createdAt: Date;
  updatedAt: Date;
}

export class CartsService {
  private async formatCartResponse(cart: any): Promise<CartResponse> {
    const products = await getProductSummaries(cart.items.map((item: any) => item.productId));
    return {
      id: cart.id,
      sessionId: cart.sessionId,
      userId: cart.userId,
      currency: cart.currency,
      subtotal: Number(cart.subtotal),
      taxTotal: Number(cart.taxTotal),
      shippingTotal: Number(cart.shippingTotal),
      discountTotal: Number(cart.discountTotal),
      total: Number(cart.total),
      couponCode: cart.couponCode,
      items: cart.items.map((item: any) => ({
        id: item.id,
        cartId: item.cartId,
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
        totalPrice: Number(item.totalPrice),
        productName: products.get(item.productId)?.name ?? null,
        productImage: products.get(item.productId)?.image ?? null,
        stock: products.get(item.productId)?.stock ?? null,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      })),
      createdAt: cart.createdAt,
      updatedAt: cart.updatedAt,
    };
  }

  /** Loads a cart, hiding other users' carts behind the same 404. */
  private async ownedCart(userId: string, cartId: string) {
    const cart = await cartRepository.findById(cartId);
    if (!cart || cart.userId !== userId) {
      throw new NotFoundError('Cart');
    }
    return cart;
  }

  async getCart(userId: string): Promise<CartResponse> {
    const cart = await cartRepository.findByUserId(userId);
    if (!cart) {
      throw new NotFoundError('Cart');
    }
    return this.formatCartResponse(cart);
  }

  async getCartById(userId: string, cartId: string): Promise<CartResponse> {
    return this.formatCartResponse(await this.ownedCart(userId, cartId));
  }

  async getOrCreateCart(userId: string): Promise<CartResponse> {
    return this.formatCartResponse(await cartRepository.findOrCreate({ userId }));
  }

  async addItem(
    userId: string,
    cartId: string,
    productId: string,
    variantId: string | undefined,
    quantity: number
  ): Promise<CartResponse> {
    await this.ownedCart(userId, cartId);
    const unitPrice = await getUnitPrice(productId, variantId);
    const existingItem = await cartItemRepository.findByCartAndProduct(cartId, productId, variantId);

    if (existingItem) {
      const newQuantity = existingItem.quantity + quantity;
      await cartItemRepository.update(existingItem.id, {
        quantity: newQuantity,
        unitPrice,
        totalPrice: roundMoney(newQuantity * unitPrice),
      });
    } else {
      await cartItemRepository.create({
        cartId,
        productId,
        variantId,
        quantity,
        unitPrice,
        totalPrice: roundMoney(quantity * unitPrice),
      });
    }

    logger.info('Item added to cart', { cartId, productId, quantity });
    return this.recalculateCart(cartId);
  }

  async updateItem(userId: string, cartId: string, itemId: string, quantity: number): Promise<CartResponse> {
    await this.ownedCart(userId, cartId);
    const item = await cartItemRepository.findById(itemId);
    if (!item || item.cartId !== cartId) {
      throw new NotFoundError('Cart item');
    }

    if (quantity <= 0) {
      await cartItemRepository.delete(itemId);
    } else {
      const unitPrice = await getUnitPrice(item.productId, item.variantId ?? undefined);
      await cartItemRepository.update(itemId, { quantity, unitPrice, totalPrice: roundMoney(quantity * unitPrice) });
    }

    logger.info('Cart item updated', { cartId, itemId, quantity });
    return this.recalculateCart(cartId);
  }

  async removeItem(userId: string, cartId: string, itemId: string): Promise<CartResponse> {
    await this.ownedCart(userId, cartId);
    const item = await cartItemRepository.findById(itemId);
    if (!item || item.cartId !== cartId) {
      throw new NotFoundError('Cart item');
    }

    await cartItemRepository.delete(itemId);
    logger.info('Cart item removed', { cartId, itemId });
    return this.recalculateCart(cartId);
  }

  async clearCart(userId: string, cartId: string): Promise<CartResponse> {
    await this.ownedCart(userId, cartId);
    await cartRepository.clearItems(cartId);
    const cart = await cartRepository.update(cartId, {
      subtotal: 0,
      taxTotal: 0,
      shippingTotal: 0,
      discountTotal: 0,
      total: 0,
    });
    logger.info('Cart cleared', { cartId });
    return this.formatCartResponse(cart);
  }

  /** There is no coupon catalogue, so no code can be valid. */
  async applyCoupon(userId: string, cartId: string, _couponCode: string): Promise<never> {
    await this.ownedCart(userId, cartId);
    throw new AppError(400, 'COUPON_INVALID', 'This coupon code is not valid');
  }

  async removeCoupon(userId: string, cartId: string): Promise<CartResponse> {
    await this.ownedCart(userId, cartId);
    const cart = await cartRepository.update(cartId, { couponCode: null });
    logger.info('Coupon removed', { cartId });
    return this.formatCartResponse(cart);
  }

  async deleteCart(userId: string, cartId: string): Promise<void> {
    await this.ownedCart(userId, cartId);
    await cartRepository.delete(cartId);
    logger.info('Cart deleted', { cartId });
  }

  private async recalculateCart(cartId: string): Promise<CartResponse> {
    const cart = await cartRepository.findById(cartId);
    if (!cart) {
      throw new NotFoundError('Cart');
    }

    const subtotal = roundMoney(
      cart.items.reduce((sum: number, item: { totalPrice: unknown }) => sum + Number(item.totalPrice), 0)
    );
    const taxTotal = roundMoney(subtotal * config.tax.rate);
    const total = roundMoney(subtotal + taxTotal + Number(cart.shippingTotal) - Number(cart.discountTotal));

    return this.formatCartResponse(await cartRepository.update(cartId, { subtotal, taxTotal, total }));
  }
}

export const cartsService = new CartsService();
