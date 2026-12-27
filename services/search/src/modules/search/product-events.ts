import { config } from '../../config';
import { eventBus } from '../../lib/events';
import { deletedProductSchema, indexedProductSchema } from './search.validator';
import { searchService } from './search.service';

/** Throws on a bad payload or a failed write, so the bus logs it and drops the message. */
export const handleProductEvent = async (routingKey: string, data: unknown): Promise<void> => {
  if (routingKey === 'product.deleted') {
    await searchService.removeProduct(deletedProductSchema.parse(data).id);
    return;
  }
  await searchService.indexProduct(indexedProductSchema.parse(data));
};

export const subscribeToProductEvents = (): Promise<void> =>
  eventBus.subscribe(config.rabbitmq.queue, [config.rabbitmq.routingKey], handleProductEvent);
