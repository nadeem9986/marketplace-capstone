'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

async function loggedIn() {
  const app = await startApp();
  await app.call('POST', '/register', { body: { name: 'Asha Rao', email: 'asha@example.com', password: 'Passw0rd!' } });
  const { body } = await app.call('POST', '/login', { body: { email: 'asha@example.com', password: 'Passw0rd!' } });
  return { ...app, token: body.token };
}

test('update profile name, phone and preferences', async () => {
  const { call, token, close } = await loggedIn();
  const r = await call('PUT', '/me', { token, body: { name: 'Asha R', phone: '9876543210', preferences: { theme: 'dark' } } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.user.name, 'Asha R');
  assert.deepStrictEqual(r.body.user.preferences, { theme: 'dark' });
  assert.strictEqual((await call('PUT', '/me', { token, body: { name: 'A' } })).status, 400);
  close();
});

test('profile update cannot change role, status or email', async () => {
  const { call, token, close } = await loggedIn();
  const r = await call('PUT', '/me', { token, body: { role: 'admin', status: 'active', email: 'evil@example.com' } });
  assert.strictEqual(r.body.user.role, 'customer');
  assert.strictEqual(r.body.user.email, 'asha@example.com');
  close();
});

test('addresses: the same address saved twice is one address', async () => {
  const { call, token, close } = await loggedIn();
  try {
    const addr = { label: 'Home', line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };
    const first = await call('POST', '/me/addresses', { token, body: addr });
    // A double tap on Save, and the same address typed with different spacing and case.
    const second = await call('POST', '/me/addresses', { token, body: addr });
    const third = await call('POST', '/me/addresses', { token, body: { ...addr, line1: '  12 mg road ' } });
    assert.strictEqual(second.body.address.id, first.body.address.id);
    assert.strictEqual(third.body.address.id, first.body.address.id);
    assert.strictEqual((await call('GET', '/me', { token })).body.user.addresses.length, 1);
    // A genuinely different address still adds.
    const other = await call('POST', '/me/addresses', { token, body: { ...addr, line1: '14 MG Road', label: 'Office' } });
    assert.notStrictEqual(other.body.address.id, first.body.address.id);
    assert.strictEqual((await call('GET', '/me', { token })).body.user.addresses.length, 2);
    } finally {
      close();
    }
  });

test('addresses: add, list in /me, validate, delete', async () => {
  const { call, token, close } = await loggedIn();
  const addr = { label: 'Home', line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };
  const added = await call('POST', '/me/addresses', { token, body: addr });
  assert.strictEqual(added.status, 201);
  assert.ok(added.body.address.id);
  assert.strictEqual((await call('GET', '/me', { token })).body.user.addresses.length, 1);
  assert.strictEqual((await call('POST', '/me/addresses', { token, body: { ...addr, pincode: '12' } })).status, 400);
  assert.strictEqual((await call('POST', '/me/addresses', { token, body: { line1: 'x' } })).status, 400);
  assert.strictEqual((await call('DELETE', `/me/addresses/${added.body.address.id}`, { token })).status, 204);
  assert.strictEqual((await call('DELETE', `/me/addresses/${added.body.address.id}`, { token })).status, 404);
  assert.strictEqual((await call('GET', '/me', { token })).body.user.addresses.length, 0);
  close();
});
