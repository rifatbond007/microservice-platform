import axios from 'axios';
import { AppError, NotFoundError } from '@ecommerce/common';
import { config } from '../config';
import { buildServiceRequest } from './inter-service';
import { logger } from './logger';

export interface ProductSummary {
  name: string;
  image: string | null;
  /** null = stock is not tracked for this product. */
  stock: number | null;
}

async function fetchProduct(productId: string) {
  try {
    const response = await axios.request({
      baseURL: config.productService.url,
      timeout: 5000,
      ...buildServiceRequest({ method: 'GET', path: `/api/v1/products/${productId}` }),
    });
    return response.data.data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) throw new NotFoundError('Product');
    logger.error('Product lookup failed', { productId, error: error instanceof Error ? error.message : String(error) });
    throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Product service is unavailable');
  }
}

/** Current price from the product service. Prices never come from the client. */
export async function getUnitPrice(productId: string, variantId?: string): Promise<number> {
  const product = await fetchProduct(productId);
  if (!product?.isActive) throw new NotFoundError('Product');
  if (!variantId) return Number(product.basePrice);

  const variant = product.variants?.find((v: { id: string }) => v.id === variantId);
  if (!variant || variant.isActive === false) throw new NotFoundError('Product variant');
  return Number(variant.price);
}

/** Display data for cart lines. Best effort: a failed lookup leaves that product out. */
export async function getProductSummaries(productIds: string[]): Promise<Map<string, ProductSummary>> {
  const summaries = new Map<string, ProductSummary>();
  await Promise.all(
    [...new Set(productIds)].map(async (id) => {
      try {
        const product = await fetchProduct(id);
        summaries.set(id, {
          name: product.name,
          image: product.images?.[0] ?? null,
          stock: product.stock ?? null,
        });
      } catch {
        // Already logged; the cart stays usable without names and images.
      }
    })
  );
  return summaries;
}
