'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

test('cart is for customers only', async () => {
  const { call, tokens, close } = await startApp();
  assert.strictEqual((await call('GET', '/cart')).status, 401);
  assert.strictEqual((await call('GET', '/cart', { token: tokens.seller })).status, 403);
  assert.strictEqual((await call('GET', '/cart', { token: tokens.customer })).body.items.length, 0);
  close();
});

test('add, merge same item, update, remove; totals have tax and shipping', async () => {
  const { call, tokens, add, close } = await startApp();
  const t = tokens.customer;
  let r = await add(t, 'pan', 2);
  assert.strictEqual(r.status, 200);
  r = await add(t, 'pan', 1);
  assert.strictEqual(r.body.items.length, 1);
  assert.strictEqual(r.body.items[0].qty, 3);
  // 3 x 300 = 900 (under 999 so shipping 50), tax 18% = 162
  assert.deepStrictEqual(r.body.summary, { subtotal: 900, tax: 162, shipping: 50, total: 1112 });
  const id = r.body.items[0].id;
  r = await call('PUT', `/cart/items/${id}`, { token: t, body: { qty: 4 } });
  assert.deepStrictEqual(r.body.summary, { subtotal: 1200, tax: 216, shipping: 0, total: 1416 }); // free shipping from 999
  r = await call('DELETE', `/cart/items/${id}`, { token: t });
  assert.strictEqual(r.body.items.length, 0);
  assert.strictEqual(r.body.summary.total, 0);
  assert.strictEqual((await call('DELETE', `/cart/items/${id}`, { token: t })).status, 404);
  close();
});

test('variants are required when a product has them; stock limits apply', async () => {
  const { tokens, add, close } = await startApp();
  const t = tokens.customer;
  assert.strictEqual((await add(t, 'shirt', 1)).body.error.code, 'VARIANT_REQUIRED');
  assert.strictEqual((await add(t, 'shirt', 1, 'nope')).body.error.code, 'INVALID_VARIANT');
  assert.strictEqual((await add(t, 'shirt', 2, 'shirt-l')).body.error.code, 'OUT_OF_STOCK');
  const ok = await add(t, 'shirt', 1, 'shirt-l');
  assert.strictEqual(ok.body.items[0].variantLabel, 'L');
  assert.strictEqual((await add(t, 'shirt', 1, 'shirt-l')).status, 409);
  close();
});

test('bad quantities and unknown products are rejected', async () => {
  const { tokens, add, close } = await startApp();
  for (const q of [0, -1, 1.5, 21, 'x']) assert.strictEqual((await add(tokens.customer, 'pan', q)).body.error.code, 'INVALID_QTY');
  assert.strictEqual((await add(tokens.customer, 'ghost', 1)).status, 404);
  close();
});

test('carts are private per customer, and the cart shows low stock', async () => {
  const { call, tokens, add, products, close } = await startApp();
  await add(tokens.customer, 'pan', 5);
  assert.strictEqual((await call('GET', '/cart', { token: tokens.customer2 })).body.items.length, 0);
  products.db.get('pan').stock = 2; // someone else bought most of it
  const r = await call('GET', '/cart', { token: tokens.customer });
  assert.strictEqual(r.body.items[0].problem, 'LOW_STOCK');
  assert.strictEqual(r.body.items[0].available, 2);
  close();
});

test('the quantity box refuses more than is in stock, like adding does', async () => {
  const { call, tokens, add, close } = await startApp();
  const t = tokens.customer;
  const r = await add(t, 'gold', 1); // stock 3
  const id = r.body.items[0].id;
  // Typing a number the add button would refuse used to be accepted, and the cart held a
  // quantity that could not be bought until Place order turned it down.
  const tooMany = await call('PUT', `/cart/items/${id}`, { token: t, body: { qty: 5 } });
  assert.strictEqual(tooMany.status, 409);
  assert.strictEqual(tooMany.body.error.code, 'OUT_OF_STOCK');
  assert.strictEqual((await call('GET', '/cart', { token: t })).body.items[0].qty, 1, 'the line is unchanged');
  const fits = await call('PUT', `/cart/items/${id}`, { token: t, body: { qty: 3 } });
  assert.strictEqual(fits.status, 200);
  assert.strictEqual(fits.body.items[0].qty, 3);
  close();
});
