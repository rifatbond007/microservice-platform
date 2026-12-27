#!/usr/bin/env node
// Walks the real shopping flow through the gateway: sell, buy, pay, ship, review.
//   node scripts/flow-test.mjs
// BASE_URL     gateway or frontend address (default http://localhost:3000)
// PROMOTE_CMD  shell command that promotes $ADMIN_EMAIL (default: runs auth's script from source)
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';

const API = `${process.env.BASE_URL ?? 'http://localhost:3000'}/api/v1`;
const PROMOTE =
  process.env.PROMOTE_CMD ??
  'cd services/auth && npx ts-node-dev --transpile-only --quiet src/scripts/promote-admin.ts';
const run = Date.now().toString(36);
const password = 'FlowTest123!';

const call = async (method, path, { token, body, headers } = {}) => {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: body && JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, data: json.data, error: json.error };
};

const ok = async (method, path, options) => {
  const res = await call(method, path, options);
  assert.ok(res.status < 300, `${method} ${path} -> ${res.status} ${JSON.stringify(res.error)}`);
  return res.data;
};

const refused = async (status, method, path, options) => {
  const res = await call(method, path, options);
  assert.equal(res.status, status, `${method} ${path} -> ${res.status}, expected ${status}`);
  return res;
};

/** Events are asynchronous, so poll. */
const eventually = async (what, check) => {
  const deadline = Date.now() + 15000;
  for (;;) {
    if (await check()) return;
    assert.ok(Date.now() < deadline, `timed out waiting until ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
};

let failed = 0;
const step = async (name, fn) => {
  try {
    await fn();
    console.log(`  ok    ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`  FAIL  ${name}\n        ${error.message}`);
  }
};

const login = async (email) => (await ok('POST', '/auth/login', { body: { email, password } })).tokens.accessToken;
const register = async (name) => {
  const email = `${name}-${run}@example.com`;
  const data = await ok('POST', '/auth/register', {
    body: { email, password, username: `${name}${run}`, firstName: name, lastName: 'Flow' },
  });
  return { id: data.user.id, email, token: data.tokens.accessToken };
};

const [seller, buyer, stranger, admin] = await Promise.all(['seller', 'buyer', 'stranger', 'admin'].map(register));
execSync(PROMOTE, { env: { ...process.env, ADMIN_EMAIL: admin.email }, stdio: 'pipe' });
admin.token = await login(admin.email);

let category, product, address, order;
const stock = async () => (await ok('GET', `/products/${product.id}`)).stock;
const buy = async (quantity) => {
  const cart = await ok('POST', '/carts/init', { token: buyer.token });
  await ok('POST', '/carts/items', { token: buyer.token, body: { cartId: cart.id, productId: product.id, quantity } });
  return call('POST', '/orders', {
    token: buyer.token,
    body: { cartId: cart.id, shippingAddressId: address.id, billingAddressId: address.id },
  });
};

console.log('Selling');
await step('an ordinary user cannot create categories or products', async () => {
  await refused(403, 'POST', '/categories', { token: buyer.token, body: { name: 'x', slug: `x-${run}` } });
  await refused(403, 'POST', '/products', {
    token: buyer.token,
    body: { sku: `X-${run}`, name: 'x', categoryId: buyer.id, basePrice: 1 },
  });
});
await step('forged identity headers are ignored', () =>
  refused(401, 'GET', '/admin/users', { headers: { 'x-user-id': admin.id, 'x-user-role': 'admin' } }));
await step('admin approves a seller, who lists a product', async () => {
  category = await ok('POST', '/categories', { token: admin.token, body: { name: `Flow ${run}`, slug: `flow-${run}` } });
  await ok('POST', '/sellers/request', { token: seller.token, body: {} });
  await ok('POST', `/admin/users/${seller.id}/approve-seller`, { token: admin.token });
  seller.token = await login(seller.email);
  product = await ok('POST', '/products', {
    token: seller.token,
    body: { sku: `FLOW-${run}`, name: `Flowlamp ${run}`, categoryId: category.id, basePrice: 25.5, stock: 5 },
  });
  assert.equal(product.stock, 5);
});
if (!product) {
  console.log('\nCannot continue without a product.');
  process.exit(1);
}
await step('neither a shopper nor another seller can edit it', async () => {
  const edit = () => ({ token: stranger.token, body: { basePrice: 1 } });
  await refused(403, 'PUT', `/products/${product.id}`, edit());
  await ok('POST', '/sellers/request', { token: stranger.token, body: {} });
  await ok('POST', `/admin/users/${stranger.id}/approve-seller`, { token: admin.token });
  stranger.token = await login(stranger.email);
  await refused(404, 'PUT', `/products/${product.id}`, edit());
});
await step('it shows up in the catalogue and in search', async () => {
  const list = await ok('GET', `/products?categoryId=${category.id}`);
  assert.equal(list.products[0].id, product.id);
  await eventually('search finds the product', async () =>
    (await ok('GET', `/search/products?q=${encodeURIComponent(product.name)}`)).products.some((p) => p.id === product.id));
});

console.log('Buying');
await step('checkout charges the catalogue price plus tax', async () => {
  address = await ok('POST', '/users/me/addresses', {
    token: buyer.token,
    body: { firstName: 'Bea', lastName: 'Flow', addressLine1: '1 Main St', city: 'Austin', state: 'TX', postalCode: '78701', country: 'US' },
  });
  const { taxRate } = await ok('GET', '/orders/config', { token: buyer.token });
  const res = await buy(2);
  assert.equal(res.status, 201, JSON.stringify(res.error));
  order = res.data;
  assert.equal(order.subtotal, 51);
  assert.ok(Math.abs(order.total - 51 * (1 + taxRate)) < 0.01, `total ${order.total}`);
  assert.equal(order.items[0].name, product.name);
  assert.equal(order.shippingAddress.city, 'Austin');
});
if (!order) {
  console.log('\nCannot continue without an order.');
  process.exit(1);
}
await step('submitting the same checkout twice creates one order', async () => {
  const cart = await ok('POST', '/carts/init', { token: stranger.token });
  await ok('POST', '/carts/items', { token: stranger.token, body: { cartId: cart.id, productId: product.id, quantity: 1 } });
  const home = await ok('POST', '/users/me/addresses', {
    token: stranger.token,
    body: { firstName: 'Sam', lastName: 'Flow', addressLine1: '2 Main St', city: 'Austin', state: 'TX', postalCode: '78701', country: 'US' },
  });
  const submit = () =>
    call('POST', '/orders', { token: stranger.token, body: { cartId: cart.id, shippingAddressId: home.id, billingAddressId: home.id } });
  const placed = (await Promise.all([submit(), submit()])).filter((r) => r.status === 201);
  assert.equal(placed.length, 1);
  await ok('POST', `/orders/${placed[0].data.id}/cancel`, { token: stranger.token });
});
await step('stock drops and the cart is emptied', async () => {
  assert.equal(await stock(), 3);
  assert.equal((await ok('GET', '/carts', { token: buyer.token })).items.length, 0);
});
await step('someone else cannot see or pay the order', async () => {
  await refused(404, 'GET', `/orders/${order.id}`, { token: stranger.token });
  await refused(404, 'POST', '/payments/process', { token: stranger.token, body: { orderId: order.id, paymentMethod: 'card' } });
});
await step('overselling is refused and leaves stock alone', async () => {
  const cart = await ok('POST', '/carts/init', { token: buyer.token });
  const add = await call('POST', '/carts/items', { token: buyer.token, body: { cartId: cart.id, productId: product.id, quantity: 50 } });
  if (add.status < 300) {
    const res = await call('POST', '/orders', {
      token: buyer.token,
      body: { cartId: cart.id, shippingAddressId: address.id, billingAddressId: address.id },
    });
    assert.equal(res.status, 409, JSON.stringify(res));
  } else assert.ok([400, 409].includes(add.status), `add to cart -> ${add.status}`);
  assert.equal(await stock(), 3);
  await call('DELETE', `/carts/${cart.id}/clear`, { token: buyer.token });
});
await step('two buyers cannot both take the last units', async () => {
  // Three left; one cart per user, so race the buyer against the stranger.
  const theirs = await ok('POST', '/users/me/addresses', {
    token: stranger.token,
    body: { firstName: 'Sam', lastName: 'Flow', addressLine1: '2 Main St', city: 'Austin', state: 'TX', postalCode: '78701', country: 'US' },
  });
  const prepare = async (token, addressId) => {
    const cart = await ok('POST', '/carts/init', { token });
    await ok('POST', '/carts/items', { token, body: { cartId: cart.id, productId: product.id, quantity: 2 } });
    return () => call('POST', '/orders', { token, body: { cartId: cart.id, shippingAddressId: addressId, billingAddressId: addressId } });
  };
  const go = await Promise.all([prepare(buyer.token, address.id), prepare(stranger.token, theirs.id)]);
  const results = await Promise.all(go.map((place) => place()));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(await stock(), 1);
  const winner = results.findIndex((r) => r.status === 201);
  await ok('POST', `/orders/${results[winner].data.id}/cancel`, { token: [buyer, stranger][winner].token });
});
await step('cancelling puts the stock back', async () => assert.equal(await stock(), 3));
await step('paying confirms the order, and a second payment is not taken', async () => {
  const body = { orderId: order.id, paymentMethod: 'card' };
  const payment = await ok('POST', '/payments/process', { token: buyer.token, body });
  assert.equal(payment.status, 'completed');
  assert.equal(payment.amount, order.total);
  await call('POST', '/payments/process', { token: buyer.token, body });
  const { payments } = await ok('GET', '/payments', { token: buyer.token });
  assert.equal(payments.filter((p) => p.orderId === order.id).length, 1);
  await eventually('the order is confirmed', async () => {
    const now = await ok('GET', `/orders/${order.id}`, { token: buyer.token });
    return now.financialStatus === 'paid' && now.status === 'confirmed';
  });
});

console.log('Fulfilling');
await step('admin moves it to delivered, skipping steps is refused', async () => {
  const set = (status) => ({ token: admin.token, body: { status } });
  const skipped = await call('PUT', `/admin/orders/${order.id}/status`, set('delivered'));
  assert.ok(skipped.status >= 400 && skipped.status < 500, `skip -> ${skipped.status}`);
  for (const status of ['processing', 'shipped', 'delivered']) await ok('PUT', `/admin/orders/${order.id}/status`, set(status));
});
await step('the buyer is notified', () =>
  eventually('notifications arrive', async () => {
    const { notifications, unreadCount } = await ok('GET', '/notifications', { token: buyer.token });
    return unreadCount > 0 && notifications.length >= 3;
  }));
await step('a verified review updates the product rating', async () => {
  const review = await ok('POST', '/users/me/reviews', {
    token: buyer.token,
    body: { productId: product.id, orderId: order.id, rating: 4, title: 'Bright', content: 'Works well' },
  });
  assert.equal(review.isVerifiedPurchase, true);
  const shown = await ok('GET', `/users/me/reviews/product/${product.id}`);
  assert.equal(shown.reviews[0].authorName, 'buyer F.');
  await eventually('the rating reaches the product', async () => {
    const now = await ok('GET', `/products/${product.id}`);
    return now.averageRating === 4 && now.reviewCount === 1;
  });
});
await step('the seller sees the sale', async () => {
  const { orders } = await ok('GET', '/sellers/orders', { token: seller.token });
  assert.ok(orders.some((o) => o.id === order.id));
  const stats = await ok('GET', '/sellers/stats', { token: seller.token });
  assert.equal(stats.totalProducts, 1);
  assert.ok(stats.totalRevenue >= 51, `revenue ${stats.totalRevenue}`);
});
await step('the admin dashboard has every figure', async () => {
  const stats = await ok('GET', '/admin/dashboard/stats?period=day', { token: admin.token });
  assert.deepEqual(stats.unavailable ?? [], []);
  assert.ok(stats.users.total >= 4 && stats.products.total >= 1 && stats.orders.revenue > 0);
});
await step('a deactivated product stays in the admin list and can be reactivated', async () => {
  const path = `/admin/products/${product.id}/active`;
  await ok('PATCH', path, { token: admin.token });
  await refused(404, 'GET', `/products/${product.id}`);
  const { products } = await ok('GET', '/admin/products?limit=100', { token: admin.token });
  assert.equal(products.find((p) => p.id === product.id)?.isActive, false);
  await ok('PATCH', path, { token: admin.token });
  await ok('GET', `/products/${product.id}`);
});
await step('clearing an optional address field removes it', async () => {
  const address = await ok('POST', '/users/me/addresses', { token: buyer.token, body: { firstName: 'Bea', lastName: 'Flow', addressLine1: '1 Main St', city: 'Austin', state: 'TX', postalCode: '78701', country: 'US', phone: '555' } });
  const updated = await ok('PUT', `/users/me/addresses/${address.id}`, { token: buyer.token, body: { phone: null } });
  assert.equal(updated.phone, null);
});
await step('public reviews do not reveal accounts or orders', async () => {
  const { reviews } = await ok('GET', `/users/me/reviews/product/${product.id}`);
  assert.ok(reviews.length > 0 && reviews.every((r) => !('userId' in r) && !('orderId' in r)));
});
await step('a disabled account loses its cart too', async () => {
  const guest = await register('guest');
  await ok('POST', '/carts/init', { token: guest.token });
  await ok('PUT', `/admin/users/${guest.id}`, { token: admin.token, body: { isActive: false } });
  await eventually('the cart is refused', async () => (await call('GET', '/carts', { token: guest.token })).status === 401);
});
await step('admin settings round-trip', async () => {
  await ok('PUT', '/admin/settings', {
    token: admin.token,
    body: { settings: [{ key: 'siteName', value: 'Market', type: 'string', isPublic: true }] },
  });
  assert.ok((await ok('GET', '/admin/settings', { token: admin.token })).some((s) => s.key === 'siteName' && s.value === 'Market'));
});
await step('saved carts and wishlists work', async () => {
  const cart = await ok('POST', '/carts/init', { token: buyer.token });
  await ok('POST', '/carts/items', { token: buyer.token, body: { cartId: cart.id, productId: product.id, quantity: 1 } });
  const saved = await ok('POST', '/saved-carts', { token: buyer.token, body: { name: 'Later', cartId: cart.id } });
  await ok('DELETE', `/carts/${cart.id}/clear`, { token: buyer.token });
  await ok('POST', `/saved-carts/${saved.id}/restore`, { token: buyer.token });
  assert.equal((await ok('GET', '/carts', { token: buyer.token })).items.length, 1);
  const list = await ok('POST', '/users/me/wishlists', { token: buyer.token, body: { name: 'Wish' } });
  await ok('POST', `/users/me/wishlists/${list.id}/items`, { token: buyer.token, body: { productId: product.id } });
  assert.equal((await ok('GET', '/users/me/wishlists', { token: buyer.token }))[0].items.length, 1);
});
await step('logging out ends the session', async () => {
  const session = (await ok('POST', '/auth/login', { body: { email: stranger.email, password } })).tokens;
  await ok('POST', '/auth/logout', { token: session.accessToken, body: { refreshToken: session.refreshToken } });
  const res = await call('POST', '/auth/refresh', { body: { refreshToken: session.refreshToken } });
  assert.ok(res.status >= 400, `refresh after logout -> ${res.status}`);
});

console.log(failed ? `\n${failed} step(s) failed.` : '\nAll steps passed.');
process.exit(failed ? 1 : 0);
