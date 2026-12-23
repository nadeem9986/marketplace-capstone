'use strict';
const { createApp } = require('../src/app');
const { createProductService } = require('../src/productService');
const { createMemoryStore } = require('../src/store');
const { signToken } = require('../src/jwt');

const SECRET = 'test-secret-at-least-16-chars';
const KEY = 'internal-key-for-tests';

async function startApp({ purchases } = {}) {
  const productService = createProductService({ store: createMemoryStore(), purchases });
  const server = createApp({ productService, jwtSecret: SECRET, internalKey: KEY });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const tokenFor = (sub, role) => signToken({ sub, role }, SECRET, 3600);
  const tokens = { admin: tokenFor('admin-1', 'admin'), seller: tokenFor('seller-1', 'seller'), seller2: tokenFor('seller-2', 'seller'), customer: tokenFor('cust-1', 'customer'), customer2: tokenFor('cust-2', 'customer') };
  async function call(method, path, { body, token, headers } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(headers || {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  async function makeCategory(name, parentId) {
    return (await call('POST', '/categories', { token: tokens.admin, body: { name, parentId } })).body.category;
  }
  async function makeProduct(token, categoryId, extra = {}) {
    const r = await call('POST', '/', { token, body: { name: 'Blue Shirt', description: 'Cotton shirt', price: 499, categoryId, stock: 10, ...extra } });
    return r.body.product;
  }
  return { server, base, call, tokens, makeCategory, makeProduct, KEY, close: () => server.close() };
}

module.exports = { startApp };
