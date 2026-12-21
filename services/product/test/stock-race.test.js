'use strict';
// The Product service says stock changes run one at a time, so two buyers cannot both
// take the last item. These tests hit the reserve endpoint with many requests at once
// and check that the promise holds: the count of successes never exceeds the stock that
// was there, and the stock never goes negative.
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

async function setup(stock) {
  const app = await startApp();
  const cat = await app.makeCategory('Fashion');
  const product = await app.makeProduct(app.tokens.seller, cat.id, { stock });
  return { ...app, product, h: { 'x-internal-key': app.KEY } };
}

test('twenty buyers at once cannot take more than the stock that exists', async () => {
  const { call, product, h, close } = await setup(5);
  const attempts = Array.from({ length: 20 }, () =>
    call('POST', '/internal/stock/reserve', { headers: h, body: { items: [{ productId: product.id, qty: 1 }] } }));

  const results = await Promise.all(attempts);
  const ok = results.filter((r) => r.status === 200).length;
  const out = results.filter((r) => r.status === 409).length;

  assert.strictEqual(ok, 5, `exactly the 5 units in stock should be reserved, got ${ok}`);
  assert.strictEqual(out, 15, `the other 15 attempts should be refused as out of stock, got ${out}`);
  assert.strictEqual((await call('GET', `/${product.id}`)).body.product.stock, 0, 'stock should end at zero, never below');
  close();
});

test('a refused multi-line reservation leaves every line alone', async () => {
  const { call, product, h, close } = await setup(1);

  // One line the service can satisfy and one it cannot: nothing may be taken from either.
  const missing = 'no-such-product';
  const r = await call('POST', '/internal/stock/reserve', {
    headers: h,
    body: { items: [{ productId: product.id, qty: 1 }, { productId: missing, qty: 1 }] },
  });
  assert.strictEqual(r.status, 404, 'the missing product should refuse the whole reservation');
  assert.strictEqual((await call('GET', `/${product.id}`)).body.product.stock, 1, 'the line that could be satisfied must be untouched');
  close();
});

test('reserve and release interleaved keep the total consistent', async () => {
  const { call, product, h, close } = await setup(3);
  const work = [];
  for (let i = 0; i < 10; i += 1) {
    work.push(call('POST', '/internal/stock/reserve', { headers: h, body: { items: [{ productId: product.id, qty: 1 }] } }));
    work.push(call('POST', '/internal/stock/release', { headers: h, body: { items: [{ productId: product.id, qty: 1 }] } }));
  }
  await Promise.all(work);

  const stock = (await call('GET', `/${product.id}`)).body.product.stock;
  assert.ok(stock >= 0 && stock <= 3, `stock must stay between 0 and 3, ended at ${stock}`);
  close();
});
