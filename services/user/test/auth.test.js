'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

const good = { name: 'Asha Rao', email: 'asha@example.com', password: 'Passw0rd!' };

test('register a customer: 201, active, no password in response', async () => {
  const { call, close } = await startApp();
  const r = await call('POST', '/register', { body: good });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.body.user.role, 'customer');
  assert.strictEqual(r.body.user.status, 'active');
  assert.ok(!JSON.stringify(r.body).includes('passwordHash'));
  assert.ok(!JSON.stringify(r.body).includes('Passw0rd!'));
  close();
});

test('register validation: bad email, short password, short name, bad role', async () => {
  const { call, close } = await startApp();
  assert.strictEqual((await call('POST', '/register', { body: { ...good, email: 'nope' } })).body.error.code, 'INVALID_EMAIL');
  assert.strictEqual((await call('POST', '/register', { body: { ...good, password: 'short' } })).body.error.code, 'WEAK_PASSWORD');
  assert.strictEqual((await call('POST', '/register', { body: { ...good, name: 'A' } })).body.error.code, 'INVALID_NAME');
  const admin = await call('POST', '/register', { body: { ...good, role: 'admin' } });
  assert.strictEqual(admin.status, 400);
  assert.strictEqual(admin.body.error.code, 'INVALID_ROLE');
  close();
});

test('a body that is JSON but not an object is refused, not crashed', async () => {
  const { call, close } = await startApp();
  for (const raw of ['null', '"just a string"', '42', '[]']) {
    const r = await call('POST', '/register', { raw });
    assert.strictEqual(r.status, 400, `${raw} should be a 400`);
    assert.strictEqual(r.body.error.code, 'INVALID_BODY', `${raw} should say INVALID_BODY`);
  }
  close();
});

test('register validation: a name longer than 80 characters is refused', async () => {
  const { call, close } = await startApp();
  assert.strictEqual((await call('POST', '/register', { body: { ...good, name: 'n'.repeat(81) } })).body.error.code, 'INVALID_NAME');
  assert.strictEqual((await call('POST', '/register', { body: { ...good, name: 'n'.repeat(5000) } })).body.error.code, 'INVALID_NAME');
  const ok = await call('POST', '/register', { body: { ...good, name: 'n'.repeat(80), email: 'eighty@example.com' } });
  assert.strictEqual(ok.status, 201);
  close();
});

test('duplicate email (any letter case) gives 409', async () => {
  const { call, close } = await startApp();
  await call('POST', '/register', { body: good });
  const r = await call('POST', '/register', { body: { ...good, email: 'ASHA@example.com' } });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.body.error.code, 'EMAIL_TAKEN');
  close();
});

test('invalid JSON body gives 400', async () => {
  const { server, close } = await startApp();
  const res = await fetch(`http://127.0.0.1:${server.address().port}/register`, { method: 'POST', body: '{oops' });
  assert.strictEqual(res.status, 400);
  assert.strictEqual((await res.json()).error.code, 'INVALID_JSON');
  close();
});

test('login: right password returns token, wrong password and unknown email give the same 401', async () => {
  const { call, close } = await startApp();
  await call('POST', '/register', { body: good });
  const ok = await call('POST', '/login', { body: { email: good.email, password: good.password } });
  assert.strictEqual(ok.status, 200);
  assert.ok(ok.body.token.split('.').length === 3);
  const wrong = await call('POST', '/login', { body: { email: good.email, password: 'Wrong@1234' } });
  const unknown = await call('POST', '/login', { body: { email: 'who@example.com', password: 'Wrong@1234' } });
  assert.strictEqual(wrong.status, 401);
  assert.deepStrictEqual(wrong.body, unknown.body);
  close();
});

test('login is rate limited after too many attempts', async () => {
  const { call, close } = await startApp({ loginLimit: { max: 3, windowMs: 60000 } });
  for (let i = 0; i < 3; i++) await call('POST', '/login', { body: { email: 'a@b.co', password: 'x' } });
  const r = await call('POST', '/login', { body: { email: 'a@b.co', password: 'x' } });
  assert.strictEqual(r.status, 429);
  close();
});

test('protected routes: no token and bad token give 401; good token gives /me', async () => {
  const { call, close } = await startApp();
  await call('POST', '/register', { body: good });
  const { body: { token } } = await call('POST', '/login', { body: { email: good.email, password: good.password } });
  assert.strictEqual((await call('GET', '/me')).status, 401);
  assert.strictEqual((await call('GET', '/me', { token: 'garbage' })).status, 401);
  const me = await call('GET', '/me', { token });
  assert.strictEqual(me.status, 200);
  assert.strictEqual(me.body.user.email, good.email);
  const v = await call('GET', '/verify', { token });
  assert.strictEqual(v.body.role, 'customer');
  close();
});

test('expired token is rejected', async () => {
  const { call, close } = await startApp({ tokenSeconds: -5 });
  await call('POST', '/register', { body: good });
  const { body: { token } } = await call('POST', '/login', { body: { email: good.email, password: good.password } });
  assert.strictEqual((await call('GET', '/me', { token })).status, 401);
  close();
});

test('unknown route 404 and wrong method 405 use the standard error format', async () => {
  const { call, close } = await startApp();
  const a = await call('GET', '/nope');
  assert.strictEqual(a.status, 404);
  assert.strictEqual(a.body.error.code, 'NOT_FOUND');
  assert.strictEqual((await call('GET', '/login')).status, 405);
  close();
});
