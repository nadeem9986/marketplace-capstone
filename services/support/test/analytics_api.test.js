'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app');
const { createSupportService } = require('../src/supportService');
const { signToken } = require('../src/jwt');

const SECRET = 'test-secret-at-least-16-chars';
const sources = {
  orders: async () => [{ id: '1', customerId: 'c1', status: 'delivered', paymentStatus: 'paid', createdAt: new Date().toISOString(), total: 500, items: [{ productId: 'p1', name: 'Pan', price: 500, qty: 1, sellerId: 's1', status: 'delivered' }] }],
  users: async (auth) => { if (!auth) throw new Error('admin token must be passed along'); return [{ id: 'c1', name: 'Asha', role: 'customer', createdAt: new Date().toISOString() }]; },
  products: async () => [{ id: 'p1', name: 'Pan', stock: 1, categoryId: 'k', sellerId: 's1' }],
  categories: async () => [{ id: 'k', name: 'Kitchen' }],
  settings: async () => ({ commissionPercent: 10 }),
};

async function start(withSources = sources) {
  const server = createApp({ supportService: createSupportService(), jwtSecret: SECRET, sources: withSources });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const tok = (sub, role) => signToken({ sub, role }, SECRET, 60);
  const get = async (path, token) => { const r = await fetch(base + path, { headers: token ? { authorization: `Bearer ${token}` } : {} }); return { status: r.status, body: await r.json() }; };
  return { get, tok, close: () => { server.closeAllConnections(); server.close(); } };
}

test('admin gets the full report', async () => {
  const app = await start();
  const r = await app.get('/analytics/report', app.tok('a1', 'admin'));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.report.sales.totalRevenue, 500);
  assert.strictEqual(r.body.report.sales.platformCommission, 50);
  assert.strictEqual(r.body.report.products.lowStock[0].id, 'p1');
  assert.strictEqual(r.body.report.customers.totalUsers, 1);
  app.close();
});

test('report is admin only', async () => {
  const app = await start();
  assert.strictEqual((await app.get('/analytics/report')).status, 401);
  assert.strictEqual((await app.get('/analytics/report', app.tok('c1', 'customer'))).status, 403);
  assert.strictEqual((await app.get('/analytics/report', app.tok('s1', 'seller'))).status, 403);
  app.close();
});

test('a seller sees only their own numbers; others cannot use the route', async () => {
  const app = await start();
  const mine = await app.get('/analytics/seller', app.tok('s1', 'seller'));
  assert.strictEqual(mine.body.summary.revenue, 500);
  const other = await app.get('/analytics/seller', app.tok('s9', 'seller'));
  assert.strictEqual(other.body.summary.revenue, 0);
  assert.strictEqual((await app.get('/analytics/seller', app.tok('a1', 'admin'))).status, 403);
  app.close();
});

test('a failing source gives a clear error, not a crash', async () => {
  const { HttpError } = require('../src/errors');
  const app = await start({ ...sources, orders: async () => { throw new HttpError(503, 'SERVICE_DOWN', 'down'); } });
  const r = await app.get('/analytics/report', app.tok('a1', 'admin'));
  assert.strictEqual(r.status, 503);
  app.close();
});

test('a source that accepts the connection and never answers fails the report instead of hanging it', async () => {
  const http = require('node:http');
  const { createSources } = require('../src/sources');
  // A server that takes the request and never replies: the shape of a hung upstream.
  const silent = http.createServer(() => {});
  await new Promise((r) => silent.listen(0, r));
  const base = `http://127.0.0.1:${silent.address().port}`;
  const hung = createSources({ orderUrl: base, userUrl: base, productUrl: base, internalKey: 'k', timeoutMs: 200 });
  const app = await start({ ...hung });
  const t0 = Date.now();
  const r = await app.get('/analytics/report', app.tok('a1', 'admin'));
  const took = Date.now() - t0;
  assert.strictEqual(r.status, 503);
  assert.strictEqual(r.body.error.code, 'SERVICE_DOWN');
  assert.ok(took < 5000, `the report took ${took}ms; it should give up at the timeout`);
  silent.closeAllConnections(); silent.close();
  app.close();
});
