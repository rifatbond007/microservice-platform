import { cartRepository, savedCartRepository } from '../../repositories';
import { ConflictError, NotFoundError, ValidationError } from '@ecommerce/common';
import { logger } from '../../lib/logger';
import { getUnitPrice } from '../../lib/product-client';
import { roundMoney } from '../../utils/money';
import { cartsService, CartResponse } from '../carts/carts.service';

export interface SavedCartItem {
  productId: string;
  variantId?: string;
  quantity: number;
  /** Price when saved. For display only: restoring uses the current price. */
  unitPrice?: number;
}

export interface SavedCartResponse {
  id: string;
  userId: string;
  name: string;
  items: SavedCartItem[];
  itemCount: number;
  total: number;
  originalCartId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export class SavedCartsService {
  private formatSavedCartResponse(cart: any): SavedCartResponse {
    const items = cart.items as SavedCartItem[];
    return {
      id: cart.id,
      userId: cart.userId,
      name: cart.name,
      items,
      itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
      total: roundMoney(items.reduce((sum, item) => sum + (item.unitPrice ?? 0) * item.quantity, 0)),
      originalCartId: cart.originalCartId,
      createdAt: cart.createdAt,
      updatedAt: cart.updatedAt,
    };
  }

  private async ownedSavedCart(id: string, userId: string) {
    const cart = await savedCartRepository.findById(id);
    if (!cart || cart.userId !== userId) {
      throw new NotFoundError('Saved cart');
    }
    return cart;
  }

  async getSavedCarts(userId: string): Promise<SavedCartResponse[]> {
    const carts = await savedCartRepository.findByUserId(userId);
    return carts.map((cart: unknown) => this.formatSavedCartResponse(cart));
  }

  async getSavedCartById(id: string, userId: string): Promise<SavedCartResponse> {
    return this.formatSavedCartResponse(await this.ownedSavedCart(id, userId));
  }

  /** Snapshots one of the caller's carts. The cart itself is left as it is. */
  async createSavedCart(userId: string, name: string, cartId: string): Promise<SavedCartResponse> {
    const source = await cartRepository.findById(cartId);
    if (!source || source.userId !== userId) {
      throw new NotFoundError('Cart');
    }
    if (source.items.length === 0) {
      throw new ValidationError('Cart is empty');
    }

    const cart = await savedCartRepository.create({
      userId,
      name,
      items: source.items.map((item: any) => ({
        productId: item.productId,
        ...(item.variantId && { variantId: item.variantId }),
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
      })),
      originalCartId: cartId,
    });
    logger.info('Saved cart created', { cartId: cart.id, userId });
    return this.formatSavedCartResponse(cart);
  }

  async updateSavedCart(id: string, userId: string, name: string, items?: SavedCartItem[]): Promise<SavedCartResponse> {
    await this.ownedSavedCart(id, userId);
    const priced =
      items &&
      (await Promise.all(
        items.map(async ({ productId, variantId, quantity }) => ({
          productId,
          ...(variantId && { variantId }),
          quantity,
          unitPrice: await getUnitPrice(productId, variantId),
        }))
      ));

    const updated = await savedCartRepository.update(id, { name, ...(priced && { items: priced }) });
    logger.info('Saved cart updated', { cartId: id });
    return this.formatSavedCartResponse(updated);
  }

  async deleteSavedCart(id: string, userId: string): Promise<void> {
    await this.ownedSavedCart(id, userId);
    await savedCartRepository.delete(id);
    logger.info('Saved cart deleted', { cartId: id });
  }

  /** Adds the saved lines to the active cart at current prices. */
  async restoreSavedCart(id: string, userId: string): Promise<CartResponse> {
    const saved = await this.getSavedCartById(id, userId);
    const active = await cartsService.getOrCreateCart(userId);
    let restored = 0;
    for (const item of saved.items) {
      try {
        await cartsService.addItem(userId, active.id, item.productId, item.variantId, item.quantity);
        restored += 1;
      } catch (error) {
        // Products withdrawn since saving are left out; anything else is a real failure.
        if (!(error instanceof NotFoundError)) throw error;
        logger.warn('Saved item is no longer available', { savedCartId: id, productId: item.productId });
      }
    }
    if (saved.items.length > 0 && restored === 0) {
      throw new ConflictError('None of the saved items are available any more');
    }
    return cartsService.getCartById(userId, active.id);
  }
}

export const savedCartsService = new SavedCartsService();
