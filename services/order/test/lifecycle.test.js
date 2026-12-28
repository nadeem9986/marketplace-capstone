'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

async function paidOrder(app, lines) {
  for (const l of lines) await app.add(app.tokens.customer, ...l);
  const o = (await app.place()).body.order;
  await app.pay(o.id);
  return o;
}

test('seller sees only paid orders with their items, and only their lines', async () => {
  const app = await startApp();
  await app.add(app.tokens.customer, 'pan', 1);
  await app.add(app.tokens.customer, 'gold', 1);
  const o = (await app.place()).body.order;
  assert.strictEqual((await app.call('GET', '/seller/mine', { token: app.tokens.seller })).body.orders.length, 0); // unpaid
  await app.pay(o.id);
  const s1 = (await app.call('GET', '/seller/mine', { token: app.tokens.seller })).body.orders;
  assert.strictEqual(s1.length, 1);
  assert.deepStrictEqual(s1[0].items.map((i) => i.name), ['Gold Watch']);
  assert.strictEqual(s1[0].sellerTotal, 5000);
  assert.strictEqual((await app.call('GET', '/seller/mine', { token: app.tokens.customer })).status, 403);
  const s2 = (await app.call('GET', `/${o.id}`, { token: app.tokens.seller2 })).body.order;
  assert.deepStrictEqual(s2.items.map((i) => i.name), ['Pan']);
  app.close();
});

test('status path: pending, confirmed, shipped, delivered; seller cannot skip or touch others', async () => {
  const app = await startApp();
  const o = await paidOrder(app, [['pan', 1]]);
  const put = (token, status) => app.call('PUT', `/${o.id}/seller-status`, { token, body: { status } });
  assert.strictEqual((await put(app.tokens.seller, 'shipped')).status, 404); // not their order
  assert.strictEqual((await put(app.tokens.seller2, 'delivered')).body.error.code, 'INVALID_TRANSITION');
  assert.strictEqual((await put(app.tokens.seller2, 'bogus')).body.error.code, 'INVALID_STATUS');
  assert.strictEqual((await put(app.tokens.customer, 'shipped')).status, 403);
  assert.strictEqual((await put(app.tokens.seller2, 'shipped')).body.order.status, 'shipped');
  assert.strictEqual((await put(app.tokens.seller2, 'delivered')).body.order.status, 'delivered');
  const full = (await app.call('GET', `/${o.id}`, { token: app.tokens.customer })).body.order;
  assert.deepStrictEqual(full.history.map((h) => h.status), ['pending', 'confirmed', 'shipped', 'delivered']);
  app.close();
});

test('multi-seller order: overall status follows the slowest seller', async () => {
  const app = await startApp();
  const o = await paidOrder(app, [['pan', 1], ['gold', 1]]);
  const put = (token, status) => app.call('PUT', `/${o.id}/seller-status`, { token, body: { status } });
  assert.strictEqual((await put(app.tokens.seller, 'shipped')).body.order.status, 'confirmed');
  assert.strictEqual((await put(app.tokens.seller2, 'shipped')).body.order.status, 'shipped');
  assert.strictEqual((await put(app.tokens.seller, 'delivered')).body.order.status, 'shipped');
  assert.strictEqual((await put(app.tokens.seller2, 'delivered')).body.order.status, 'delivered');
  app.close();
});

test('unpaid orders cannot be shipped', async () => {
  const app = await startApp();
  await app.add(app.tokens.customer, 'pan', 1);
  const o = (await app.place()).body.order;
  const r = await app.call('PUT', `/${o.id}/seller-status`, { token: app.tokens.seller2, body: { status: 'shipped' } });
  assert.strictEqual(r.body.error.code, 'NOT_PAID');
  app.close();
});

test('cancel before shipping returns stock; paid orders get a refund request; cannot cancel twice', async () => {
  const app = await startApp();
  const o = await paidOrder(app, [['pan', 3]]);
  assert.strictEqual(app.products.db.get('pan').stock, 7);
  assert.strictEqual((await app.call('POST', `/${o.id}/cancel`, { token: app.tokens.customer2 })).status, 404);
  const r = await app.call('POST', `/${o.id}/cancel`, { token: app.tokens.customer });
  assert.strictEqual(r.body.order.status, 'cancelled');
  assert.strictEqual(r.body.order.refundStatus, 'requested');
  assert.strictEqual(app.products.db.get('pan').stock, 10);
  assert.strictEqual((await app.call('POST', `/${o.id}/cancel`, { token: app.tokens.customer })).body.error.code, 'NOT_CANCELLABLE');
  app.close();
});

test('cannot cancel after shipping; unpaid cancel has no refund', async () => {
  const app = await startApp();
  const o = await paidOrder(app, [['pan', 1]]);
  await app.call('PUT', `/${o.id}/seller-status`, { token: app.tokens.seller2, body: { status: 'shipped' } });
  assert.strictEqual((await app.call('POST', `/${o.id}/cancel`, { token: app.tokens.customer })).body.error.code, 'NOT_CANCELLABLE');
  await app.add(app.tokens.customer, 'pan', 1);
  const o2 = (await app.place()).body.order;
  const c = await app.call('POST', `/${o2.id}/cancel`, { token: app.tokens.customer });
  assert.strictEqual(c.body.order.refundStatus, undefined);
  assert.strictEqual(c.body.order.status, 'cancelled');
  app.close();
});

test('platform settings: anyone reads, admin changes within limits, totals follow', async () => {
  const app = await startApp();
  assert.strictEqual((await app.call('GET', '/settings')).body.settings.taxPercent, 18);
  assert.strictEqual((await app.call('PUT', '/settings', { token: app.tokens.seller, body: { taxPercent: 5 } })).status, 403);
  assert.strictEqual((await app.call('PUT', '/settings', { token: app.tokens.admin, body: { taxPercent: 500 } })).body.error.code, 'INVALID_SETTING');
  assert.strictEqual((await app.call('PUT', '/settings', { token: app.tokens.admin, body: { bogus: 1 } })).body.error.code, 'INVALID_SETTING');
  await app.call('PUT', '/settings', { token: app.tokens.admin, body: { taxPercent: 5, shippingFlat: 100 } });
  const r = await app.add(app.tokens.customer, 'pan', 1);
  assert.deepStrictEqual(r.body.summary, { subtotal: 300, tax: 15, shipping: 100, total: 415 });
  app.close();
});

test('payment service can mark a paid order refunded; unpaid cannot', async () => {
  const app = await startApp();
  await app.add(app.tokens.customer, 'pan', 1);
  const o = (await app.place()).body.order;
  const h = { 'x-internal-key': app.KEY };
  assert.strictEqual((await app.call('POST', `/internal/orders/${o.id}/refunded`, { headers: h, body: {} })).status, 409);
  await app.pay(o.id);
  const r = await app.call('POST', `/internal/orders/${o.id}/refunded`, { headers: h, body: { refundId: 'rfnd_1' } });
  assert.strictEqual(r.body.order.refundStatus, 'refunded');
  assert.strictEqual((await app.call('POST', `/internal/orders/${o.id}/refunded`, { body: {} })).status, 403);
  app.close();
});

test('a refunded order cannot be shipped afterwards', async () => {
  const app = await startApp();
  const o = await paidOrder(app, [['gold', 1]]);
  const h = { 'x-internal-key': app.KEY };
  await app.call('POST', `/internal/orders/${o.id}/refunded`, { headers: h, body: { refundId: 'rfnd_9', amount: o.total } });
  // The customer has every rupee back, so the seller must not be able to post the book out.
  const ship = await app.call('PUT', `/${o.id}/seller-status`, { token: app.tokens.seller, body: { status: 'shipped' } });
  assert.strictEqual(ship.status, 409);
  assert.strictEqual(ship.body.error.code, 'REFUNDED');
  // The seller's own list has to carry the refund, or the refusal above is unexplained.
  const mine = (await app.call('GET', '/seller/mine', { token: app.tokens.seller })).body.orders[0];
  assert.strictEqual(mine.refundStatus, 'refunded');
  assert.strictEqual(mine.refundedAmount, o.total);
  app.close();
});

test('internal order list needs the key and returns every order', async () => {
  const app = await startApp();
  await app.add(app.tokens.customer, 'pan', 1);
  await app.place();
  assert.strictEqual((await app.call('GET', '/internal/orders')).status, 403);
  const r = await app.call('GET', '/internal/orders', { headers: { 'x-internal-key': app.KEY } });
  assert.strictEqual(r.body.orders.length, 1);
  app.close();
});
