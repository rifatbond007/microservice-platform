import { Prisma } from '@prisma/product';
import prisma from './prisma.client';
import { stockRepository } from './stock.repository';

export type ProductSort = 'newest' | 'price_asc' | 'price_desc' | 'popular' | 'rating';

export interface ProductFilters {
  categoryId?: string;
  brandId?: string;
  sellerId?: string;
  isActive?: boolean;
  isFeatured?: boolean;
  onSale?: boolean;
  search?: string;
  minPrice?: number;
  maxPrice?: number;
}

/** Relations every product response and product event is built from. */
export const productInclude = {
  category: true,
  brand: true,
  variants: { orderBy: { createdAt: 'asc' } },
  inventories: { select: { quantity: true, reservedQuantity: true } },
} satisfies Prisma.ProductInclude;

export type ProductRecord = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

// `id` breaks ties so a row never repeats or goes missing between pages.
const ORDER_BY: Record<ProductSort, Prisma.ProductOrderByWithRelationInput[]> = {
  newest: [{ createdAt: 'desc' }, { id: 'asc' }],
  price_asc: [{ basePrice: 'asc' }, { id: 'asc' }],
  price_desc: [{ basePrice: 'desc' }, { id: 'asc' }],
  popular: [{ totalSold: 'desc' }, { id: 'asc' }],
  rating: [{ averageRating: 'desc' }, { reviewCount: 'desc' }, { id: 'asc' }],
};

const buildWhere = (filters: ProductFilters): Prisma.ProductWhereInput => {
  const where: Prisma.ProductWhereInput = {
    categoryId: filters.categoryId,
    brandId: filters.brandId,
    sellerId: filters.sellerId,
    isActive: filters.isActive,
    isFeatured: filters.isFeatured,
  };
  if (filters.search) {
    const contains = { contains: filters.search, mode: 'insensitive' as const };
    where.OR = [{ name: contains }, { description: contains }, { sku: contains }];
  }
  if (filters.minPrice !== undefined || filters.maxPrice !== undefined) {
    where.basePrice = { gte: filters.minPrice, lte: filters.maxPrice };
  }
  if (filters.onSale !== undefined) {
    const onSale: Prisma.ProductWhereInput = {
      compareAtPrice: { gt: prisma.product.fields.basePrice },
    };
    where.AND = filters.onSale
      ? [onSale]
      : [{ OR: [{ compareAtPrice: null }, { compareAtPrice: { lte: prisma.product.fields.basePrice } }] }];
  }
  return where;
};

export class ProductRepository {
  async findById(id: string): Promise<ProductRecord | null> {
    return prisma.product.findUnique({ where: { id }, include: productInclude });
  }

  async findManyByIds(ids: string[]): Promise<ProductRecord[]> {
    return prisma.product.findMany({ where: { id: { in: ids } }, include: productInclude });
  }

  async findBySlug(slug: string): Promise<ProductRecord | null> {
    return prisma.product.findUnique({ where: { slug }, include: productInclude });
  }

  async findBySku(sku: string) {
    return prisma.product.findUnique({ where: { sku }, select: { id: true } });
  }

  async slugExists(slug: string): Promise<boolean> {
    return (await prisma.product.count({ where: { slug } })) > 0;
  }

  async findAll(filters: ProductFilters, page: number, limit: number, sort: ProductSort = 'newest') {
    const where = buildWhere(filters);
    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        include: productInclude,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: ORDER_BY[sort],
      }),
      prisma.product.count({ where }),
    ]);
    return { products, total };
  }

  /** Creates the product and, when `stock` is given, its default inventory row together. */
  async create(data: Prisma.ProductUncheckedCreateInput, stock?: number): Promise<ProductRecord> {
    const inventories =
      stock === undefined
        ? undefined
        : { create: [{ warehouseId: await stockRepository.defaultWarehouseId(), quantity: stock }] };
    return prisma.product.create({ data: { ...data, inventories }, include: productInclude });
  }

  async update(
    id: string,
    data: Prisma.ProductUncheckedUpdateInput,
    stock?: number
  ): Promise<ProductRecord> {
    if (stock === undefined) {
      return prisma.product.update({ where: { id }, data, include: productInclude });
    }
    const warehouseId = await stockRepository.defaultWarehouseId();
    return prisma.$transaction(async (tx) => {
      await stockRepository.setStock(tx, { productId: id, warehouseId, stock });
      return tx.product.update({ where: { id }, data, include: productInclude });
    });
  }

  async delete(id: string) {
    return prisma.product.delete({ where: { id } });
  }

  /** Returns false when the product does not exist. */
  async updateRating(id: string, averageRating: number, reviewCount: number): Promise<boolean> {
    const { count } = await prisma.product.updateMany({
      where: { id },
      data: { averageRating, reviewCount },
    });
    return count > 0;
  }
}

export const productRepository = new ProductRepository();
