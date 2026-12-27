/**
 * Runs the real repository against a small in-memory stand-in for the
 * transaction client. The stand-in rolls back when the callback throws and
 * runs transactions one at a time, as the per-order lock does in Postgres.
 */
interface Row {
  id: string;
  productId: string;
  variantId: string | null;
  warehouseId: string;
  quantity: number;
  reservedQuantity: number;
}
interface State {
  inventories: Row[];
  sold: Record<string, number>;
  movements: { orderId: string; direction: string; items: unknown }[];
}

let state: State;
const variants: Record<string, { id: string; inventoryPolicy: string }[]> = {};

const tx = {
  $queryRaw: async (sql: TemplateStringsArray, productId: string) =>
    sql.join('?').includes('FROM inventories')
      ? state.inventories.filter((r) => r.productId === productId).map((r) => ({ ...r }))
      : [{ id: productId }],
  $executeRaw: async (sql: TemplateStringsArray, ...values: any[]) => {
    const text = sql.join('?');
    if (text.includes('pg_advisory_xact_lock')) return 1;
    if (text.includes('UPDATE inventories')) {
      const [take, id] = values;
      const row = state.inventories.find((r) => r.id === id)!;
      if (row.quantity - row.reservedQuantity < take) return 0;
      row.quantity -= take;
      return 1;
    }
    const [quantity, productId] = values;
    state.sold[productId] = Math.max(state.sold[productId] - quantity, 0);
    return 1;
  },
  product: {
    findMany: async ({ where }: any) =>
      where.id.in.filter((id: string) => id in state.sold).map((id: string) => ({ id, variants: variants[id] ?? [] })),
    update: async ({ where, data }: any) => {
      state.sold[where.id] += data.totalSold.increment;
    },
  },
  inventory: {
    updateMany: async ({ where, data }: any) => {
      state.inventories.find((r) => r.id === where.id)!.quantity += data.quantity.increment;
    },
    update: async ({ where, data }: any) => {
      state.inventories.find((r) => r.id === where.id)!.quantity = data.quantity;
    },
    create: async ({ data }: any) => {
      state.inventories.push({ id: 'new', reservedQuantity: 0, ...data });
    },
  },
  stockMovement: {
    findMany: async ({ where }: any) => state.movements.filter((m) => m.orderId === where.orderId),
    create: async ({ data }: any) => {
      state.movements.push(data);
    },
  },
};

let queue: Promise<unknown> = Promise.resolve();
const mockTransaction = (run: (client: typeof tx) => Promise<unknown>) => {
  const result = queue.then(async () => {
    const before = structuredClone(state);
    try {
      return await run(tx);
    } catch (error) {
      state = before;
      throw error;
    }
  });
  queue = result.catch(() => undefined);
  return result;
};

jest.mock('../src/repositories/prisma.client', () => ({
  __esModule: true,
  default: { $transaction: (run: any) => mockTransaction(run) },
}));

import { stockRepository } from '../src/repositories/stock.repository';

const row = (id: string, productId: string, quantity: number, extra: Partial<Row> = {}): Row => ({
  id,
  productId,
  variantId: null,
  warehouseId: 'w1',
  quantity,
  reservedQuantity: 0,
  ...extra,
});
const quantities = () => Object.fromEntries(state.inventories.map((r) => [r.id, r.quantity]));

beforeEach(() => {
  variants.b = [{ id: 'b-red', inventoryPolicy: 'deny' }, { id: 'b-any', inventoryPolicy: 'continue' }];
  state = {
    inventories: [
      row('a1', 'a', 5),
      row('a2', 'a', 3, { warehouseId: 'w2' }),
      row('b1', 'b', 2, { variantId: 'b-red' }),
      row('b2', 'b', 1, { variantId: 'b-any' }),
    ],
    sold: { a: 0, b: 0, untracked: 0 },
    movements: [],
  };
});

describe('deduct', () => {
  it('spreads a line over warehouses, counts sales and lets untracked products pass', async () => {
    const result = await stockRepository.deduct('o1', [
      { productId: 'a', quantity: 6 },
      { productId: 'untracked', quantity: 9 },
    ]);
    expect(result).toEqual({ applied: true, productIds: ['a', 'untracked'] });
    expect(quantities()).toMatchObject({ a1: 0, a2: 2 });
    expect(state.sold).toMatchObject({ a: 6, untracked: 9 });
  });

  it('changes nothing when one line is short', async () => {
    await expect(
      stockRepository.deduct('o1', [
        { productId: 'a', quantity: 4 },
        { productId: 'b', variantId: 'b-red', quantity: 3 },
      ])
    ).rejects.toMatchObject({
      statusCode: 409,
      errorCode: 'INSUFFICIENT_STOCK',
      details: { productId: 'b', available: 2 },
    });
    expect(quantities()).toEqual({ a1: 5, a2: 3, b1: 2, b2: 1 });
    expect(state.sold.a).toBe(0);
    expect(state.movements).toEqual([]);
  });

  it('adds up repeated lines before checking', async () => {
    const line = { productId: 'b', variantId: 'b-red', quantity: 1 };
    await expect(stockRepository.deduct('o1', [line, line, line])).rejects.toMatchObject({ statusCode: 409 });
  });

  it('does not count reserved units', async () => {
    state.inventories[0].reservedQuantity = 5;
    await expect(stockRepository.deduct('o1', [{ productId: 'a', quantity: 4 }])).rejects.toMatchObject({
      details: { available: 3 },
    });
  });

  it('lets a variant with the "continue" policy oversell without going negative', async () => {
    await stockRepository.deduct('o1', [{ productId: 'b', variantId: 'b-any', quantity: 4 }]);
    expect(quantities()).toMatchObject({ b1: 2, b2: 0 });
  });

  it('is idempotent per order, also when called concurrently', async () => {
    const calls = [1, 2, 3].map(() => stockRepository.deduct('o1', [{ productId: 'a', quantity: 2 }]));
    expect((await Promise.all(calls)).map((r) => r.applied)).toEqual([true, false, false]);
    expect(quantities().a1).toBe(3);
  });

  it('refuses unknown products and variants of another product', async () => {
    await expect(stockRepository.deduct('o1', [{ productId: 'nope', quantity: 1 }])).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(
      stockRepository.deduct('o1', [{ productId: 'a', variantId: 'b-red', quantity: 1 }])
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('restore', () => {
  it('returns units to the rows they came from, once', async () => {
    await stockRepository.deduct('o1', [{ productId: 'a', quantity: 6 }]);
    expect((await stockRepository.restore('o1')).applied).toBe(true);
    expect((await stockRepository.restore('o1')).applied).toBe(false);
    expect(quantities()).toMatchObject({ a1: 5, a2: 3 });
    expect(state.sold.a).toBe(0);
  });

  it('gives back nothing without a deduct, and then blocks a late one', async () => {
    expect(await stockRepository.restore('o1')).toEqual({ applied: true, productIds: [] });
    await expect(stockRepository.deduct('o1', [{ productId: 'a', quantity: 1 }])).rejects.toMatchObject({
      errorCode: 'ORDER_STOCK_RELEASED',
    });
    expect(quantities().a1).toBe(5);
  });
});

describe('setStock', () => {
  const set = (stock: number, warehouseId = 'w1') =>
    stockRepository.setStock(tx as never, { productId: 'a', warehouseId, stock });

  it('makes the total match by changing only the default warehouse row', async () => {
    await set(10);
    expect(quantities()).toMatchObject({ a1: 7, a2: 3 });
  });

  it('creates the row when missing, and refuses less than what is held elsewhere', async () => {
    await set(9, 'w9');
    expect(quantities().new).toBe(1);
    await expect(set(2)).rejects.toMatchObject({ statusCode: 409 });
  });
});
