import { inventoryRepository, warehouseRepository } from '../../repositories';
import type { InventoryRecord } from '../../repositories/inventory.repository';
import { insufficientStock } from '../../repositories/stock.repository';
import { ConflictError, NotFoundError } from '@ecommerce/common';
import { logger } from '../../lib/logger';
import { canManage, isAdmin, type Caller } from '../../utils/access';
import { productsService } from '../products/products.service';
import type { CreateInventoryInput, InventoryQueryInput, CreateWarehouseInput, UpdateWarehouseInput } from './inventory.validator';
import type { InventoryPage, InventoryResponse, WarehouseResponse } from './inventory.types';

/** Sellers see and change only the inventory of their own products; admins see all. */
export class InventoryService {
  async getInventoryById(id: string, caller: Caller): Promise<InventoryResponse> {
    return this.format(await this.requireManaged(id, caller));
  }

  async getInventoryByProductId(productId: string, caller: Caller): Promise<InventoryResponse[]> {
    await productsService.requireManaged(productId, caller);
    const inventories = await inventoryRepository.findByProductId(productId);
    return inventories.map((inventory) => this.format(inventory));
  }

  async getInventoryByVariantId(variantId: string, caller: Caller): Promise<InventoryResponse | null> {
    const inventory = await inventoryRepository.findByVariantId(variantId);
    return inventory && canManage(inventory.product, caller) ? this.format(inventory) : null;
  }

  async getInventories(query: InventoryQueryInput, caller: Caller): Promise<InventoryPage> {
    const { page, limit, lowStock, outOfStock } = query;
    const sellerId = isAdmin(caller) ? undefined : caller.userId;
    const { inventories, total } = await inventoryRepository.findAll(
      { sellerId, lowStock, outOfStock },
      page,
      limit
    );
    return {
      inventories: inventories.map((inventory) => this.format(inventory)),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async createInventory(input: CreateInventoryInput, caller: Caller): Promise<InventoryResponse> {
    const product = await productsService.requireManaged(input.productId, caller);
    if (input.variantId && !product.variants.some(({ id }) => id === input.variantId)) {
      throw new NotFoundError('Product variant');
    }
    if (!(await warehouseRepository.findById(input.warehouseId))) {
      throw new NotFoundError('Warehouse');
    }

    const inventory = await inventoryRepository.create(input);
    logger.info('Inventory created', { inventoryId: inventory.id, productId: input.productId });
    await productsService.announceStock([input.productId]);
    return this.format(inventory);
  }

  async adjustQuantity(id: string, adjustment: number, caller: Caller): Promise<InventoryResponse> {
    return this.change(id, caller, () => inventoryRepository.adjustQuantity(id, adjustment));
  }

  async reserveQuantity(id: string, quantity: number, caller: Caller): Promise<InventoryResponse> {
    return this.change(id, caller, () => inventoryRepository.reserveQuantity(id, quantity));
  }

  async releaseReservation(id: string, quantity: number, caller: Caller): Promise<InventoryResponse> {
    return this.change(id, caller, () => inventoryRepository.releaseReservation(id, quantity));
  }

  async deleteInventory(id: string, caller: Caller): Promise<void> {
    const inventory = await this.requireManaged(id, caller);
    await inventoryRepository.delete(id);
    logger.info('Inventory deleted', { inventoryId: id });
    await productsService.announceStock([inventory.productId]);
  }

  private async change(
    id: string,
    caller: Caller,
    apply: () => Promise<boolean>
  ): Promise<InventoryResponse> {
    const before = await this.requireManaged(id, caller);
    if (!(await apply())) {
      throw insufficientStock(before.productId, before.quantity - before.reservedQuantity);
    }
    const after = await this.requireManaged(id, caller);
    logger.info('Inventory changed', {
      inventoryId: id,
      quantity: after.quantity,
      reservedQuantity: after.reservedQuantity,
    });
    await productsService.announceStock([after.productId]);
    return this.format(after);
  }

  private async requireManaged(id: string, caller: Caller): Promise<InventoryRecord> {
    const inventory = await inventoryRepository.findById(id);
    if (!inventory || !canManage(inventory.product, caller)) throw new NotFoundError('Inventory');
    return inventory;
  }

  private format(inventory: InventoryRecord): InventoryResponse {
    const { product, variant, warehouse } = inventory;
    return {
      id: inventory.id,
      productId: inventory.productId,
      variantId: inventory.variantId,
      warehouseId: inventory.warehouseId,
      quantity: inventory.quantity,
      reservedQuantity: inventory.reservedQuantity,
      reorderPoint: inventory.reorderPoint,
      reorderQuantity: inventory.reorderQuantity,
      lastRestockedAt: inventory.lastRestockedAt,
      createdAt: inventory.createdAt,
      updatedAt: inventory.updatedAt,
      product: { id: product.id, name: product.name, sku: product.sku },
      variant,
      warehouse,
    };
  }
}

export class WarehouseService {
  async getWarehouseById(id: string): Promise<WarehouseResponse> {
    const warehouse = await warehouseRepository.findById(id);

    if (!warehouse) {
      throw new NotFoundError('Warehouse');
    }

    return this.formatWarehouseResponse(warehouse);
  }

  async getAllWarehouses(includeInactive: boolean = false): Promise<WarehouseResponse[]> {
    const warehouses = await warehouseRepository.findAll(includeInactive);
    return warehouses.map((warehouse) => this.formatWarehouseResponse(warehouse));
  }

  async createWarehouse(input: CreateWarehouseInput): Promise<WarehouseResponse> {
    const existing = await warehouseRepository.findByCode(input.code);
    if (existing) {
      throw new ConflictError('Warehouse with this code already exists');
    }

    const warehouse = await warehouseRepository.create({
      name: input.name,
      code: input.code,
      addressLine1: input.addressLine1,
      addressLine2: input.addressLine2,
      city: input.city,
      state: input.state,
      postalCode: input.postalCode,
      country: input.country,
      isActive: input.isActive,
    });

    logger.info('Warehouse created', { warehouseId: warehouse.id, name: warehouse.name });

    return this.formatWarehouseResponse(warehouse);
  }

  async updateWarehouse(id: string, input: UpdateWarehouseInput): Promise<WarehouseResponse> {
    const existing = await warehouseRepository.findById(id);

    if (!existing) {
      throw new NotFoundError('Warehouse');
    }

    const warehouse = await warehouseRepository.update(id, {
      name: input.name,
      code: input.code,
      addressLine1: input.addressLine1,
      addressLine2: input.addressLine2,
      city: input.city,
      state: input.state,
      postalCode: input.postalCode,
      country: input.country,
      isActive: input.isActive,
    });

    logger.info('Warehouse updated', { warehouseId: warehouse.id, name: warehouse.name });

    return this.formatWarehouseResponse(warehouse);
  }

  async deleteWarehouse(id: string): Promise<void> {
    const existing = await warehouseRepository.findById(id);

    if (!existing) {
      throw new NotFoundError('Warehouse');
    }

    if (await warehouseRepository.hasInventory(id)) {
      throw new ConflictError('Cannot delete a warehouse that holds inventory');
    }

    await warehouseRepository.delete(id);

    logger.info('Warehouse deleted', { warehouseId: id });
  }

  private formatWarehouseResponse(warehouse: any): WarehouseResponse {
    return {
      id: warehouse.id,
      name: warehouse.name,
      code: warehouse.code,
      addressLine1: warehouse.addressLine1,
      addressLine2: warehouse.addressLine2,
      city: warehouse.city,
      state: warehouse.state,
      postalCode: warehouse.postalCode,
      country: warehouse.country,
      isActive: warehouse.isActive,
      createdAt: warehouse.createdAt,
      updatedAt: warehouse.updatedAt,
    };
  }
}

export const inventoryService = new InventoryService();
export const warehouseService = new WarehouseService();
