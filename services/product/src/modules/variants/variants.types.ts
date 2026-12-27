export interface ProductVariantResponse {
  id: string;
  productId: string;
  sku: string;
  name: string;
  price: number;
  compareAtPrice: number | null;
  /** Only present for the owning seller and admins. */
  costPerItem?: number | null;
  inventoryQuantity: number;
  inventoryPolicy: string;
  weight: number | null;
  barcode: string | null;
  options: Record<string, unknown>;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
