import { Prisma } from '@prisma/product';
import { ConflictError } from '@ecommerce/common';
import prisma from './prisma.client';

export interface CreateInventoryData {
  productId: string;
  variantId?: string;
  warehouseId: string;
  quantity?: number;
  reorderPoint?: number;
  reorderQuantity?: number;
}

export interface InventoryFilters {
  sellerId?: string;
  lowStock?: boolean;
  outOfStock?: boolean;
}

const include = {
  product: { select: { id: true, name: true, sku: true, sellerId: true } },
  variant: { select: { id: true, name: true, sku: true } },
  warehouse: { select: { id: true, name: true, code: true } },
} satisfies Prisma.InventoryInclude;

export type InventoryRecord = Prisma.InventoryGetPayload<{ include: typeof include }>;

export class InventoryRepository {
  async findById(id: string): Promise<InventoryRecord | null> {
    return prisma.inventory.findUnique({ where: { id }, include });
  }

  async findByProductId(productId: string): Promise<InventoryRecord[]> {
    return prisma.inventory.findMany({ where: { productId }, include, orderBy: { createdAt: 'asc' } });
  }

  async findByVariantId(variantId: string): Promise<InventoryRecord | null> {
    return prisma.inventory.findFirst({ where: { variantId }, include, orderBy: { createdAt: 'asc' } });
  }

  async findAll(filters: InventoryFilters, page: number, limit: number) {
    const and: Prisma.InventoryWhereInput[] = [];
    if (filters.sellerId) and.push({ product: { sellerId: filters.sellerId } });
    if (filters.lowStock) and.push({ quantity: { lte: prisma.inventory.fields.reorderPoint } });
    if (filters.outOfStock) and.push({ quantity: { lte: 0 } });
    const where: Prisma.InventoryWhereInput = { AND: and };

    const [inventories, total] = await Promise.all([
      prisma.inventory.findMany({
        where,
        include,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      }),
      prisma.inventory.count({ where }),
    ]);
    return { inventories, total };
  }

  async create(data: CreateInventoryData): Promise<InventoryRecord> {
    const { productId, variantId = null, warehouseId } = data;
    return prisma.$transaction(async (tx) => {
      // The unique index treats null variants as distinct, so check under a lock.
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE`;
      const duplicate = await tx.inventory.findFirst({ where: { productId, variantId, warehouseId } });
      if (duplicate) throw new ConflictError('Inventory for this product and warehouse already exists');
      return tx.inventory.create({
        data: {
          productId,
          variantId,
          warehouseId,
          quantity: data.quantity ?? 0,
          reorderPoint: data.reorderPoint,
          reorderQuantity: data.reorderQuantity,
        },
        include,
      });
    });
  }

  // The three updates below are single conditional statements, so concurrent
  // callers cannot overwrite each other. False means the condition failed.

  /** Refuses to go below what is already reserved. */
  async adjustQuantity(id: string, adjustment: number): Promise<boolean> {
    const updated = await prisma.$executeRaw`
      UPDATE inventories
      SET quantity = quantity + ${adjustment},
          last_restocked_at = CASE WHEN ${adjustment} > 0 THEN now() ELSE last_restocked_at END,
          updated_at = now()
      WHERE id = ${id}::uuid AND quantity + ${adjustment} >= reserved_quantity`;
    return updated === 1;
  }

  async reserveQuantity(id: string, quantity: number): Promise<boolean> {
    const updated = await prisma.$executeRaw`
      UPDATE inventories
      SET reserved_quantity = reserved_quantity + ${quantity}, updated_at = now()
      WHERE id = ${id}::uuid AND quantity - reserved_quantity >= ${quantity}`;
    return updated === 1;
  }

  async releaseReservation(id: string, quantity: number): Promise<boolean> {
    const updated = await prisma.$executeRaw`
      UPDATE inventories
      SET reserved_quantity = GREATEST(reserved_quantity - ${quantity}, 0), updated_at = now()
      WHERE id = ${id}::uuid`;
    return updated === 1;
  }

  async delete(id: string) {
    return prisma.inventory.delete({ where: { id } });
  }
}

export const inventoryRepository = new InventoryRepository();
