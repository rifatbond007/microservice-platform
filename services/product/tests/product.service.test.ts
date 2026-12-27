import { admin, otherSeller, productRow, seller } from './helpers';

const mockProducts = {
  findById: jest.fn(),
  findManyByIds: jest.fn(),
  findBySku: jest.fn(),
  slugExists: jest.fn(),
  findAll: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  updateRating: jest.fn(),
};
const mockStock = { deduct: jest.fn(), restore: jest.fn() };
const mockPublish = jest.fn();

jest.mock('../src/repositories', () => ({
  productRepository: mockProducts,
  stockRepository: mockStock,
}));
jest.mock('@ecommerce/events', () => ({ createEventBus: () => ({ publish: mockPublish }) }));

import { productsService } from '../src/modules/products/products.service';
import { productQuerySchema } from '../src/modules/products/products.validator';

const ID = productRow().id;
const listQuery = (query: Record<string, string> = {}) => productQuerySchema.parse({ query }).query;
const input = { sku: 'SKU-1', name: 'Désk Lamp!', categoryId: 'c1', basePrice: 19.99 };

beforeEach(() => {
  jest.resetAllMocks();
  mockProducts.findBySku.mockResolvedValue(null);
  mockProducts.slugExists.mockResolvedValue(false);
  mockProducts.findAll.mockResolvedValue({ products: [productRow()], total: 1 });
  mockProducts.create.mockImplementation(async (data) => productRow(data));
  mockProducts.update.mockImplementation(async (_id, data) =>
    productRow(Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)))
  );
});

describe('product JSON', () => {
  it('returns numbers, and hides cost fields from the public and from other sellers', async () => {
    mockProducts.findById.mockResolvedValue(productRow());
    for (const caller of [undefined, otherSeller]) {
      const product = await productsService.getProductById(ID, { caller });
      expect(product).toMatchObject({ basePrice: 19.99, averageRating: 4.5, taxRate: 0.2, stock: null });
      expect(product).not.toHaveProperty('costPerItem');
      expect(product).not.toHaveProperty('totalRevenue');
    }
  });

  it('shows cost fields to the owner and to admins', async () => {
    mockProducts.findById.mockResolvedValue(productRow());
    for (const caller of [seller, admin]) {
      await expect(productsService.getProductById(ID, { caller })).resolves.toMatchObject({
        costPerItem: 7.5,
        totalRevenue: 59.97,
      });
    }
  });

  it('sums unreserved stock over all inventory rows', async () => {
    mockProducts.findById.mockResolvedValue(
      productRow({ inventories: [{ quantity: 5, reservedQuantity: 2 }, { quantity: 4, reservedQuantity: 0 }] })
    );
    expect((await productsService.getProductById(ID)).stock).toBe(7);
  });

  it('shows inactive variants only to whoever manages the product', async () => {
    const variant = { id: 'v1', sku: 'V', name: 'Red', price: '1.50', options: {}, isActive: false };
    mockProducts.findById.mockResolvedValue(productRow({ variants: [variant] }));
    expect((await productsService.getProductById(ID)).variants).toEqual([]);
    expect((await productsService.getProductById(ID, { caller: seller })).variants).toEqual([
      { ...variant, price: 1.5 },
    ]);
  });
});

describe('visibility', () => {
  it('hides an inactive product except from owner, admin and other services', async () => {
    mockProducts.findById.mockResolvedValue(productRow({ isActive: false }));
    await expect(productsService.getProductById(ID)).rejects.toMatchObject({ statusCode: 404 });
    await expect(productsService.getProductById(ID, { caller: otherSeller })).rejects.toMatchObject({
      statusCode: 404,
    });
    for (const viewer of [{ caller: seller }, { caller: admin }, { internal: true }]) {
      await expect(productsService.getProductById(ID, viewer)).resolves.toMatchObject({ id: ID });
    }
  });

  it.each([
    ['public asking for inactive', { isActive: 'false' }, {}, true],
    ['internal call without a user', {}, { internal: true }, true],
    ['admin browsing the shop', {}, { caller: admin }, true],
    ['admin asking for inactive', { isActive: 'false' }, { caller: admin }, false],
    ['admin asking for all', { isActive: 'all' }, { caller: admin }, undefined],
    ['admin through the admin service', {}, { caller: admin, internal: true }, undefined],
  ])('%s', async (_name, query, viewer, expected) => {
    await productsService.getProducts(listQuery(query as Record<string, string>), viewer);
    expect(mockProducts.findAll.mock.calls[0][0].isActive).toBe(expected);
  });

  it('lists only the caller’s products in the seller view, inactive ones included', async () => {
    const page = await productsService.getSellerProducts(seller, 2, 5);
    expect(mockProducts.findAll).toHaveBeenCalledWith({ sellerId: 'seller-1' }, 2, 5, 'newest');
    expect(page.pagination).toEqual({ page: 2, limit: 5, total: 1, totalPages: 1 });
  });
});

describe('ownership', () => {
  it('records the seller on create, but not for admins', async () => {
    await productsService.createProduct(input, seller);
    expect(mockProducts.create.mock.calls[0][0].sellerId).toBe('seller-1');
    await productsService.createProduct(input, admin);
    expect(mockProducts.create.mock.calls[1][0].sellerId).toBeNull();
  });

  it('answers 404 when another seller updates or deletes', async () => {
    mockProducts.findById.mockResolvedValue(productRow());
    await expect(productsService.updateProduct(ID, { name: 'x' }, otherSeller)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(productsService.deleteProduct(ID, otherSeller)).rejects.toMatchObject({ statusCode: 404 });
    expect(mockProducts.update).not.toHaveBeenCalled();
    expect(mockProducts.delete).not.toHaveBeenCalled();
    expect(mockPublish).not.toHaveBeenCalled();
  });

  it('lets only admins feature a product', async () => {
    mockProducts.findById.mockResolvedValue(productRow());
    await productsService.updateProduct(ID, { isFeatured: true }, seller);
    expect(mockProducts.update.mock.calls[0][1].isFeatured).toBeUndefined();
    await productsService.updateProduct(ID, { isFeatured: true }, admin);
    expect(mockProducts.update.mock.calls[1][1].isFeatured).toBe(true);
  });
});

describe('create', () => {
  it('generates a slug, adds a suffix when it is taken, and passes stock on', async () => {
    await productsService.createProduct({ ...input, stock: 4 }, seller);
    expect(mockProducts.create.mock.calls[0][0]).toMatchObject({ slug: 'desk-lamp' });
    expect(mockProducts.create.mock.calls[0][0]).not.toHaveProperty('stock');
    expect(mockProducts.create.mock.calls[0][1]).toBe(4);

    mockProducts.slugExists.mockResolvedValue(true);
    await productsService.createProduct(input, seller);
    expect(mockProducts.create.mock.calls[1][0].slug).toMatch(/^desk-lamp-[0-9a-f]{6}$/);
  });

  it('refuses a duplicate SKU and a taken explicit slug', async () => {
    mockProducts.findBySku.mockResolvedValueOnce({ id: 'other' });
    await expect(productsService.createProduct(input, seller)).rejects.toMatchObject({ statusCode: 409 });
    mockProducts.slugExists.mockResolvedValue(true);
    await expect(productsService.createProduct({ ...input, slug: 'taken' }, seller)).rejects.toMatchObject({
      statusCode: 409,
    });
  });
});

describe('events', () => {
  const payload = {
    id: ID,
    name: 'Desk Lamp',
    slug: 'desk-lamp',
    description: 'Bright',
    categoryName: 'Lighting',
    brandName: null,
    sku: 'SKU-1',
    price: 19.99,
    imageUrl: 'https://img/1.png',
    tags: ['light'],
    isActive: true,
  };

  beforeEach(() => mockProducts.findById.mockResolvedValue(productRow()));

  it('publishes the full search payload on update, and stock changes separately', async () => {
    await productsService.updateProduct(ID, { stock: 2 }, seller);
    expect(mockPublish.mock.calls).toEqual([
      ['product.updated', payload],
      ['product.inventory_changed', payload],
    ]);
  });

  it('publishes only the id on delete', async () => {
    await productsService.deleteProduct(ID, seller);
    expect(mockPublish.mock.calls).toEqual([['product.deleted', { id: ID }]]);
  });

  it('announces stock once per order, and survives a failed read afterwards', async () => {
    mockProducts.findManyByIds.mockResolvedValue([productRow()]);
    mockStock.deduct.mockResolvedValueOnce({ applied: true, productIds: [ID] });
    await productsService.deductStock({ orderId: 'o1', items: [] });
    expect(mockPublish.mock.calls).toEqual([['product.inventory_changed', payload]]);

    mockPublish.mockClear();
    mockStock.deduct.mockResolvedValueOnce({ applied: false, productIds: [ID] });
    await expect(productsService.deductStock({ orderId: 'o1', items: [] })).resolves.toEqual({ applied: false });
    expect(mockPublish).not.toHaveBeenCalled();

    mockProducts.findManyByIds.mockRejectedValue(new Error('db down'));
    mockStock.restore.mockResolvedValue({ applied: true, productIds: [ID] });
    await expect(productsService.restoreStock('o1')).resolves.toEqual({ applied: true });
  });
});

it('answers 404 when rating an unknown product', async () => {
  mockProducts.updateRating.mockResolvedValue(false);
  await expect(productsService.updateRating(ID, 4, 1)).rejects.toMatchObject({ statusCode: 404 });
});
