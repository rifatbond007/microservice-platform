import { productVariantRepository, productRepository } from '../../repositories';
import type { VariantRecord } from '../../repositories/product-variant.repository';
import { NotFoundError, ConflictError } from '@ecommerce/common';
import { logger } from '../../lib/logger';
import { canManage, type Caller } from '../../utils/access';
import { productsService } from '../products/products.service';
import type { CreateProductVariantInput, UpdateProductVariantInput } from './variants.validator';
import type { ProductVariantResponse } from './variants.types';

const numberOrNull = (value: unknown): number | null =>
  value === null || value === undefined ? null : Number(value);

export class VariantsService {
  async getVariantById(id: string, caller?: Caller): Promise<ProductVariantResponse> {
    const variant = await productVariantRepository.findById(id);
    const visible = variant && variant.isActive && variant.product.isActive;
    if (!variant || !(visible || canManage(variant.product, caller))) {
      throw new NotFoundError('Product variant');
    }
    return this.format(variant, caller);
  }

  async getVariantsByProductId(productId: string, caller?: Caller): Promise<ProductVariantResponse[]> {
    const product = await productRepository.findById(productId);
    if (!product) throw new NotFoundError('Product');
    const manages = canManage(product, caller);
    if (!product.isActive && !manages) throw new NotFoundError('Product');

    const variants = await productVariantRepository.findByProductId(productId, !manages);
    return variants.map((variant) => this.format(variant, caller));
  }

  async createVariant(input: CreateProductVariantInput, caller: Caller): Promise<ProductVariantResponse> {
    await productsService.requireManaged(input.productId, caller);
    if (await productVariantRepository.findBySku(input.sku)) {
      throw new ConflictError('Variant with this SKU already exists');
    }

    const { inventoryQuantity, ...fields } = input;
    const variant = await productVariantRepository.create(fields, inventoryQuantity);
    logger.info('Product variant created', { variantId: variant.id });
    if (inventoryQuantity !== undefined) await productsService.announceStock([variant.productId]);
    return this.format(variant, caller);
  }

  async updateVariant(
    id: string,
    input: UpdateProductVariantInput,
    caller: Caller
  ): Promise<ProductVariantResponse> {
    const variant = await this.requireManaged(id, caller);
    if (input.sku && input.sku !== variant.sku && (await productVariantRepository.findBySku(input.sku))) {
      throw new ConflictError('Variant with this SKU already exists');
    }

    const { inventoryQuantity, ...fields } = input;
    const updated = await productVariantRepository.update(id, variant.productId, fields, inventoryQuantity);
    logger.info('Product variant updated', { variantId: id });
    if (inventoryQuantity !== undefined) await productsService.announceStock([variant.productId]);
    return this.format(updated, caller);
  }

  async deleteVariant(id: string, caller: Caller): Promise<void> {
    await this.requireManaged(id, caller);
    await productVariantRepository.delete(id);
    logger.info('Product variant deleted', { variantId: id });
  }

  private async requireManaged(id: string, caller: Caller): Promise<VariantRecord> {
    const variant = await productVariantRepository.findById(id);
    if (!variant || !canManage(variant.product, caller)) throw new NotFoundError('Product variant');
    return variant;
  }

  private format(variant: VariantRecord, caller?: Caller): ProductVariantResponse {
    const { inventories } = variant;
    return {
      id: variant.id,
      productId: variant.productId,
      sku: variant.sku,
      name: variant.name,
      price: Number(variant.price),
      compareAtPrice: numberOrNull(variant.compareAtPrice),
      // Inventory rows are what orders deduct from; the column only covers older variants.
      inventoryQuantity: inventories.length
        ? inventories.reduce((sum, row) => sum + row.quantity - row.reservedQuantity, 0)
        : variant.inventoryQuantity,
      inventoryPolicy: variant.inventoryPolicy,
      weight: numberOrNull(variant.weight),
      barcode: variant.barcode,
      options: variant.options as Record<string, unknown>,
      isActive: variant.isActive,
      createdAt: variant.createdAt,
      updatedAt: variant.updatedAt,
      ...(canManage(variant.product, caller) ? { costPerItem: numberOrNull(variant.costPerItem) } : {}),
    };
  }
}

export const variantsService = new VariantsService();
