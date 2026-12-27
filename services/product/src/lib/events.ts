import { createEventBus } from '@ecommerce/events';
import { config } from '../config';
import { logger } from './logger';

export const eventBus = createEventBus({
  url: config.rabbitmq.url,
  exchange: config.rabbitmq.exchange,
  logger,
});

export type ProductChange = 'created' | 'updated' | 'inventory_changed';

export const imageUrls = (images: unknown): string[] =>
  Array.isArray(images)
    ? images
        .map((image) => (typeof image === 'string' ? image : (image as { url?: unknown } | null)?.url))
        .filter((url): url is string => typeof url === 'string')
    : [];

interface PublishableProduct {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sku: string;
  basePrice: unknown;
  images: unknown;
  tags: unknown;
  isActive: boolean;
  category?: { name: string } | null;
  brand?: { name: string } | null;
}

/** Everything the search index stores, so consumers never have to call back. */
export const toProductEvent = (product: PublishableProduct) => ({
  id: product.id,
  name: product.name,
  slug: product.slug,
  description: product.description,
  categoryName: product.category?.name ?? null,
  brandName: product.brand?.name ?? null,
  sku: product.sku,
  price: Number(product.basePrice),
  imageUrl: imageUrls(product.images)[0] ?? null,
  tags: Array.isArray(product.tags) ? product.tags : [],
  isActive: product.isActive,
});

/** Call only after the change is committed. Never throws. */
export const publishProduct = (change: ProductChange, product: PublishableProduct): void => {
  eventBus.publish(`product.${change}`, toProductEvent(product));
};

export const publishProductDeleted = (id: string): void => {
  eventBus.publish('product.deleted', { id });
};
