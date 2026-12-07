'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

test('placing an order snapshots prices, reserves stock, empties the cart', async () => {
  const { call, tokens, add, place, products, close } = await startApp();
  await add(tokens.customer, 'pan', 2);
  await add(tokens.customer, 'shirt', 1, 'shirt-m');
  const r = await place();
  assert.strictEqual(r.status, 201);
  const o = r.body.order;
  assert.strictEqual(o.status, 'pending');
  assert.strictEqual(o.paymentStatus, 'unpaid');
  assert.strictEqual(o.subtotal, 1100);
  assert.strictEqual(o.tax, 198);
  assert.strictEqual(o.shipping, 0);
  assert.strictEqual(o.total, 1298);
  assert.match(o.number, /^ORD-/);
  assert.strictEqual(products.db.get('pan').stock, 8);
  assert.strictEqual(products.db.get('shirt').variants[0].stock, 4);
  assert.strictEqual((await call('GET', '/cart', { token: tokens.customer })).body.items.length, 0);
  products.db.get('pan').price = 999; // later price changes must not change the order
  assert.strictEqual((await call('GET', `/${o.id}`, { token: tokens.customer })).body.order.items[0].price, 300);
  close();
});

test('cannot order with an empty cart or a bad address', async () => {
  const { call, tokens, add, place, close } = await startApp();
  assert.strictEqual((await place()).body.error.code, 'EMPTY_CART');
  await add(tokens.customer, 'pan', 1);
  const bad = async (addr) => (await call('POST', '/', { token: tokens.customer, body: { shippingAddress: addr } })).body.error.code;
  assert.strictEqual(await bad(undefined), 'INVALID_ADDRESS');
  assert.strictEqual(await bad({ line1: 'x', city: 'y', state: 'z', pincode: '12' }), 'INVALID_ADDRESS');
  assert.strictEqual((await call('POST', '/', { token: tokens.seller, body: {} })).status, 403);
  close();
});

test('two buyers, one last item: the second order fails and nothing is reserved', async () => {
  const { tokens, add, place, products, close } = await startApp();
  await add(tokens.customer, 'gold', 2);
  await add(tokens.customer2, 'gold', 2);
  assert.strictEqual((await place(tokens.customer)).status, 201);
  const second = await place(tokens.customer2);
  assert.strictEqual(second.status, 409);
  assert.strictEqual(products.db.get('gold').stock, 1);
  close();
});

test('order history is private; support and admin can read any order', async () => {
  const { call, tokens, add, place, close } = await startApp();
  await add(tokens.customer, 'pan', 1);
  const o = (await place()).body.order;
  assert.strictEqual((await call('GET', '/', { token: tokens.customer })).body.orders.length, 1);
  assert.strictEqual((await call('GET', '/', { token: tokens.customer2 })).body.orders.length, 0);
  assert.strictEqual((await call('GET', `/${o.id}`, { token: tokens.customer2 })).status, 404);
  assert.strictEqual((await call('GET', `/${o.id}`, { token: tokens.support })).status, 200);
  assert.strictEqual((await call('GET', `/${o.id}`, { token: tokens.admin })).status, 200);
  assert.strictEqual((await call('GET', '/admin/all', { token: tokens.customer })).status, 403);
  assert.strictEqual((await call('GET', '/admin/all', { token: tokens.admin })).body.orders.length, 1);
  close();
});

test('payment hook confirms the order; internal endpoints need the key; repeated calls are safe', async () => {
  const { call, tokens, add, place, pay, close } = await startApp();
  await add(tokens.customer, 'pan', 1);
  const o = (await place()).body.order;
  assert.strictEqual((await call('POST', `/internal/orders/${o.id}/paid`, { body: {} })).status, 403);
  assert.strictEqual((await call('POST', `/internal/orders/${o.id}/paid`, { token: tokens.admin, body: {} })).status, 403);
  const r = await pay(o.id);
  assert.strictEqual(r.body.order.status, 'confirmed');
  assert.strictEqual(r.body.order.paymentStatus, 'paid');
  const again = await pay(o.id);
  assert.strictEqual(again.body.order.history.length, r.body.order.history.length);
  close();
});

test('failed payment keeps the order pending as failed', async () => {
  const { call, tokens, add, place, KEY, close } = await startApp();
  await add(tokens.customer, 'pan', 1);
  const o = (await place()).body.order;
  const r = await call('POST', `/internal/orders/${o.id}/payment-failed`, { headers: { 'x-internal-key': KEY } });
  assert.strictEqual(r.body.order.paymentStatus, 'failed');
  assert.strictEqual(r.body.order.status, 'pending');
  close();
});
