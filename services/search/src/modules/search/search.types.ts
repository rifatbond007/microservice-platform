/** Named like the product API, so the storefront can render both the same way. */
export interface SearchResult {
  /** Product id, not the id of the index row. */
  id: string;
  name: string;
  slug: string | null;
  description: string | null;
  categoryName: string | null;
  brandName: string | null;
  sku: string | null;
  basePrice: number;
  currency: string;
  images: string[];
  tags: string[];
  isActive: boolean;
}

export interface SearchPage {
  products: SearchResult[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  categories: string[];
  /** Pass back to POST /search/click; null when the search was anonymous or not logged. */
  logId: string | null;
}

/** The payload of product.created, product.updated and product.inventory_changed. */
export interface IndexedProduct {
  id: string;
  name: string;
  slug?: string | null;
  description?: string | null;
  categoryName?: string | null;
  brandName?: string | null;
  sku?: string | null;
  price: number;
  imageUrl?: string | null;
  tags?: string[];
  isActive?: boolean;
}
