interface NamedRef {
  id: string;
  name: string;
  slug: string;
}

export interface ProductVariantSummary {
  id: string;
  sku: string;
  name: string;
  price: number;
  options: unknown;
  isActive: boolean;
}

export interface ProductResponse {
  id: string;
  sku: string;
  name: string;
  slug: string;
  description: string | null;
  categoryId: string;
  brandId: string | null;
  sellerId: string | null;
  basePrice: number;
  compareAtPrice: number | null;
  weight: number | null;
  requiresShipping: boolean;
  isTaxable: boolean;
  taxRate: number | null;
  tags: unknown[];
  images: string[];
  videoUrl: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  totalSold: number;
  averageRating: number;
  reviewCount: number;
  isActive: boolean;
  isFeatured: boolean;
  /** Units available to buy, or null when stock is not tracked. */
  stock: number | null;
  createdAt: Date;
  updatedAt: Date;
  category: NamedRef | null;
  brand: NamedRef | null;
  variants: ProductVariantSummary[];
  /** Only present for the owning seller and admins. */
  costPerItem?: number | null;
  /** Only present for the owning seller and admins. */
  totalRevenue?: number;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ProductPage {
  products: ProductResponse[];
  pagination: Pagination;
}
