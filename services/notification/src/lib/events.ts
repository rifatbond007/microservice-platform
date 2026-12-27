import { createEventBus } from '@ecommerce/events';
import { config } from '../config';
import { logger } from './logger';

export const eventBus = createEventBus({
  url: config.rabbitmq.url,
  exchange: config.rabbitmq.exchange,
  logger,
});
