'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createProductService } = require('../src/productService');
const { createMemoryStore } = require('../src/store');
const { seedDemo } = require('../src/seed');

test('demo seed makes a browsable catalogue with subcategories, variants and one out-of-stock item', async () => {
  const svc = createProductService({ store: createMemoryStore() });
  const n = await seedDemo(svc);
  const r = await svc.search({ limit: '50' });
  assert.strictEqual(r.total, n);
  assert.ok((await svc.listCategories()).some((c) => c.parentId));
  assert.ok(r.products.some((p) => p.variants && p.variants.length > 1));
  assert.ok(r.products.some((p) => !p.inStock));
  const fashion = (await svc.listCategories()).find((c) => c.name === 'Fashion');
  assert.ok((await svc.search({ category: fashion.id })).total >= 3);
});
