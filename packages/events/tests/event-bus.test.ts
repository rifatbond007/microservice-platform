import { createEventBus } from '../src';

const channel = {
  on: jest.fn(), assertExchange: jest.fn(), assertQueue: jest.fn(), bindQueue: jest.fn(),
  prefetch: jest.fn(), consume: jest.fn(), publish: jest.fn(), ack: jest.fn(), nack: jest.fn(),
};
const connection = { on: jest.fn(), createChannel: jest.fn(async () => channel), close: jest.fn(async () => undefined) };
const connect = jest.fn();
jest.mock('amqplib', () => ({ __esModule: true, default: { connect: (...a: unknown[]) => connect(...a) } }));

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
const bus = () => createEventBus({ url: 'amqp://x', exchange: 'e', logger, reconnectMs: 5 });
const message = (body: string) => ({ fields: { routingKey: 'a.b' }, content: Buffer.from(body) });

describe('EventBus', () => {
  beforeEach(() => { jest.clearAllMocks(); connect.mockResolvedValue(connection); });

  it('wraps payloads in { data, timestamp }', async () => {
    const b = bus();
    await b.connect();
    expect(b.publish('order.created', { id: 1 })).toBe(true);
    const sent = JSON.parse(channel.publish.mock.calls[0][2].toString());
    expect(sent.data).toEqual({ id: 1 });
    expect(typeof sent.timestamp).toBe('string');
    await b.close();
  });

  it('drops events while disconnected instead of throwing', () => {
    expect(bus().publish('x', {})).toBe(false);
  });

  it('acks handled messages and rejects failed ones without requeueing', async () => {
    const b = bus();
    const handler = jest.fn(async (_k: string, d: unknown) => { if (d === 'bad') throw new Error('no'); });
    await b.subscribe('q', ['a.*'], handler);
    await b.connect();
    const deliver = channel.consume.mock.calls[0][1];
    await deliver(message('{"data":"ok"}'));
    expect(channel.ack).toHaveBeenCalledTimes(1);
    await deliver(message('{"data":"bad"}'));
    await deliver(message('not json'));
    expect(channel.nack).toHaveBeenCalledTimes(2);
    expect(channel.nack.mock.calls[0].slice(1)).toEqual([false, false]);
    await b.close();
  });

  it('retries after a failed connect and then subscribes', async () => {
    connect.mockRejectedValueOnce(new Error('down'));
    const b = bus();
    await b.subscribe('q', ['a.*'], async () => undefined);
    await b.connect();
    expect(b.isConnected()).toBe(false);
    await new Promise((r) => setTimeout(r, 40));
    expect(b.isConnected()).toBe(true);
    expect(channel.consume).toHaveBeenCalledTimes(1);
    await b.close();
  });
});
