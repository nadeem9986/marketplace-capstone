'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

test('seller creates a product; customer and anonymous cannot', async () => {
  const { call, tokens, makeCategory, close } = await startApp();
  const cat = await makeCategory('Fashion');
  const body = { name: 'Blue Shirt', description: 'Cotton', price: 499.5, categoryId: cat.id, stock: 5, images: ['https://img.example/a.jpg'] };
  assert.strictEqual((await call('POST', '/', { body })).status, 401);
  assert.strictEqual((await call('POST', '/', { token: tokens.customer, body })).status, 403);
  const r = await call('POST', '/', { token: tokens.seller, body });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.body.product.sellerId, 'seller-1');
  assert.strictEqual(r.body.product.stock, 5);
  assert.strictEqual(r.body.product.inStock, true);
  const got = await call('GET', `/${r.body.product.id}`);
  assert.strictEqual(got.body.product.name, 'Blue Shirt');
  close();
});

test('validation: bad price, bad stock, bad category, bad image, short name', async () => {
  const { call, tokens, makeCategory, close } = await startApp();
  const cat = await makeCategory('Fashion');
  const ok = { name: 'Shirt', price: 100, categoryId: cat.id, stock: 1 };
  const code = async (extra) => (await call('POST', '/', { token: tokens.seller, body: { ...ok, ...extra } })).body.error.code;
  assert.strictEqual(await code({ price: 0 }), 'INVALID_PRICE');
  assert.strictEqual(await code({ price: 'abc' }), 'INVALID_PRICE');
  assert.strictEqual(await code({ stock: -1 }), 'INVALID_STOCK');
  assert.strictEqual(await code({ stock: 1.5 }), 'INVALID_STOCK');
  assert.strictEqual(await code({ categoryId: 'nope' }), 'INVALID_CATEGORY');
  assert.strictEqual(await code({ images: ['javascript:alert(1)'] }), 'INVALID_IMAGES');
  assert.strictEqual(await code({ name: 'A' }), 'INVALID_FIELD');
  assert.strictEqual(await code({ variants: [{ stock: 1 }] }), 'INVALID_VARIANTS');
  close();
});

test('variants: stock is the sum, product-level stock cannot be set', async () => {
  const { call, tokens, makeCategory, makeProduct, close } = await startApp();
  const cat = await makeCategory('Fashion');
  const p = await makeProduct(tokens.seller, cat.id, { stock: undefined, variants: [{ size: 'M', color: 'Blue', stock: 3 }, { size: 'L', color: 'Blue', stock: 4 }] });
  assert.strictEqual(p.stock, 7);
  assert.strictEqual(p.variants.length, 2);
  assert.ok(p.variants[0].id);
  const r = await call('PUT', `/${p.id}`, { token: tokens.seller, body: { stock: 9 } });
  assert.strictEqual(r.body.error.code, 'STOCK_FROM_VARIANTS');
  close();
});

test('only the owner seller (or admin) can edit or remove; removed products vanish', async () => {
  const { call, tokens, makeCategory, makeProduct, close } = await startApp();
  const cat = await makeCategory('Fashion');
  const p = await makeProduct(tokens.seller, cat.id);
  const other = await call('PUT', `/${p.id}`, { token: tokens.seller2, body: { price: 1 } });
  assert.strictEqual(other.status, 403);
  assert.strictEqual(other.body.error.code, 'NOT_YOUR_PRODUCT');
  assert.strictEqual((await call('DELETE', `/${p.id}`, { token: tokens.seller2 })).status, 403);
  assert.strictEqual((await call('PUT', `/${p.id}`, { token: tokens.customer, body: { price: 1 } })).status, 403);
  const mine = await call('PUT', `/${p.id}`, { token: tokens.seller, body: { price: 250, stock: 3 } });
  assert.strictEqual(mine.body.product.price, 250);
  assert.strictEqual(mine.body.product.stock, 3);
  assert.strictEqual((await call('DELETE', `/${p.id}`, { token: tokens.admin })).status, 204); // moderation
  assert.strictEqual((await call('GET', `/${p.id}`)).status, 404);
  assert.strictEqual((await call('GET', '/')).body.total, 0);
  assert.strictEqual((await call('PUT', `/${p.id}`, { token: tokens.seller, body: { price: 5 } })).status, 404);
  close();
});

test('seller sees only own products at /seller/mine', async () => {
  const { call, tokens, makeCategory, makeProduct, close } = await startApp();
  const cat = await makeCategory('Fashion');
  await makeProduct(tokens.seller, cat.id);
  await makeProduct(tokens.seller2, cat.id);
  const r = await call('GET', '/seller/mine', { token: tokens.seller });
  assert.strictEqual(r.body.products.length, 1);
  assert.strictEqual((await call('GET', '/seller/mine', { token: tokens.customer })).status, 403);
  close();
});
