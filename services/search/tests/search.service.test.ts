const mockIndex = {
  search: jest.fn(),
  getCategories: jest.fn(),
  getSuggestions: jest.fn(),
  upsert: jest.fn(),
  delete: jest.fn(),
  isEmpty: jest.fn(),
  insertMissing: jest.fn(),
};
const mockLogs = { log: jest.fn(), getTrending: jest.fn(), recordClick: jest.fn() };
const mockRequest = jest.fn();
const mockSubscribe = jest.fn();

jest.mock('../src/repositories', () => ({ searchIndexRepository: mockIndex, searchLogRepository: mockLogs }));
jest.mock('axios', () => ({ __esModule: true, default: { request: mockRequest } }));
jest.mock('@ecommerce/events', () => ({ createEventBus: () => ({ subscribe: mockSubscribe }) }));

import { searchService } from '../src/modules/search/search.service';
import { handleProductEvent, subscribeToProductEvents } from '../src/modules/search/product-events';
import { backfillIfEmpty } from '../src/modules/search/backfill';
import { searchQuerySchema } from '../src/modules/search/search.validator';

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const row = {
  id: 'index-row',
  productId: PRODUCT_ID,
  name: 'Desk Lamp',
  slug: 'desk-lamp',
  description: null,
  categoryName: 'Lighting',
  brandName: null,
  sku: 'SKU-1',
  price: '19.99',
  currency: 'USD',
  imageUrl: 'https://img/1.png',
  tags: ['light'],
  isActive: true,
};
const query = (input: Record<string, string>) => searchQuerySchema.parse(input);

beforeEach(() => {
  jest.resetAllMocks();
  mockIndex.search.mockResolvedValue({ items: [row], total: 21 });
  mockIndex.getCategories.mockResolvedValue(['Lighting']);
  mockLogs.log.mockResolvedValue({ id: 'log-1' });
});

describe('search', () => {
  it('returns product-shaped results with the product id', async () => {
    const result = await searchService.search(query({ q: 'lamp', page: '2', limit: '10' }));
    expect(result.products[0]).toMatchObject({
      id: PRODUCT_ID,
      name: 'Desk Lamp',
      slug: 'desk-lamp',
      basePrice: 19.99,
      images: ['https://img/1.png'],
    });
    expect(result.pagination).toEqual({ page: 2, limit: 10, total: 21, totalPages: 3 });
    expect(result.categories).toEqual(['Lighting']);
  });

  it('returns an empty image list when there is no image', async () => {
    mockIndex.search.mockResolvedValue({ items: [{ ...row, imageUrl: null }], total: 1 });
    expect((await searchService.search(query({ q: 'x' }))).products[0].images).toEqual([]);
  });

  it('clamps the page size', () => {
    expect(query({ q: 'x', limit: '9999' }).limit).toBe(100);
    expect(query({ q: 'x', limit: '-4' }).limit).toBe(1);
  });

  it('logs only the first page, and works when logging fails', async () => {
    await searchService.search(query({ q: 'lamp', page: '2' }), 'u1');
    expect(mockLogs.log).not.toHaveBeenCalled();
    expect((await searchService.search(query({ q: 'lamp' }), 'u1')).logId).toBe('log-1');
    mockLogs.log.mockRejectedValue(new Error('db'));
    expect((await searchService.search(query({ q: 'lamp' }), 'u1')).logId).toBeNull();
  });
});

describe('click log', () => {
  it('passes the caller as owner and answers 404 for a foreign log', async () => {
    mockLogs.recordClick.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await searchService.logClick('u1', PRODUCT_ID, 'log-1');
    expect(mockLogs.recordClick).toHaveBeenCalledWith('log-1', 'u1', PRODUCT_ID);
    await expect(searchService.logClick('u2', PRODUCT_ID, 'log-1')).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('product events', () => {
  const event = {
    id: PRODUCT_ID,
    name: 'Desk Lamp',
    slug: 'desk-lamp',
    description: null,
    categoryName: 'Lighting',
    brandName: null,
    sku: 'SKU-1',
    price: 19.99,
    imageUrl: null,
    tags: ['light'],
    isActive: false,
  };

  it('subscribes to every product event', async () => {
    await subscribeToProductEvents();
    expect(mockSubscribe).toHaveBeenCalledWith('search.product.index', ['product.*'], handleProductEvent);
  });

  it.each(['product.created', 'product.updated', 'product.inventory_changed'])('indexes on %s', async (key) => {
    await handleProductEvent(key, event);
    expect(mockIndex.upsert).toHaveBeenCalledWith(event);
  });

  it('removes on product.deleted', async () => {
    await handleProductEvent('product.deleted', { id: PRODUCT_ID });
    expect(mockIndex.delete).toHaveBeenCalledWith(PRODUCT_ID);
  });

  it('throws on a bad payload and on a failed write', async () => {
    await expect(handleProductEvent('product.updated', { id: PRODUCT_ID })).rejects.toThrow();
    mockIndex.upsert.mockRejectedValue(new Error('db down'));
    await expect(handleProductEvent('product.updated', event)).rejects.toThrow('db down');
  });
});

describe('backfill', () => {
  const product = {
    id: PRODUCT_ID,
    name: 'Desk Lamp',
    slug: 'desk-lamp',
    description: null,
    sku: 'SKU-1',
    basePrice: 19.99,
    images: ['https://img/1.png'],
    tags: [],
    isActive: true,
    category: { name: 'Lighting' },
    brand: null,
  };

  it('does nothing when the index has products', async () => {
    mockIndex.isEmpty.mockResolvedValue(false);
    await expect(backfillIfEmpty()).resolves.toBe(0);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('copies every page with signed internal requests', async () => {
    mockIndex.isEmpty.mockResolvedValue(true);
    mockIndex.insertMissing.mockResolvedValue(1);
    mockRequest.mockResolvedValue({ data: { data: { products: [product], pagination: { totalPages: 2 } } } });
    await expect(backfillIfEmpty()).resolves.toBe(2);
    expect(mockRequest.mock.calls.map(([r]) => r.url)).toEqual([
      '/api/v1/products?page=1&limit=100',
      '/api/v1/products?page=2&limit=100',
    ]);
    const { headers } = mockRequest.mock.calls[0][0];
    expect(headers['x-internal-service']).toBe('search');
    expect(headers['x-inter-service-signature']).toMatch(/^[a-f0-9]{64}$/);
    expect(mockIndex.insertMissing).toHaveBeenCalledWith([
      expect.objectContaining({ id: PRODUCT_ID, price: 19.99, categoryName: 'Lighting', imageUrl: 'https://img/1.png' }),
    ]);
  });

  it('reports an unreachable product service instead of hiding it', async () => {
    mockIndex.isEmpty.mockResolvedValue(true);
    mockRequest.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(backfillIfEmpty()).rejects.toThrow('ECONNREFUSED');
  });
});
