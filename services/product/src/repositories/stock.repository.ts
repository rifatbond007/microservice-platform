import { Prisma } from '@prisma/product';
import { AppError, ConflictError, NotFoundError } from '@ecommerce/common';
import prisma from './prisma.client';

const DEFAULT_WAREHOUSE_CODE = 'DEFAULT';

export interface StockItem {
  productId: string;
  variantId?: string | null;
  quantity: number;
}

interface StockRow {
  id: string;
  variantId: string | null;
  warehouseId: string;
  quantity: number;
  reservedQuantity: number;
}

/** What a deduct took, stored on the movement so a restore can reverse it. */
interface MovementItem {
  productId: string;
  quantity: number;
  allocations: { inventoryId: string; quantity: number }[];
}

export interface StockChange {
  /** False when this order and direction had already been processed. */
  applied: boolean;
  productIds: string[];
}

export const insufficientStock = (productId?: string, available?: number) =>
  new AppError(
    409,
    'INSUFFICIENT_STOCK',
    'Not enough stock available',
    true,
    productId === undefined ? undefined : { productId, available }
  );

const free = (row: StockRow) => row.quantity - row.reservedQuantity;
const sumFree = (rows: StockRow[]) => rows.reduce((sum, row) => sum + free(row), 0);

/** One line per product and variant, in a fixed order so concurrent orders cannot deadlock. */
const mergeItems = (items: StockItem[]): StockItem[] => {
  const merged = new Map<string, StockItem>();
  for (const item of items) {
    const key = `${item.productId}:${item.variantId ?? ''}`;
    const line = merged.get(key);
    if (line) line.quantity += item.quantity;
    else merged.set(key, { ...item });
  }
  return [...merged.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, item]) => item);
};

/**
 * Inventory rows a line may draw from. Prefer the exact variant, then stock
 * kept on the product itself. A line without a variant may use any row, which
 * matches the total shown as `stock`. An empty result means "untracked".
 */
const rowsForLine = (rows: StockRow[], variantId?: string | null): StockRow[] => {
  const exact = rows.filter((row) => row.variantId === (variantId ?? null));
  if (exact.length) return exact;
  return variantId ? rows.filter((row) => row.variantId === null) : rows;
};

export class StockRepository {
  async defaultWarehouseId(): Promise<string> {
    const find = () =>
      prisma.warehouse.findUnique({ where: { code: DEFAULT_WAREHOUSE_CODE }, select: { id: true } });
    const existing = await find();
    if (existing) return existing.id;
    try {
      const created = await prisma.warehouse.create({
        data: {
          name: 'Default warehouse',
          code: DEFAULT_WAREHOUSE_CODE,
          addressLine1: 'Not set',
          city: 'Not set',
          state: 'Not set',
          postalCode: '00000',
          country: 'US',
        },
      });
      return created.id;
    } catch (error) {
      // Lost a race with another request that created it first.
      const winner = await find();
      if (winner) return winner.id;
      throw error;
    }
  }

  private lockRows(tx: Prisma.TransactionClient, productId: string): Promise<StockRow[]> {
    return tx.$queryRaw<StockRow[]>`
      SELECT id, variant_id AS "variantId", warehouse_id AS "warehouseId",
             quantity, reserved_quantity AS "reservedQuantity"
      FROM inventories
      WHERE product_id = ${productId}::uuid
      ORDER BY id
      FOR UPDATE`;
  }

  private async lockProduct(tx: Prisma.TransactionClient, productId: string): Promise<void> {
    const found = await tx.$queryRaw<unknown[]>`
      SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE`;
    if (!found.length) throw new NotFoundError('Product');
  }

  /**
   * Makes the total available quantity equal `stock` by changing the row in the
   * default warehouse. For a variant only that variant's rows count.
   */
  async setStock(
    tx: Prisma.TransactionClient,
    input: { productId: string; variantId?: string; warehouseId: string; stock: number }
  ): Promise<void> {
    const { productId, warehouseId, stock } = input;
    const variantId = input.variantId ?? null;
    // Serialises writers, because the unique index does not cover a null variant.
    await this.lockProduct(tx, productId);
    const rows = await this.lockRows(tx, productId);
    const scope = variantId ? rows.filter((row) => row.variantId === variantId) : rows;
    const target = scope.find((row) => row.warehouseId === warehouseId && row.variantId === variantId);
    const elsewhere = sumFree(scope.filter((row) => row !== target));
    if (elsewhere > stock) {
      throw new ConflictError(
        `${elsewhere} units are held in other warehouses or variants; adjust that inventory instead`
      );
    }
    const quantity = stock - elsewhere + (target?.reservedQuantity ?? 0);
    if (target) {
      await tx.inventory.update({
        where: { id: target.id },
        data: { quantity, ...(quantity > target.quantity ? { lastRestockedAt: new Date() } : {}) },
      });
    } else {
      await tx.inventory.create({ data: { productId, variantId, warehouseId, quantity } });
    }
  }

  /** All lines or none. Repeating the call for the same order changes nothing. */
  async deduct(orderId: string, items: StockItem[]): Promise<StockChange> {
    const lines = mergeItems(items);
    const productIds = [...new Set(lines.map((line) => line.productId))];

    return prisma.$transaction(async (tx) => {
      const done = await this.beginMovement(tx, orderId);
      if (done.some((movement) => movement.direction === 'restore')) {
        // A restore overtook a slow deduct: the order is already abandoned.
        throw new AppError(409, 'ORDER_STOCK_RELEASED', 'Stock for this order was already released');
      }
      if (done.length) return { applied: false, productIds };

      const known = await tx.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, variants: { select: { id: true, inventoryPolicy: true } } },
      });
      const products = new Map(known.map((product) => [product.id, product]));

      const movement: MovementItem[] = [];
      for (const line of lines) {
        const product = products.get(line.productId);
        if (!product) throw new NotFoundError('Product');
        const variant = product.variants.find(({ id }) => id === line.variantId);
        if (line.variantId && !variant) throw new NotFoundError('Product variant');

        // Product row first, then inventory: the same lock order as setStock and restore.
        await tx.product.update({
          where: { id: line.productId },
          data: { totalSold: { increment: line.quantity } },
        });
        const rows = rowsForLine(await this.lockRows(tx, line.productId), line.variantId);
        const allocations: MovementItem['allocations'] = [];
        let needed = line.quantity;
        for (const row of rows) {
          const take = Math.min(needed, Math.max(free(row), 0));
          if (take === 0) continue;
          const updated = await tx.$executeRaw`
            UPDATE inventories
            SET quantity = quantity - ${take}, updated_at = now()
            WHERE id = ${row.id}::uuid AND quantity - reserved_quantity >= ${take}`;
          if (updated !== 1) throw insufficientStock(line.productId);
          allocations.push({ inventoryId: row.id, quantity: take });
          needed -= take;
        }
        const mayOversell = variant?.inventoryPolicy === 'continue';
        if (needed > 0 && rows.length > 0 && !mayOversell) {
          throw insufficientStock(line.productId, line.quantity - needed);
        }

        movement.push({ productId: line.productId, quantity: line.quantity, allocations });
      }

      await tx.stockMovement.create({
        data: { orderId, direction: 'deduct', items: movement as unknown as Prisma.InputJsonValue },
      });
      return { applied: true, productIds };
    });
  }

  /**
   * Reverses exactly what `deduct` took for this order. With no earlier deduct
   * there is nothing to give back, but the restore is still recorded so that a
   * late deduct for the same order is refused.
   */
  async restore(orderId: string): Promise<StockChange> {
    return prisma.$transaction(async (tx) => {
      const done = await this.beginMovement(tx, orderId);
      const deducted = done.find((movement) => movement.direction === 'deduct');
      const items = (deducted?.items ?? []) as unknown as MovementItem[];
      const productIds = [...new Set(items.map((item) => item.productId))];
      if (done.some((movement) => movement.direction === 'restore')) {
        return { applied: false, productIds };
      }

      for (const item of items) {
        await tx.$executeRaw`
          UPDATE products
          SET total_sold = GREATEST(total_sold - ${item.quantity}, 0), updated_at = now()
          WHERE id = ${item.productId}::uuid`;
        for (const { inventoryId, quantity } of item.allocations) {
          await tx.inventory.updateMany({
            where: { id: inventoryId },
            data: { quantity: { increment: quantity } },
          });
        }
      }
      await tx.stockMovement.create({ data: { orderId, direction: 'restore' } });
      return { applied: true, productIds };
    });
  }

  /** Serialises all stock calls for one order, then reports what already happened. */
  private async beginMovement(tx: Prisma.TransactionClient, orderId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${orderId}))`;
    return tx.stockMovement.findMany({ where: { orderId } });
  }
}

export const stockRepository = new StockRepository();
