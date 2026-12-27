import type { ProductSearchIndex } from '@prisma/search';
import { NotFoundError } from '@ecommerce/common';
import { searchIndexRepository, searchLogRepository } from '../../repositories';
import { logger } from '../../lib/logger';
import type { SearchQuery } from './search.validator';
import type { IndexedProduct, SearchPage, SearchResult } from './search.types';

const toSearchResult = (item: ProductSearchIndex): SearchResult => ({
  id: item.productId,
  name: item.name,
  slug: item.slug,
  description: item.description,
  categoryName: item.categoryName,
  brandName: item.brandName,
  sku: item.sku,
  basePrice: Number(item.price),
  currency: item.currency,
  images: item.imageUrl ? [item.imageUrl] : [],
  tags: Array.isArray(item.tags) ? (item.tags as string[]) : [],
  isActive: item.isActive,
});

export class SearchService {
  async search(query: SearchQuery, userId?: string): Promise<SearchPage> {
    const { q, page, limit, category, brand, minPrice, maxPrice } = query;
    const [{ items, total }, categories] = await Promise.all([
      searchIndexRepository.search(query),
      searchIndexRepository.getCategories(),
    ]);

    // Only the first page counts as a search; paging through results is not a new one.
    const logId =
      q && page === 1
        ? await this.log({
            userId,
            query: q,
            filters: { category, brand, minPrice, maxPrice },
            resultsCount: total,
          })
        : null;

    return {
      products: items.map(toSearchResult),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      categories,
      logId: userId ? logId : null,
    };
  }

  async getSuggestions(prefix: string, limit: number): Promise<string[]> {
    return searchIndexRepository.getSuggestions(prefix, limit);
  }

  async getTrending(limit: number): Promise<Array<{ query: string; count: number }>> {
    return searchLogRepository.getTrending(limit);
  }

  /** Callers may only annotate their own searches. */
  async logClick(userId: string, productId: string, logId?: string): Promise<void> {
    if (!logId) return;
    if (!(await searchLogRepository.recordClick(logId, userId, productId))) {
      throw new NotFoundError('Search log');
    }
  }

  async indexProduct(product: IndexedProduct): Promise<void> {
    await searchIndexRepository.upsert(product);
    logger.debug(`Indexed product ${product.id}`);
  }

  async removeProduct(productId: string): Promise<void> {
    await searchIndexRepository.delete(productId);
    logger.debug(`Removed product ${productId} from the index`);
  }

  /** Statistics must never break a search. */
  private async log(entry: Parameters<typeof searchLogRepository.log>[0]): Promise<string | null> {
    try {
      return (await searchLogRepository.log(entry)).id;
    } catch (error) {
      logger.warn('Could not log search', { error: error instanceof Error ? error.message : String(error) });
      return null;
    }
  }
}

export const searchService = new SearchService();
