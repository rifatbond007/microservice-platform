import { productRepository, stockRepository } from '../../repositories';
import type { ProductRecord, ProductFilters, ProductSort } from '../../repositories/product.repository';
import { NotFoundError, ConflictError } from '@ecommerce/common';
import { logger } from '../../lib/logger';
import { imageUrls, publishProduct, publishProductDeleted } from '../../lib/events';
import { canManage, isAdmin, type Caller } from '../../utils/access';
import { slugify, withSuffix } from '../../utils/slug';
import type {
  CreateProductInput,
  DeductStockInput,
  ProductQueryInput,
  UpdateProductInput,
} from './products.validator';
import type { ProductPage, ProductResponse } from './products.types';

/** Who is asking. `internal` marks a signed call made by another service itself. */
export interface Viewer {
  caller?: Caller;
  internal?: boolean;
}

const numberOrNull = (value: unknown): number | null =>
  value === null || value === undefined ? null : Number(value);

const namedRef = (ref: { id: string; name: string; slug: string } | null) =>
  ref ? { id: ref.id, name: ref.name, slug: ref.slug } : null;

export class ProductsService {
  async getProductById(id: string, viewer: Viewer = {}): Promise<ProductResponse> {
    return this.present(await productRepository.findById(id), viewer);
  }

  async getProductBySlug(slug: string, viewer: Viewer = {}): Promise<ProductResponse> {
    return this.present(await productRepository.findBySlug(slug), viewer);
  }

  async getProducts(query: ProductQueryInput, viewer: Viewer = {}): Promise<ProductPage> {
    const { page, limit, sort, ...filters } = query;
    return this.listPage({ ...filters, isActive: this.activeFilter(query, viewer) }, page, limit, sort, viewer);
  }

  async getSellerProducts(caller: Caller, page: number, limit: number): Promise<ProductPage> {
    return this.listPage({ sellerId: caller.userId }, page, limit, 'newest', { caller });
  }

  async getFeaturedProducts(limit: number): Promise<ProductResponse[]> {
    const { products } = await productRepository.findAll({ isFeatured: true, isActive: true }, 1, limit);
    return products.map((product) => this.format(product));
  }

  async createProduct(input: CreateProductInput, caller: Caller): Promise<ProductResponse> {
    if (await productRepository.findBySku(input.sku)) {
      throw new ConflictError('Product with this SKU already exists');
    }
    const { stock, isFeatured, ...fields } = input;
    const product = await productRepository.create(
      {
        ...fields,
        slug: await this.chooseSlug(input),
        // Products created by an admin belong to the store.
        sellerId: isAdmin(caller) ? null : caller.userId,
        // Featuring is a storefront decision, so sellers cannot set it.
        isFeatured: isAdmin(caller) ? isFeatured : undefined,
      },
      stock
    );

    logger.info('Product created', { productId: product.id });
    publishProduct('created', product);
    return this.format(product, caller);
  }

  async updateProduct(id: string, input: UpdateProductInput, caller: Caller): Promise<ProductResponse> {
    const existing = await this.requireManaged(id, caller);

    if (input.sku && input.sku !== existing.sku && (await productRepository.findBySku(input.sku))) {
      throw new ConflictError('Product with this SKU already exists');
    }

    const { stock, isFeatured, ...fields } = input;
    const product = await productRepository.update(
      id,
      { ...fields, isFeatured: isAdmin(caller) ? isFeatured : undefined },
      stock
    );

    logger.info('Product updated', { productId: id });
    publishProduct('updated', product);
    if (stock !== undefined) publishProduct('inventory_changed', product);
    return this.format(product, caller);
  }

  async deleteProduct(id: string, caller: Caller): Promise<void> {
    await this.requireManaged(id, caller);
    await productRepository.delete(id);
    logger.info('Product deleted', { productId: id });
    publishProductDeleted(id);
  }

  async deductStock({ orderId, items }: DeductStockInput): Promise<{ applied: boolean }> {
    const { applied, productIds } = await stockRepository.deduct(orderId, items);
    if (applied) await this.announceStock(productIds);
    return { applied };
  }

  async restoreStock(orderId: string): Promise<{ applied: boolean }> {
    const { applied, productIds } = await stockRepository.restore(orderId);
    if (applied) await this.announceStock(productIds);
    return { applied };
  }

  async updateRating(id: string, averageRating: number, reviewCount: number): Promise<void> {
    if (!(await productRepository.updateRating(id, averageRating, reviewCount))) {
      throw new NotFoundError('Product');
    }
  }

  /** Loads a product the caller may change; anything else looks like it does not exist. */
  async requireManaged(id: string, caller: Caller): Promise<ProductRecord> {
    const product = await productRepository.findById(id);
    if (!product || !canManage(product, caller)) throw new NotFoundError('Product');
    return product;
  }

  /** The stock change is already committed, so a failure here must not fail the call. */
  async announceStock(productIds: string[]): Promise<void> {
    if (!productIds.length) return;
    try {
      for (const product of await productRepository.findManyByIds(productIds)) {
        publishProduct('inventory_changed', product);
      }
    } catch (error) {
      logger.error('Could not publish inventory change', { productIds, error: error instanceof Error ? error.message : String(error) });
    }
  }

  private async chooseSlug({ slug, name }: CreateProductInput): Promise<string> {
    if (slug) {
      if (await productRepository.slugExists(slug)) {
        throw new ConflictError('Product with this slug already exists');
      }
      return slug;
    }
    const generated = slugify(name);
    return (await productRepository.slugExists(generated)) ? withSuffix(generated) : generated;
  }

  /**
   * Shoppers only ever see active products. The storefront is the default view
   * for admins too; they ask for more with isActive, and the admin service
   * gets everything unless it filters.
   */
  private activeFilter({ isActive }: ProductQueryInput, { caller, internal }: Viewer): boolean | undefined {
    if (!isAdmin(caller)) return true;
    if (isActive === 'all') return undefined;
    return isActive ?? (internal ? undefined : true);
  }

  private async listPage(
    filters: ProductFilters,
    page: number,
    limit: number,
    sort: ProductSort,
    viewer: Viewer
  ): Promise<ProductPage> {
    const { products, total } = await productRepository.findAll(filters, page, limit, sort);
    return {
      products: products.map((product) => this.format(product, viewer.caller)),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  private present(product: ProductRecord | null, { caller, internal }: Viewer): ProductResponse {
    if (!product || !(product.isActive || internal || canManage(product, caller))) {
      throw new NotFoundError('Product');
    }
    return this.format(product, caller);
  }

  private format(product: ProductRecord, caller?: Caller): ProductResponse {
    const manages = canManage(product, caller);
    const { inventories } = product;
    return {
      id: product.id,
      sku: product.sku,
      name: product.name,
      slug: product.slug,
      description: product.description,
      categoryId: product.categoryId,
      brandId: product.brandId,
      sellerId: product.sellerId,
      basePrice: Number(product.basePrice),
      compareAtPrice: numberOrNull(product.compareAtPrice),
      weight: numberOrNull(product.weight),
      requiresShipping: product.requiresShipping,
      isTaxable: product.isTaxable,
      taxRate: numberOrNull(product.taxRate),
      tags: Array.isArray(product.tags) ? product.tags : [],
      images: imageUrls(product.images),
      videoUrl: product.videoUrl,
      metaTitle: product.metaTitle,
      metaDescription: product.metaDescription,
      totalSold: product.totalSold,
      averageRating: Number(product.averageRating),
      reviewCount: product.reviewCount,
      isActive: product.isActive,
      isFeatured: product.isFeatured,
      stock: inventories.length
        ? Math.max(0, inventories.reduce((sum, row) => sum + row.quantity - row.reservedQuantity, 0))
        : null,
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
      category: namedRef(product.category),
      brand: namedRef(product.brand),
      variants: product.variants
        .filter((variant) => variant.isActive || manages)
        .map((variant) => ({
          id: variant.id,
          sku: variant.sku,
          name: variant.name,
          price: Number(variant.price),
          options: variant.options,
          isActive: variant.isActive,
        })),
      ...(manages
        ? {
            costPerItem: numberOrNull(product.costPerItem),
            totalRevenue: Number(product.totalRevenue),
          }
        : {}),
    };
  }
}

export const productsService = new ProductsService();
