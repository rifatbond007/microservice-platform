import { Prisma } from '@prisma/product';
import prisma from './prisma.client';
import { stockRepository } from './stock.repository';

const include = {
  product: { select: { id: true, sellerId: true, isActive: true } },
  inventories: { select: { quantity: true, reservedQuantity: true } },
} satisfies Prisma.ProductVariantInclude;

export type VariantRecord = Prisma.ProductVariantGetPayload<{ include: typeof include }>;

export class ProductVariantRepository {
  async findById(id: string): Promise<VariantRecord | null> {
    return prisma.productVariant.findUnique({ where: { id }, include });
  }

  async findBySku(sku: string) {
    return prisma.productVariant.findUnique({ where: { sku }, select: { id: true } });
  }

  async findByProductId(productId: string, activeOnly: boolean): Promise<VariantRecord[]> {
    return prisma.productVariant.findMany({
      where: { productId, ...(activeOnly ? { isActive: true } : {}) },
      include,
      orderBy: { createdAt: 'asc' },
    });
  }

  /** `stock` is kept in the default warehouse, where orders deduct from. */
  async create(data: Prisma.ProductVariantUncheckedCreateInput, stock?: number): Promise<VariantRecord> {
    const inventories =
      stock === undefined
        ? undefined
        : {
            create: [
              {
                productId: data.productId,
                warehouseId: await stockRepository.defaultWarehouseId(),
                quantity: stock,
              },
            ],
          };
    return prisma.productVariant.create({
      data: { ...data, inventoryQuantity: stock, inventories },
      include,
    });
  }

  async update(
    id: string,
    productId: string,
    data: Prisma.ProductVariantUncheckedUpdateInput,
    stock?: number
  ): Promise<VariantRecord> {
    if (stock === undefined) {
      return prisma.productVariant.update({ where: { id }, data, include });
    }
    const warehouseId = await stockRepository.defaultWarehouseId();
    return prisma.$transaction(async (tx) => {
      await stockRepository.setStock(tx, { productId, variantId: id, warehouseId, stock });
      return tx.productVariant.update({
        where: { id },
        data: { ...data, inventoryQuantity: stock },
        include,
      });
    });
  }

  async delete(id: string) {
    return prisma.productVariant.delete({ where: { id } });
  }
}

export const productVariantRepository = new ProductVariantRepository();
