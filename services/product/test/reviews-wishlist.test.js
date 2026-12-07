'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

async function withProduct() {
  const app = await startApp();
  const cat = await app.makeCategory('Fashion');
  const product = await app.makeProduct(app.tokens.seller, cat.id);
  return { ...app, product };
}

test('reviews: customers only, 1-5, one per customer, average updates', async () => {
  const { call, tokens, product, close } = await withProduct();
  const url = `/${product.id}/reviews`;
  assert.strictEqual((await call('POST', url, { body: { rating: 5 } })).status, 401);
  assert.strictEqual((await call('POST', url, { token: tokens.seller, body: { rating: 5 } })).status, 403);
  assert.strictEqual((await call('POST', url, { token: tokens.customer, body: { rating: 6 } })).body.error.code, 'INVALID_RATING');
  assert.strictEqual((await call('POST', url, { token: tokens.customer, body: { rating: 4.5 } })).body.error.code, 'INVALID_RATING');
  const ok = await call('POST', url, { token: tokens.customer, body: { rating: 5, comment: 'Love it' } });
  assert.strictEqual(ok.status, 201);
  assert.strictEqual(ok.body.review.verifiedPurchase, false);
  assert.strictEqual((await call('POST', url, { token: tokens.customer, body: { rating: 1 } })).status, 409);
  await call('POST', url, { token: tokens.customer2, body: { rating: 2 } });
  const p = (await call('GET', `/${product.id}`)).body.product;
  assert.strictEqual(p.ratingCount, 2);
  assert.strictEqual(p.ratingAvg, 3.5);
  assert.strictEqual((await call('GET', url)).body.reviews.length, 2);
  assert.strictEqual((await call('POST', '/nope/reviews', { token: tokens.customer, body: { rating: 5 } })).status, 404);
  close();
});

test('wishlist: add, list, remove, per customer, customers only', async () => {
  const { call, tokens, product, close } = await withProduct();
  const w = `/wishlist/${product.id}`;
  assert.strictEqual((await call('GET', '/wishlist')).status, 401);
  assert.strictEqual((await call('PUT', w, { token: tokens.seller })).status, 403);
  assert.strictEqual((await call('PUT', w, { token: tokens.customer })).status, 204);
  assert.strictEqual((await call('PUT', w, { token: tokens.customer })).status, 204); // twice is fine
  assert.strictEqual((await call('GET', '/wishlist', { token: tokens.customer })).body.products.length, 1);
  assert.strictEqual((await call('GET', '/wishlist', { token: tokens.customer2 })).body.products.length, 0);
  assert.strictEqual((await call('PUT', '/wishlist/nope', { token: tokens.customer })).status, 404);
  assert.strictEqual((await call('DELETE', w, { token: tokens.customer })).status, 204);
  assert.strictEqual((await call('DELETE', w, { token: tokens.customer })).status, 404);
  close();
});

test('a removed product disappears from wishlists', async () => {
  const { call, tokens, product, close } = await withProduct();
  await call('PUT', `/wishlist/${product.id}`, { token: tokens.customer });
  await call('DELETE', `/${product.id}`, { token: tokens.seller });
  assert.strictEqual((await call('GET', '/wishlist', { token: tokens.customer })).body.products.length, 0);
  close();
});

test('verified purchase: with the order check connected, only buyers can review and the review is marked verified', async () => {
  const bought = new Set(['cust-1']);
  const app = await startApp({ purchases: async (u) => bought.has(u) });
  const cat = await app.makeCategory('Fashion');
  const product = await app.makeProduct(app.tokens.seller, cat.id);
  const url = `/${product.id}/reviews`;
  const no = await app.call('POST', url, { token: app.tokens.customer2, body: { rating: 5 } });
  assert.strictEqual(no.status, 403);
  assert.strictEqual(no.body.error.code, 'NOT_PURCHASED');
  const yes = await app.call('POST', url, { token: app.tokens.customer, body: { rating: 5, comment: 'Great' } });
  assert.strictEqual(yes.status, 201);
  assert.strictEqual(yes.body.review.verifiedPurchase, true);
  assert.strictEqual((await app.call('GET', `/${product.id}`)).body.product.ratingCount, 1);
  app.close();
});

test('verified purchase: if the order check fails, the review is refused (not silently allowed)', async () => {
  const { HttpError } = require('../src/errors');
  const app = await startApp({ purchases: async () => { throw new HttpError(503, 'ORDER_SERVICE_DOWN', 'down'); } });
  const cat = await app.makeCategory('Fashion');
  const product = await app.makeProduct(app.tokens.seller, cat.id);
  assert.strictEqual((await app.call('POST', `/${product.id}/reviews`, { token: app.tokens.customer, body: { rating: 5 } })).status, 503);
  app.close();
});
