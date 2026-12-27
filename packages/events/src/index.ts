import amqp, { Channel, ChannelModel } from 'amqplib';

/** Every message on the wire has this shape; consumers receive `data`. */
export interface EventEnvelope<T = unknown> {
  data: T;
  timestamp: string;
}

export interface EventLogger {
  info(message: string, meta?: unknown): unknown;
  warn(message: string, meta?: unknown): unknown;
  error(message: string, meta?: unknown): unknown;
}

export interface EventBusOptions {
  url: string;
  exchange: string;
  logger: EventLogger;
  /** Delay between reconnect attempts. Default 5000 ms. */
  reconnectMs?: number;
}

export type EventHandler = (routingKey: string, data: unknown) => Promise<void>;

interface Subscription {
  queue: string;
  routingKeys: string[];
  handler: EventHandler;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Best-effort topic-exchange client. The broker being down never blocks
 * startup or fails a request: the bus keeps retrying in the background and
 * re-subscribes consumers after each reconnect. Events published while
 * disconnected are logged and dropped, so do not rely on them for anything
 * that cannot be recomputed.
 */
export class EventBus {
  private connection: ChannelModel | null = null;
  private channel: Channel | null = null;
  private timer: NodeJS.Timeout | null = null;
  private closed = false;
  private readonly subscriptions: Subscription[] = [];

  constructor(private readonly options: EventBusOptions) {}

  isConnected(): boolean {
    return this.channel !== null;
  }

  async connect(): Promise<void> {
    const { url, exchange, logger } = this.options;
    if (this.closed || this.channel) return;
    try {
      const connection = await amqp.connect(url);
      this.connection = connection;
      connection.on('error', (error) => logger.warn('RabbitMQ connection error', { error: errorMessage(error) }));
      connection.on('close', () => {
        this.connection = null;
        this.channel = null;
        this.scheduleReconnect();
      });
      const channel = await connection.createChannel();
      channel.on('error', (error) => logger.warn('RabbitMQ channel error', { error: errorMessage(error) }));
      await channel.assertExchange(exchange, 'topic', { durable: true });
      this.channel = channel;
      for (const subscription of this.subscriptions) await this.bind(subscription);
      logger.info(`RabbitMQ connected (exchange ${exchange})`);
    } catch (error) {
      logger.warn('RabbitMQ unavailable, retrying in background', { error: errorMessage(error) });
      this.channel = null;
      const connection = this.connection;
      this.connection = null;
      // Closing fires the 'close' handler, which schedules the retry.
      if (connection) await connection.close().catch(() => undefined);
      this.scheduleReconnect();
    }
  }

  publish(routingKey: string, data: unknown): boolean {
    const { exchange, logger } = this.options;
    if (!this.channel) {
      logger.warn(`RabbitMQ not connected, dropped event ${routingKey}`);
      return false;
    }
    try {
      const envelope: EventEnvelope = { data, timestamp: new Date().toISOString() };
      this.channel.publish(exchange, routingKey, Buffer.from(JSON.stringify(envelope)), {
        persistent: true,
        contentType: 'application/json',
      });
      return true;
    } catch (error) {
      logger.error(`Failed to publish ${routingKey}`, { error: errorMessage(error) });
      return false;
    }
  }

  async subscribe(queue: string, routingKeys: string[], handler: EventHandler): Promise<void> {
    const subscription = { queue, routingKeys, handler };
    this.subscriptions.push(subscription);
    if (this.channel) await this.bind(subscription);
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const connection = this.connection;
    this.connection = null;
    this.channel = null;
    await connection?.close().catch(() => undefined);
  }

  private scheduleReconnect(): void {
    if (this.closed || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.connect();
    }, this.options.reconnectMs ?? 5000);
    this.timer.unref();
  }

  private async bind({ queue, routingKeys, handler }: Subscription): Promise<void> {
    const channel = this.channel;
    if (!channel) return;
    const { exchange, logger } = this.options;
    await channel.assertQueue(queue, { durable: true });
    for (const key of routingKeys) await channel.bindQueue(queue, exchange, key);
    await channel.prefetch(10);
    await channel.consume(queue, async (message) => {
      if (!message) return;
      const routingKey = message.fields.routingKey;
      let ok = true;
      try {
        const envelope = JSON.parse(message.content.toString()) as EventEnvelope;
        await handler(routingKey, envelope.data);
      } catch (error) {
        ok = false;
        logger.error(`Failed to handle ${routingKey}`, { error: errorMessage(error) });
      }
      try {
        if (ok) channel.ack(message);
        else channel.nack(message, false, false);
      } catch {
        // Channel closed mid-handler; the broker redelivers after reconnect.
      }
    });
  }
}

export const createEventBus = (options: EventBusOptions): EventBus => new EventBus(options);
