import { createApp } from './app';
import { config } from './config';
import { logger } from './lib/logger';
import { prisma } from './repositories/prisma.client';
import { eventBus } from './lib/events';
import { subscribeToProductEvents } from './modules/search/product-events';
import { startBackfill } from './modules/search/backfill';

const startServer = async () => {
  try {
    await prisma.$connect();

    // Both are best effort and retry in the background. Subscribing first means
    // no change is missed while the backfill copies the catalogue.
    await subscribeToProductEvents();
    void eventBus.connect().then(() => startBackfill());

    const app = createApp();
    const server = app.listen(config.port, () => {
      logger.info(`${config.serviceName} is running on port ${config.port}`);
      logger.info(`Environment: ${config.nodeEnv}`);
    });

    const gracefulShutdown = async (signal: string) => {
      logger.info(`Received ${signal}, shutting down gracefully`);
      server.close(async () => {
        try {
          await eventBus.close();
          await prisma.$disconnect();
        } catch (e) {
          logger.error('Error closing connections', { error: e });
        }
        logger.info('HTTP server closed');
        process.exit(0);
      });
      setTimeout(() => {
        logger.error('Forced shutdown after timeout');
        process.exit(1);
      }, 10000);
    };

    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  } catch (error) {
    logger.error('Failed to start server', { error });
    process.exit(1);
  }
};

startServer();