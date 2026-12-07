'use strict';
const { createApp } = require('../src/app');
const { createOrderService } = require('../src/orderService');
const { createMemoryStore } = require('../src/store');
const { signToken } = require('../src/jwt');
const { HttpError } = require('../src/errors');

const SECRET = 'test-secret-at-least-16-chars';
const KEY = 'internal-key-for-tests';

// A tiny pretend Product service with the same rules: reserve is all-or-nothing.
function fakeProducts(list) {
  const db = new Map(list.map((p) => [p.id, JSON.parse(JSON.stringify(p))]));
  const find = (productId, variantId) => {
    const p = db.get(productId);
    if (!p) throw new HttpError(404, 'NOT_FOUND', 'Product not found');
    const v = variantId ? p.variants.find((x) => x.id === variantId) : null;
    return { p, v };
  };
  return {
    db,
    getProduct: async (id) => { const { p } = find(id); const copy = JSON.parse(JSON.stringify(p)); copy.stock = p.variants.length ? p.variants.reduce((t, v) => t + v.stock, 0) : p.stock; return copy; },
    reserve: async (items) => {
      for (const i of items) { const { p, v } = find(i.productId, i.variantId); if ((v ? v.stock : p.stock) < i.qty) throw new HttpError(409, 'OUT_OF_STOCK', 'Not enough stock'); }
      for (const i of items) { const { p, v } = find(i.productId, i.variantId); if (v) v.stock -= i.qty; else p.stock -= i.qty; }
    },
    release: async (items) => { for (const i of items) { const { p, v } = find(i.productId, i.variantId); if (v) v.stock += i.qty; else p.stock += i.qty; } },
  };
}

const CATALOGUE = [
  { id: 'shirt', name: 'Shirt', price: 500, sellerId: 'seller-1', images: [], stock: 0, variants: [{ id: 'shirt-m', size: 'M', stock: 5 }, { id: 'shirt-l', size: 'L', stock: 1 }] },
  { id: 'pan', name: 'Pan', price: 300, sellerId: 'seller-2', images: [], stock: 10, variants: [] },
  { id: 'gold', name: 'Gold Watch', price: 5000, sellerId: 'seller-1', images: [], stock: 3, variants: [] },
];
const ADDRESS = { line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };

async function startApp() {
  const products = fakeProducts(CATALOGUE);
  const orderService = createOrderService({ store: createMemoryStore(), products });
  const server = createApp({ orderService, jwtSecret: SECRET, internalKey: KEY });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const t = (sub, role) => signToken({ sub, role }, SECRET, 3600);
  const tokens = { admin: t('admin-1', 'admin'), seller: t('seller-1', 'seller'), seller2: t('seller-2', 'seller'), customer: t('cust-1', 'customer'), customer2: t('cust-2', 'customer'), support: t('sup-1', 'support') };
  async function call(method, path, { body, token, headers } = {}) {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  const add = (token, productId, qty = 1, variantId) => call('POST', '/cart/items', { token, body: { productId, qty, variantId } });
  const place = (token = tokens.customer) => call('POST', '/', { token, body: { shippingAddress: ADDRESS } });
  const pay = (id) => call('POST', `/internal/orders/${id}/paid`, { headers: { 'x-internal-key': KEY }, body: { paymentId: 'pay_1' } });
  return { call, tokens, products, add, place, pay, ADDRESS, KEY, orderService, close: () => server.close() };
}
module.exports = { startApp };
