'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

async function setup() {
  const app = await startApp();
  const mk = async (name, email, role) => {
    await app.call('POST', '/register', { body: { name, email, password: 'Passw0rd!', role } });
  };
  await mk('Cathy Customer', 'c@example.com', 'customer');
  await mk('Sam Seller', 's@example.com', 'seller');
  await app.userService.createInternal({ name: 'Ann Admin', email: 'admin@example.com', password: 'Passw0rd!', role: 'admin' });
  const login = async (email) => (await app.call('POST', '/login', { body: { email, password: 'Passw0rd!' } }));
  const adminToken = (await login('admin@example.com')).body.token;
  const customerToken = (await login('c@example.com')).body.token;
  return { ...app, login, adminToken, customerToken };
}

test('seller cannot log in until admin approves', async () => {
  const { call, login, adminToken, close } = await setup();
  const before = await login('s@example.com');
  assert.strictEqual(before.status, 403);
  assert.strictEqual(before.body.error.code, 'SELLER_PENDING');

  const pending = await call('GET', '/users?status=pending_approval', { token: adminToken });
  assert.strictEqual(pending.body.users.length, 1);
  const sellerId = pending.body.users[0].id;
  const ok = await call('POST', `/sellers/${sellerId}/approve`, { token: adminToken });
  assert.strictEqual(ok.body.user.status, 'active');

  const after = await login('s@example.com');
  assert.strictEqual(after.status, 200);
  assert.strictEqual(after.body.user.role, 'seller');
  // approving twice is a conflict
  assert.strictEqual((await call('POST', `/sellers/${sellerId}/approve`, { token: adminToken })).status, 409);
  close();
});

test('only admin can list users, approve sellers and change status', async () => {
  const { call, customerToken, close } = await setup();
  assert.strictEqual((await call('GET', '/users')).status, 401);
  assert.strictEqual((await call('GET', '/users', { token: customerToken })).status, 403);
  assert.strictEqual((await call('POST', '/sellers/x/approve', { token: customerToken })).status, 403);
  assert.strictEqual((await call('PATCH', '/users/x/status', { token: customerToken, body: { status: 'deactivated' } })).status, 403);
  close();
});

test('admin deactivates a customer: login blocked, reactivation restores it', async () => {
  const { call, login, adminToken, customerToken, close } = await setup();
  const me = await call('GET', '/me', { token: customerToken });
  const id = me.body.user.id;
  const off = await call('PATCH', `/users/${id}/status`, { token: adminToken, body: { status: 'deactivated' } });
  assert.strictEqual(off.body.user.status, 'deactivated');
  const blocked = await login('c@example.com');
  assert.strictEqual(blocked.status, 403);
  assert.strictEqual(blocked.body.error.code, 'ACCOUNT_DEACTIVATED');
  await call('PATCH', `/users/${id}/status`, { token: adminToken, body: { status: 'active' } });
  assert.strictEqual((await login('c@example.com')).status, 200);
  close();
});

test('admin cannot deactivate self; bad status rejected', async () => {
  const { call, adminToken, close } = await setup();
  const me = await call('GET', '/me', { token: adminToken });
  const self = await call('PATCH', `/users/${me.body.user.id}/status`, { token: adminToken, body: { status: 'deactivated' } });
  assert.strictEqual(self.body.error.code, 'CANNOT_CHANGE_SELF');
  const bad = await call('PATCH', '/users/someone/status', { token: adminToken, body: { status: 'banned' } });
  assert.strictEqual(bad.body.error.code, 'INVALID_STATUS');
  close();
});

test('a role in the token cannot be forged: customer token edited to admin is rejected', async () => {
  const { call, customerToken, close } = await setup();
  const [h, , s] = customerToken.split('.');
  const evil = Buffer.from(JSON.stringify({ sub: 'x', role: 'admin', exp: 9999999999 })).toString('base64url');
  assert.strictEqual((await call('GET', '/users', { token: `${h}.${evil}.${s}` })).status, 401);
  close();
});
