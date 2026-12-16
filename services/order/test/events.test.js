'use strict';
// Live order updates: GET /<orderId>/events streams status changes as Server-Sent Events.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createApp } = require('../src/app');
const { createOrderService } = require('../src/orderService');
const { createMemoryStore } = require('../src/store');
const { signToken } = require('../src/jwt');

const SECRET = 'test-secret-at-least-16-chars';
const KEY = 'internal-key-for-tests';
const T0 = '2026-01-01T00:00:00.000Z';

function seedOrder(store) {
  const order = {
    id: 'ord-1', number: 'ORD-1', customerId: 'cust-1',
    items: [{ id: 'it-1', productId: 'pan', variantId: null, name: 'Pan', variantLabel: '', price: 300, qty: 1, sellerId: 'seller-1', status: 'confirmed' }],
    shippingAddress: { line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
    subtotal: 300, tax: 54, shipping: 50, total: 404, commission: 30,
    paymentStatus: 'paid', status: 'confirmed', createdAt: T0, updatedAt: T0,
    history: [{ at: T0, status: 'confirmed', note: 'Paid' }],
  };
  store.orders.set(order.id, order);
  return order;
}

async function startApp() {
  const store = createMemoryStore();
  seedOrder(store);
  const orderService = createOrderService({ store, products: {} });
  const server = createApp({ orderService, jwtSecret: SECRET, internalKey: KEY });
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const tokens = {
    customer: signToken({ sub: 'cust-1', role: 'customer' }, SECRET, 3600),
    other: signToken({ sub: 'cust-2', role: 'customer' }, SECRET, 3600),
    seller: signToken({ sub: 'seller-1', role: 'seller' }, SECRET, 3600),
  };
  return { base, tokens, orderService, server, close: () => server.close() };
}

// Opens the event stream and collects the events it pushes. `ready` resolves once the
// service has subscribed (it subscribes before it writes the opening comment), so a test
// can change the order without racing the subscription. The token goes in the header,
// never in the URL.
function openStream(base, path, token) {
  const events = [];
  const waiters = [];
  let readyResolve;
  const ready = new Promise((resolve) => { readyResolve = resolve; });
  const req = http.get(base + path, { headers: { authorization: `Bearer ${token}` } }, (res) => {
    readyResolve();
    res.setEncoding('utf8');
    let buffer = '';
    res.on('data', (chunk) => {
      buffer += chunk;
      let split = buffer.indexOf('\n\n');
      while (split !== -1) {
        const block = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        const data = block.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('\n');
        if (data) { events.push(JSON.parse(data)); waiters.splice(0).forEach((fn) => fn()); }
        split = buffer.indexOf('\n\n');
      }
    });
  });
  req.on('error', () => {});
  const next = (count) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${count} event(s), saw ${events.length}`)), 4000);
    const check = () => {
      if (events.length >= count) { clearTimeout(timer); resolve(events); }
      else waiters.push(check);
    };
    check();
  });
  return { events, ready, next, close: () => req.destroy() };
}

async function call(base, method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

test('a status change reaches the customer watching the order', async () => {
  const app = await startApp();
  const stream = openStream(app.base, '/ord-1/events', app.tokens.customer);
  await stream.ready;
  const moved = await call(app.base, 'PUT', '/ord-1/seller-status', { token: app.tokens.seller, body: { status: 'shipped' } });
  assert.strictEqual(moved.body.order.status, 'shipped');
  const events = await stream.next(1);
  assert.strictEqual(events[0].orderId, 'ord-1');
  assert.strictEqual(events[0].status, 'shipped');
  assert.strictEqual(events[0].reason, 'Seller marked items shipped');
  assert.strictEqual(events[0].history.status, 'shipped');
  stream.close();
  app.close();
});

test('the stream refuses no token and another customer, and allows the seller', async () => {
  const app = await startApp();
  const anon = await call(app.base, 'GET', '/ord-1/events');
  assert.strictEqual(anon.status, 401);
  // A token in the query string must not authorize anything: credentials belong in the header.
  const inUrl = await call(app.base, 'GET', `/ord-1/events?token=${encodeURIComponent(app.tokens.customer)}`);
  assert.strictEqual(inUrl.status, 401);
  const stranger = await call(app.base, 'GET', '/ord-1/events', { token: app.tokens.other });
  assert.strictEqual(stranger.status, 404);
  const stream = openStream(app.base, '/ord-1/events', app.tokens.seller);
  await stream.ready;
  await call(app.base, 'PUT', '/ord-1/seller-status', { token: app.tokens.seller, body: { status: 'shipped' } });
  assert.strictEqual((await stream.next(1))[0].status, 'shipped');
  stream.close();
  app.close();
});

test('a closed stream stops the watch and the order keeps working', async () => {
  const app = await startApp();
  const stream = openStream(app.base, '/ord-1/events', app.tokens.customer);
  await stream.ready;
  stream.close();
  await new Promise((resolve) => setTimeout(resolve, 50));
  const moved = await call(app.base, 'PUT', '/ord-1/seller-status', { token: app.tokens.seller, body: { status: 'shipped' } });
  assert.strictEqual(moved.body.order.status, 'shipped');
  const delivered = await call(app.base, 'PUT', '/ord-1/seller-status', { token: app.tokens.seller, body: { status: 'delivered' } });
  assert.strictEqual(delivered.body.order.status, 'delivered');
  assert.strictEqual(stream.events.length, 0);
  app.close();
});
