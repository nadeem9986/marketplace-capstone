'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApi, ApiError } = require('../src/api');

function memoryStorage() { const m = new Map(); return { getItem: async (k) => m.get(k) || null, setItem: async (k, v) => { m.set(k, v); }, removeItem: async (k) => { m.delete(k); }, m }; }
function fakeFetch(routes) {
  const calls = [];
  const f = async (url, opts) => {
    calls.push({ url, ...opts });
    const key = `${opts.method} ${url.replace('http://x/api', '').split('?')[0]}`;
    const h = routes[key];
    if (!h) return { ok: false, status: 404, json: async () => ({ error: { code: 'NOT_FOUND', message: `no route ${key}` } }) };
    const [status, body] = h(opts);
    return { ok: status < 400, status, json: async () => body };
  };
  f.calls = calls; return f;
}

test('login saves the token and later calls send it', async () => {
  const storage = memoryStorage();
  const f = fakeFetch({ 'POST /users/login': () => [200, { token: 'tok', user: { id: 'u1' } }], 'GET /orders': () => [200, { orders: [] }] });
  const api = createApi({ baseUrl: 'http://x/', storage, fetchImpl: f });
  assert.deepStrictEqual(await api.login('a@b.co', 'pw'), { id: 'u1' });
  assert.strictEqual(storage.m.get('token'), 'tok');
  await api.orders();
  assert.strictEqual(f.calls[1].headers.authorization, 'Bearer tok');
  assert.strictEqual(f.calls[0].headers.authorization, undefined); // login itself is anonymous
});

test('a 401 clears the saved token', async () => {
  const storage = memoryStorage(); await storage.setItem('token', 'old');
  const f = fakeFetch({ 'GET /users/me': () => [401, { error: { code: 'UNAUTHORIZED', message: 'Login required' } }] });
  const api = createApi({ baseUrl: 'http://x', storage, fetchImpl: f });
  assert.strictEqual(await api.restore(), null);
  assert.strictEqual(storage.m.has('token'), false);
});

test('errors carry status, code and message; network failure has a helpful message', async () => {
  const f = fakeFetch({ 'POST /orders': () => [409, { error: { code: 'OUT_OF_STOCK', message: 'Not enough stock' } }] });
  const api = createApi({ baseUrl: 'http://x', storage: memoryStorage(), fetchImpl: f });
  await assert.rejects(() => api.placeOrder({}), (e) => e instanceof ApiError && e.status === 409 && e.code === 'OUT_OF_STOCK');
  const down = createApi({ baseUrl: 'http://x', storage: memoryStorage(), fetchImpl: async () => { throw new Error('boom'); } });
  await assert.rejects(() => down.products(), (e) => e.status === 0 && /config\.js/.test(e.message));
});

test('product search builds the query string and skips empty values', async () => {
  const f = fakeFetch({ 'GET /products': () => [200, { products: [], total: 0 }] });
  const api = createApi({ baseUrl: 'http://x', storage: memoryStorage(), fetchImpl: f });
  await api.products({ q: 'shirt', category: '', sort: 'price_asc' });
  assert.strictEqual(f.calls[0].url, 'http://x/api/products?q=shirt&sort=price_asc');
});

test('return request, practice payment and dispute use the right routes and bodies', async () => {
  const seen = {};
  const f = fakeFetch({
    'POST /orders/o1/returns': (o) => { seen.ret = JSON.parse(o.body); return [201, { return: {} }]; },
    'POST /payments/create': () => [200, {}],
    'POST /payments/mock-pay': (o) => { seen.pay = JSON.parse(o.body); return [200, { status: 'paid' }]; },
    'POST /support/tickets': (o) => { seen.tk = JSON.parse(o.body); return [201, { ticket: {} }]; },
  });
  const api = createApi({ baseUrl: 'http://x', storage: memoryStorage(), fetchImpl: f });
  await api.requestReturn('o1', ['i1'], 'Arrived damaged', ['https://x.test/a.jpg']);
  assert.deepStrictEqual(seen.ret, { itemIds: ['i1'], reason: 'Arrived damaged', images: ['https://x.test/a.jpg'] });
  assert.strictEqual((await api.payPractice('o1')).status, 'paid');
  assert.deepStrictEqual(seen.pay, { orderId: 'o1' });
  await api.openTicket('Late', 'Where is it?', 'o1', 'dispute');
  assert.strictEqual(seen.tk.type, 'dispute');
});
