import { Prisma } from '@prisma/search';
import prisma from './prisma.client';
import type { IndexedProduct } from '../modules/search/search.types';
import type { SearchQuery } from '../modules/search/search.validator';

const ORDER_BY: Record<SearchQuery['sort'], Prisma.ProductSearchIndexOrderByWithRelationInput[]> = {
  // There is no ranking score; by name is at least stable and predictable.
  relevance: [{ name: 'asc' }, { id: 'asc' }],
  newest: [{ createdAt: 'desc' }, { id: 'asc' }],
  price_asc: [{ price: 'asc' }, { id: 'asc' }],
  price_desc: [{ price: 'desc' }, { id: 'asc' }],
};

const toRow = (product: IndexedProduct) => ({
  productId: product.id,
  name: product.name,
  slug: product.slug ?? null,
  description: product.description ?? null,
  categoryName: product.categoryName ?? null,
  brandName: product.brandName ?? null,
  sku: product.sku ?? null,
  price: product.price,
  imageUrl: product.imageUrl ?? null,
  tags: product.tags ?? [],
  isActive: product.isActive ?? true,
});

export class SearchIndexRepository {
  async upsert(product: IndexedProduct): Promise<void> {
    const row = toRow(product);
    await prisma.productSearchIndex.upsert({
      where: { productId: product.id },
      create: row,
      update: row,
    });
  }

  /** Adds products that are not indexed yet and returns how many were added. */
  async insertMissing(products: IndexedProduct[]): Promise<number> {
    const { count } = await prisma.productSearchIndex.createMany({
      data: products.map(toRow),
      skipDuplicates: true,
    });
    return count;
  }

  /** Deleting a product that was never indexed is fine. */
  async delete(productId: string): Promise<void> {
    await prisma.productSearchIndex.deleteMany({ where: { productId } });
  }

  async isEmpty(): Promise<boolean> {
    return (await prisma.productSearchIndex.findFirst({ select: { id: true } })) === null;
  }

  async search({ q, category, brand, minPrice, maxPrice, sort, page, limit }: SearchQuery) {
    const where: Prisma.ProductSearchIndexWhereInput = { isActive: true };
    if (q) {
      const contains = { contains: q, mode: 'insensitive' as const };
      where.OR = [
        { name: contains },
        { description: contains },
        { categoryName: contains },
        { brandName: contains },
        { sku: contains },
      ];
    }
    if (category) where.categoryName = { equals: category, mode: 'insensitive' };
    if (brand) where.brandName = { equals: brand, mode: 'insensitive' };
    if (minPrice !== undefined || maxPrice !== undefined) {
      where.price = { gte: minPrice, lte: maxPrice };
    }

    const [items, total] = await Promise.all([
      prisma.productSearchIndex.findMany({
        where,
        orderBy: ORDER_BY[sort],
        take: limit,
        skip: (page - 1) * limit,
      }),
      prisma.productSearchIndex.count({ where }),
    ]);
    return { items, total };
  }

  async getCategories(): Promise<string[]> {
    const rows = await prisma.productSearchIndex.findMany({
      where: { isActive: true, categoryName: { not: null } },
      select: { categoryName: true },
      distinct: ['categoryName'],
      orderBy: { categoryName: 'asc' },
    });
    return rows.map((row) => row.categoryName).filter((name): name is string => name !== null);
  }

  async getSuggestions(prefix: string, limit: number): Promise<string[]> {
    const rows = await prisma.productSearchIndex.findMany({
      where: { isActive: true, name: { startsWith: prefix, mode: 'insensitive' } },
      select: { name: true },
      distinct: ['name'],
      take: limit,
      orderBy: { name: 'asc' },
    });
    return rows.map((row) => row.name);
  }
}

export const searchIndexRepository = new SearchIndexRepository();
