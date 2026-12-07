'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

async function setup() {
  const app = await startApp();
  const cat = await app.makeCategory('Fashion');
  const plain = await app.makeProduct(app.tokens.seller, cat.id, { stock: 5 });
  const varied = await app.makeProduct(app.tokens.seller, cat.id, { stock: undefined, variants: [{ size: 'M', stock: 2 }, { size: 'L', stock: 1 }] });
  const h = { 'x-internal-key': app.KEY };
  return { ...app, plain, varied, h };
}

test('internal stock endpoints need the internal key', async () => {
  const { call, plain, tokens, close } = await setup();
  const body = { items: [{ productId: plain.id, qty: 1 }] };
  assert.strictEqual((await call('POST', '/internal/stock/reserve', { body })).status, 403);
  assert.strictEqual((await call('POST', '/internal/stock/reserve', { body, headers: { 'x-internal-key': 'wrong' } })).status, 403);
  assert.strictEqual((await call('POST', '/internal/stock/reserve', { body, token: tokens.admin })).status, 403);
  close();
});

test('reserve lowers stock, release gives it back', async () => {
  const { call, plain, h, close } = await setup();
  const r = await call('POST', '/internal/stock/reserve', { headers: h, body: { items: [{ productId: plain.id, qty: 3 }] } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await call('GET', `/${plain.id}`)).body.product.stock, 2);
  assert.strictEqual((await call('POST', '/internal/stock/release', { headers: h, body: { items: [{ productId: plain.id, qty: 3 }] } })).status, 204);
  assert.strictEqual((await call('GET', `/${plain.id}`)).body.product.stock, 5);
  close();
});

test('cannot reserve more than in stock (409), and nothing changes', async () => {
  const { call, plain, varied, h, close } = await setup();
  const r = await call('POST', '/internal/stock/reserve', { headers: h, body: { items: [{ productId: plain.id, qty: 2 }, { productId: plain.id, qty: 4 }] } });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.body.error.code, 'OUT_OF_STOCK');
  assert.strictEqual((await call('GET', `/${plain.id}`)).body.product.stock, 5);
  // all-or-nothing across products
  const mixed = await call('POST', '/internal/stock/reserve', { headers: h, body: { items: [{ productId: plain.id, qty: 1 }, { productId: varied.id, variantId: varied.variants[1].id, qty: 2 }] } });
  assert.strictEqual(mixed.status, 409);
  assert.strictEqual((await call('GET', `/${plain.id}`)).body.product.stock, 5);
  close();
});

test('variant stock: needs variantId, reserves that variant only', async () => {
  const { call, varied, h, close } = await setup();
  const none = await call('POST', '/internal/stock/reserve', { headers: h, body: { items: [{ productId: varied.id, qty: 1 }] } });
  assert.strictEqual(none.body.error.code, 'VARIANT_REQUIRED');
  const ok = await call('POST', '/internal/stock/reserve', { headers: h, body: { items: [{ productId: varied.id, variantId: varied.variants[0].id, qty: 2 }] } });
  assert.strictEqual(ok.status, 200);
  const now = (await call('GET', `/${varied.id}`)).body.product;
  assert.strictEqual(now.variants[0].stock, 0);
  assert.strictEqual(now.variants[1].stock, 1);
  assert.strictEqual(now.stock, 1);
  close();
});

test('bad items are rejected', async () => {
  const { call, plain, h, close } = await setup();
  const code = async (items) => (await call('POST', '/internal/stock/reserve', { headers: h, body: { items } })).body.error.code;
  assert.strictEqual(await code([]), 'INVALID_ITEMS');
  assert.strictEqual(await code([{ productId: plain.id, qty: 0 }]), 'INVALID_ITEMS');
  assert.strictEqual(await code([{ productId: plain.id, qty: 1.5 }]), 'INVALID_ITEMS');
  assert.strictEqual(await code([{ productId: 'nope', qty: 1 }]), 'NOT_FOUND');
  close();
});
