'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { buildChildren } = require('./dev-config');

const byLabel = (list) => Object.fromEntries(list.map((c) => [c.label, c]));

test('every child gets its own port, even when the terminal has PORT and SERVICE_NAME set', () => {
  const kids = byLabel(buildChildren({ PORT: '3001', SERVICE_NAME: 'user-service', PATH: 'x' }));
  assert.strictEqual(kids['gateway'].env.PORT, '8080');
  assert.strictEqual(kids['user-service'].env.PORT, '3001');
  assert.strictEqual(kids['product-service'].env.PORT, '3002');
  const ports = Object.values(kids).map((c) => c.env.PORT);
  assert.strictEqual(new Set(ports).size, ports.length, 'ports must be unique');
});

test('every child gets its own SERVICE_NAME', () => {
  const kids = byLabel(buildChildren({ SERVICE_NAME: 'leftover' }));
  for (const [label, c] of Object.entries(kids)) assert.strictEqual(c.env.SERVICE_NAME, label);
});

test('leftover upstream URLs, Mongo and admin settings from the terminal are ignored', () => {
  const kids = byLabel(buildChildren({
    USER_SERVICE_URL: 'http://wrong:1', MONGO_URL: 'mongodb://x', ADMIN_EMAIL: 'a@b.c', NODE_ENV: 'production', SEED_DEMO: 'false',
  }));
  assert.strictEqual(kids['gateway'].env.USER_SERVICE_URL, 'http://localhost:3001');
  assert.strictEqual(kids['user-service'].env.MONGO_URL, undefined);
  assert.strictEqual(kids['user-service'].env.ADMIN_EMAIL, undefined);
  assert.strictEqual(kids['user-service'].env.NODE_ENV, undefined);
  assert.strictEqual(kids['user-service'].env.SEED_DEMO, 'true');
  assert.strictEqual(kids['product-service'].env.SEED_DEMO, 'true');
  assert.strictEqual(kids['order-service'].env.SEED_DEMO, undefined);
});

test('only the user and product services get demo seeding, and GATEWAY_PORT changes the gateway only', () => {
  const kids = byLabel(buildChildren({ GATEWAY_PORT: '9000' }));
  assert.strictEqual(kids['gateway'].env.PORT, '9000');
  assert.strictEqual(kids['user-service'].env.PORT, '3001');
});

test('unrelated settings like PATH still pass through', () => {
  const kids = byLabel(buildChildren({ PATH: '/bin' }));
  assert.strictEqual(kids['gateway'].env.PATH, '/bin');
});

test('user and product services share the same JWT secret in dev, and a leftover one is ignored', () => {
  const kids = byLabel(buildChildren({ JWT_SECRET: 'leftover-secret-from-terminal', INTERNAL_KEY: 'leftover' }));
  assert.ok(kids['user-service'].env.JWT_SECRET.length >= 16);
  assert.strictEqual(kids['user-service'].env.JWT_SECRET, kids['product-service'].env.JWT_SECRET);
  assert.notStrictEqual(kids['product-service'].env.JWT_SECRET, 'leftover-secret-from-terminal');
  assert.ok(kids['product-service'].env.INTERNAL_KEY.length >= 16);
  assert.strictEqual(kids['gateway'].env.JWT_SECRET, undefined);
});

test('the product service runs from services/product', () => {
  const kids = byLabel(buildChildren({}));
  assert.strictEqual(kids['product-service'].dir, 'services/product');
});

test('order service runs from services/order with the shared secret and its own product service address', () => {
  const kids = byLabel(buildChildren({ PRODUCT_SERVICE_URL: 'http://wrong:9' }));
  assert.strictEqual(kids['order-service'].dir, 'services/order');
  assert.strictEqual(kids['order-service'].env.JWT_SECRET, kids['user-service'].env.JWT_SECRET);
  assert.strictEqual(kids['order-service'].env.INTERNAL_KEY, kids['product-service'].env.INTERNAL_KEY);
  assert.strictEqual(kids['order-service'].env.PRODUCT_SERVICE_URL, 'http://localhost:3002');
});

test('DEV_MONGO_URL turns on MongoDB for every service; a stray MONGO_URL does nothing', () => {
  const on = byLabel(buildChildren({ DEV_MONGO_URL: 'mongodb://127.0.0.1:27017' }));
  for (const name of ['user-service', 'product-service', 'order-service', 'payment-service', 'analytics-support-service']) assert.strictEqual(on[name].env.MONGO_URL, 'mongodb://127.0.0.1:27017');
  const off = byLabel(buildChildren({ MONGO_URL: 'mongodb://stray:27017' }));
  assert.strictEqual(off['order-service'].env.MONGO_URL, undefined);
});
