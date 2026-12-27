import axios from 'axios';
import { config } from '../../config';
import { buildServiceRequest } from '../../lib/inter-service';
import { logger } from '../../lib/logger';
import { searchIndexRepository } from '../../repositories';
import type { IndexedProduct } from './search.types';

const PAGE_SIZE = 100;
const RETRY_MS = 15_000;
const MAX_ATTEMPTS = 20;

interface CatalogueProduct {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sku: string;
  basePrice: number;
  images: string[];
  tags: string[];
  isActive: boolean;
  category: { name: string } | null;
  brand: { name: string } | null;
}

const fetchPage = async (page: number) => {
  const request = buildServiceRequest({
    method: 'GET',
    path: '/api/v1/products',
    query: { page, limit: PAGE_SIZE },
  });
  const response = await axios.request({
    baseURL: config.productService.url,
    timeout: 5000,
    ...request,
    headers: { ...request.headers, 'x-internal-service': 'search' },
  });
  return response.data.data as { products: CatalogueProduct[]; pagination: { totalPages: number } };
};

const toIndexed = (product: CatalogueProduct): IndexedProduct => ({
  id: product.id,
  name: product.name,
  slug: product.slug,
  description: product.description,
  categoryName: product.category?.name,
  brandName: product.brand?.name,
  sku: product.sku,
  price: product.basePrice,
  imageUrl: product.images[0],
  tags: product.tags,
  isActive: product.isActive,
});

/**
 * Copies the catalogue into an empty index. Products already present are left
 * alone, because an event that arrived meanwhile is newer than this snapshot.
 */
export const backfillIfEmpty = async (): Promise<number> => {
  if (!(await searchIndexRepository.isEmpty())) return 0;
  let indexed = 0;
  for (let page = 1, totalPages = 1; page <= totalPages; page += 1) {
    const { products, pagination } = await fetchPage(page);
    indexed += await searchIndexRepository.insertMissing(products.map(toIndexed));
    totalPages = pagination.totalPages;
  }
  return indexed;
};

/** Runs the backfill without delaying startup; product may still be booting, so it retries. */
export const startBackfill = (attempt = 1): void => {
  backfillIfEmpty().then(
    (count) => {
      if (count) logger.info(`Backfilled ${count} products into the search index`);
    },
    (error) => {
      const message = error instanceof Error ? error.message : String(error);
      if (attempt >= MAX_ATTEMPTS) {
        logger.error('Search backfill gave up', { attempt, error: message });
        return;
      }
      logger.warn('Search backfill failed, will retry', { attempt, error: message });
      setTimeout(() => startBackfill(attempt + 1), RETRY_MS).unref();
    }
  );
};
