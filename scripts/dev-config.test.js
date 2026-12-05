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
  assert.strictEqual(kids['product-service'].env.SEED_DEMO, undefined);
});

test('only the user service gets demo seeding, and GATEWAY_PORT changes the gateway only', () => {
  const kids = byLabel(buildChildren({ GATEWAY_PORT: '9000' }));
  assert.strictEqual(kids['gateway'].env.PORT, '9000');
  assert.strictEqual(kids['user-service'].env.PORT, '3001');
});

test('unrelated settings like PATH still pass through', () => {
  const kids = byLabel(buildChildren({ PATH: '/bin' }));
  assert.strictEqual(kids['gateway'].env.PATH, '/bin');
});
