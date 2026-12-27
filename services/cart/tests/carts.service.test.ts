import { NotFoundError } from '@ecommerce/common';

const cartRepo: Record<string, jest.Mock> = {
  findById: jest.fn(),
  findByUserId: jest.fn(),
  findOrCreate: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  clearItems: jest.fn(),
};
const itemRepo: Record<string, jest.Mock> = {
  findById: jest.fn(),
  findByCartAndProduct: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
};
const savedRepo: Record<string, jest.Mock> = {
  findById: jest.fn(),
  findByUserId: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
};
const getUnitPrice = jest.fn();
const getProductSummaries = jest.fn();

jest.mock('../src/repositories', () => ({
  cartRepository: cartRepo,
  cartItemRepository: itemRepo,
  savedCartRepository: savedRepo,
}));
jest.mock('../src/lib/product-client', () => ({
  getUnitPrice: (...args: unknown[]) => getUnitPrice(...args),
  getProductSummaries: (...args: unknown[]) => getProductSummaries(...args),
}));
jest.mock('../src/lib/logger', () => ({ logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() } }));

import { cartsService } from '../src/modules/carts/carts.service';
import { savedCartsService } from '../src/modules/saved-carts/saved-carts.service';

const item = { id: 'item-1', cartId: 'cart-1', productId: 'p1', variantId: null, quantity: 2, unitPrice: '50.00', totalPrice: '100.00' };
const cart = {
  id: 'cart-1', userId: 'u1', sessionId: null, currency: 'USD', couponCode: null,
  subtotal: '0', taxTotal: '0', shippingTotal: '0', discountTotal: '0', total: '0', items: [] as any[],
};
const full = { ...cart, items: [item] };

beforeEach(() => {
  jest.resetAllMocks();
  getProductSummaries.mockResolvedValue(new Map());
  getUnitPrice.mockResolvedValue(50);
  cartRepo.update.mockImplementation(async (_id, data) => ({ ...full, ...data }));
});

describe('CartsService', () => {
  it('returns the cart with names, images and stock', async () => {
    cartRepo.findByUserId.mockResolvedValue(full);
    getProductSummaries.mockResolvedValue(new Map([['p1', { name: 'Lamp', image: 'a.png', stock: 4 }]]));
    const result = await cartsService.getCart('u1');
    expect(result.items[0]).toMatchObject({ productName: 'Lamp', productImage: 'a.png', stock: 4, unitPrice: 50 });
  });

  it('still returns the cart when product data is missing', async () => {
    cartRepo.findByUserId.mockResolvedValue(full);
    const result = await cartsService.getCart('u1');
    expect(result.items[0]).toMatchObject({ productName: null, productImage: null, stock: null });
  });

  it('answers 404 when the user has no cart', async () => {
    cartRepo.findByUserId.mockResolvedValue(null);
    await expect(cartsService.getCart('u1')).rejects.toThrow(NotFoundError);
  });

  it('creates a cart for the user', async () => {
    cartRepo.findOrCreate.mockResolvedValue(cart);
    expect((await cartsService.getOrCreateCart('u1')).id).toBe('cart-1');
    expect(cartRepo.findOrCreate).toHaveBeenCalledWith({ userId: 'u1' });
  });

  it('adds a new item at the product price and recalculates totals', async () => {
    cartRepo.findById.mockResolvedValueOnce(cart).mockResolvedValueOnce(full);
    itemRepo.findByCartAndProduct.mockResolvedValue(null);
    const result = await cartsService.addItem('u1', 'cart-1', 'p1', undefined, 2);
    expect(itemRepo.create).toHaveBeenCalledWith(expect.objectContaining({ unitPrice: 50, totalPrice: 100, quantity: 2 }));
    expect(result).toMatchObject({ subtotal: 100, taxTotal: 10, total: 110 });
  });

  it('merges into an existing line and re-prices it', async () => {
    getUnitPrice.mockResolvedValue(19.99);
    cartRepo.findById.mockResolvedValue(full);
    itemRepo.findByCartAndProduct.mockResolvedValue(item);
    await cartsService.addItem('u1', 'cart-1', 'p1', undefined, 1);
    expect(itemRepo.update).toHaveBeenCalledWith('item-1', { quantity: 3, unitPrice: 19.99, totalPrice: 59.97 });
    expect(itemRepo.create).not.toHaveBeenCalled();
  });

  it('does not add a product that no longer exists', async () => {
    cartRepo.findById.mockResolvedValue(cart);
    getUnitPrice.mockRejectedValue(new NotFoundError('Product'));
    await expect(cartsService.addItem('u1', 'cart-1', 'p1', undefined, 1)).rejects.toThrow('Product not found');
    expect(itemRepo.create).not.toHaveBeenCalled();
  });

  it('updates a quantity, and removes the line at zero', async () => {
    cartRepo.findById.mockResolvedValue(full);
    itemRepo.findById.mockResolvedValue(item);
    await cartsService.updateItem('u1', 'cart-1', 'item-1', 3);
    expect(itemRepo.update).toHaveBeenCalledWith('item-1', expect.objectContaining({ quantity: 3, totalPrice: 150 }));
    await cartsService.updateItem('u1', 'cart-1', 'item-1', 0);
    expect(itemRepo.delete).toHaveBeenCalledWith('item-1');
  });

  it("refuses another cart's item", async () => {
    cartRepo.findById.mockResolvedValue(full);
    itemRepo.findById.mockResolvedValue({ ...item, cartId: 'cart-2' });
    await expect(cartsService.updateItem('u1', 'cart-1', 'item-1', 1)).rejects.toThrow('Cart item not found');
    await expect(cartsService.removeItem('u1', 'cart-1', 'item-1')).rejects.toThrow('Cart item not found');
    expect(itemRepo.delete).not.toHaveBeenCalled();
  });

  it('removes an item, clears and deletes', async () => {
    cartRepo.findById.mockResolvedValue(full);
    itemRepo.findById.mockResolvedValue(item);
    await cartsService.removeItem('u1', 'cart-1', 'item-1');
    expect(itemRepo.delete).toHaveBeenCalledWith('item-1');
    await cartsService.clearCart('u1', 'cart-1');
    expect(cartRepo.clearItems).toHaveBeenCalledWith('cart-1');
    await cartsService.deleteCart('u1', 'cart-1');
    expect(cartRepo.delete).toHaveBeenCalledWith('cart-1');
  });

  it('rejects every coupon and stores nothing', async () => {
    cartRepo.findById.mockResolvedValue(full);
    await expect(cartsService.applyCoupon('u1', 'cart-1', 'SAVE10')).rejects.toMatchObject({
      statusCode: 400,
      errorCode: 'COUPON_INVALID',
    });
    expect(cartRepo.update).not.toHaveBeenCalled();
  });

  const operations: [string, () => Promise<unknown>][] = [
    ['getCartById', () => cartsService.getCartById('intruder', 'cart-1')],
    ['addItem', () => cartsService.addItem('intruder', 'cart-1', 'p1', undefined, 1)],
    ['updateItem', () => cartsService.updateItem('intruder', 'cart-1', 'item-1', 1)],
    ['removeItem', () => cartsService.removeItem('intruder', 'cart-1', 'item-1')],
    ['clearCart', () => cartsService.clearCart('intruder', 'cart-1')],
    ['applyCoupon', () => cartsService.applyCoupon('intruder', 'cart-1', 'X')],
    ['removeCoupon', () => cartsService.removeCoupon('intruder', 'cart-1')],
    ['deleteCart', () => cartsService.deleteCart('intruder', 'cart-1')],
    ['save', () => savedCartsService.createSavedCart('intruder', 'mine', 'cart-1')],
  ];
  it.each(operations)("%s answers 404 for someone else's cart", async (_name, operation) => {
    cartRepo.findById.mockResolvedValue(full);
    await expect(operation()).rejects.toMatchObject({ statusCode: 404 });
    for (const write of [cartRepo.update, cartRepo.delete, cartRepo.clearItems, itemRepo.create, itemRepo.update, itemRepo.delete, savedRepo.create]) {
      expect(write).not.toHaveBeenCalled();
    }
  });
});

describe('SavedCartsService', () => {
  const saved = { id: 's1', userId: 'u1', name: 'Later', originalCartId: 'cart-1', items: [{ productId: 'p1', quantity: 2, unitPrice: 50 }, { productId: 'p2', quantity: 1, unitPrice: 5 }] };

  it('snapshots the cart and reports count and total', async () => {
    cartRepo.findById.mockResolvedValue(full);
    savedRepo.create.mockImplementation(async (data) => ({ id: 's1', ...data }));
    const result = await savedCartsService.createSavedCart('u1', 'Later', 'cart-1');
    expect(result).toMatchObject({ name: 'Later', itemCount: 2, total: 100, originalCartId: 'cart-1' });
  });

  it('refuses to save an empty cart', async () => {
    cartRepo.findById.mockResolvedValue(cart);
    await expect(savedCartsService.createSavedCart('u1', 'Later', 'cart-1')).rejects.toMatchObject({ statusCode: 400 });
  });

  it("hides another user's saved cart", async () => {
    savedRepo.findById.mockResolvedValue(saved);
    await expect(savedCartsService.restoreSavedCart('s1', 'intruder')).rejects.toMatchObject({ statusCode: 404 });
    await expect(savedCartsService.deleteSavedCart('s1', 'intruder')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('restores at current prices and skips withdrawn products', async () => {
    savedRepo.findById.mockResolvedValue(saved);
    cartRepo.findOrCreate.mockResolvedValue(cart);
    cartRepo.findById.mockResolvedValue(cart);
    itemRepo.findByCartAndProduct.mockResolvedValue(null);
    getUnitPrice.mockImplementation(async (id) => {
      if (id === 'p2') throw new NotFoundError('Product');
      return 60;
    });
    await savedCartsService.restoreSavedCart('s1', 'u1');
    expect(itemRepo.create).toHaveBeenCalledTimes(1);
    expect(itemRepo.create).toHaveBeenCalledWith(expect.objectContaining({ productId: 'p1', unitPrice: 60, totalPrice: 120 }));
  });
});
