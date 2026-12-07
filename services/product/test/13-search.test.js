'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

async function seed() {
  const app = await startApp();
  const fashion = await app.makeCategory('Fashion');
  const men = await app.makeCategory('Men', fashion.id);
  const tech = await app.makeCategory('Tech');
  const mk = (cat, name, price, extra = {}) => app.makeProduct(app.tokens.seller, cat.id, { name, price, description: `${name} desc`, ...extra });
  const shirt = await mk(men, 'Blue Shirt', 500);
  const jeans = await mk(men, 'Black Jeans', 1500);
  const phone = await mk(tech, 'Phone X', 20000, { stock: 0 });
  const cable = await mk(tech, 'USB Cable', 200);
  return { ...app, fashion, men, tech, shirt, jeans, phone, cable };
}
const names = (r) => r.body.products.map((p) => p.name);

test('search by words (all words must match, any case)', async () => {
  const s = await seed();
  assert.deepStrictEqual(names(await s.call('GET', '/?q=blue')), ['Blue Shirt']);
  assert.deepStrictEqual(names(await s.call('GET', '/?q=BLACK%20jeans')), ['Black Jeans']);
  assert.strictEqual((await s.call('GET', '/?q=nothing')).body.total, 0);
  s.close();
});

test('category filter includes subcategories', async () => {
  const s = await seed();
  assert.strictEqual((await s.call('GET', `/?category=${s.fashion.id}`)).body.total, 2);
  assert.strictEqual((await s.call('GET', `/?category=${s.men.id}`)).body.total, 2);
  assert.strictEqual((await s.call('GET', `/?category=${s.tech.id}`)).body.total, 2);
  s.close();
});

test('price range, in stock only, and sorting', async () => {
  const s = await seed();
  assert.deepStrictEqual(names(await s.call('GET', '/?minPrice=300&maxPrice=2000&sort=price_asc')), ['Blue Shirt', 'Black Jeans']);
  assert.deepStrictEqual(names(await s.call('GET', '/?sort=price_desc')).slice(0, 2), ['Phone X', 'Black Jeans']);
  assert.ok(!names(await s.call('GET', '/?inStock=true')).includes('Phone X'));
  const phone = (await s.call('GET', '/?q=phone')).body.products[0];
  assert.strictEqual(phone.inStock, false);
  s.close();
});

test('bad filters give 400, pagination works and limit is capped', async () => {
  const s = await seed();
  assert.strictEqual((await s.call('GET', '/?minPrice=abc')).body.error.code, 'INVALID_FILTER');
  assert.strictEqual((await s.call('GET', '/?sort=magic')).body.error.code, 'INVALID_SORT');
  const p1 = await s.call('GET', '/?limit=3&page=1&sort=price_asc');
  const p2 = await s.call('GET', '/?limit=3&page=2&sort=price_asc');
  assert.strictEqual(p1.body.total, 4);
  assert.strictEqual(p1.body.products.length, 3);
  assert.strictEqual(p2.body.products.length, 1);
  assert.strictEqual((await s.call('GET', '/?limit=9999')).body.limit, 50);
  s.close();
});

test('rating filter and sort use reviews; related and trending work', async () => {
  const s = await seed();
  await s.call('POST', `/${s.shirt.id}/reviews`, { token: s.tokens.customer, body: { rating: 5, comment: 'Great' } });
  await s.call('POST', `/${s.jeans.id}/reviews`, { token: s.tokens.customer, body: { rating: 2 } });
  assert.deepStrictEqual(names(await s.call('GET', '/?minRating=4')), ['Blue Shirt']);
  assert.strictEqual(names(await s.call('GET', '/?sort=rating')).at(0), 'Blue Shirt');
  const rel = await s.call('GET', `/${s.shirt.id}/related`);
  assert.deepStrictEqual(rel.body.products.map((p) => p.name), ['Black Jeans']);
  const tr = await s.call('GET', '/trending');
  assert.strictEqual(tr.body.products[0].name, 'Blue Shirt');
  s.close();
});

test('the routes /categories, /trending, /wishlist are not mistaken for product ids', async () => {
  const s = await seed();
  assert.strictEqual((await s.call('GET', '/categories')).body.categories.length, 3);
  assert.ok(Array.isArray((await s.call('GET', '/trending')).body.products));
  assert.strictEqual((await s.call('GET', '/nope-id')).status, 404);
  s.close();
});
