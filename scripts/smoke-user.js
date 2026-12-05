'use strict';
// Tries the whole user flow against a running system (start it with `npm run dev`).
// Run:  node scripts/smoke-user.js        (works on Windows cmd and PowerShell)
const base = process.env.BASE || 'http://localhost:8080/api/users';

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
let failed = 0;
function check(name, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : extra}`);
  if (!ok) failed++;
}

(async () => {
  const stamp = Date.now();
  const email = `smoke${stamp}@example.com`;
  const sellerEmail = `seller${stamp}@example.com`;

  let r = await call('GET', '/health');
  check('user service health through gateway', r.status === 200 && r.body.service === 'user-service', JSON.stringify(r));

  r = await call('POST', '/register', { name: 'Smoke Test', email, password: 'Passw0rd!' });
  check('register customer', r.status === 201, JSON.stringify(r));

  r = await call('POST', '/login', { email, password: 'wrong-password' });
  check('wrong password rejected (401)', r.status === 401);

  r = await call('POST', '/login', { email, password: 'Passw0rd!' });
  check('login returns a token', r.status === 200 && !!r.body.token);
  const token = r.body && r.body.token;

  r = await call('GET', '/me', null, token);
  check('GET /me with token', r.status === 200 && r.body.user.email === email);

  r = await call('GET', '/me');
  check('GET /me without token is 401', r.status === 401);

  r = await call('GET', '/users', null, token);
  check('customer cannot list users (403)', r.status === 403);

  r = await call('POST', '/me/addresses', { line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' }, token);
  check('add address', r.status === 201);

  r = await call('POST', '/register', { name: 'Smoke Seller', email: sellerEmail, password: 'Passw0rd!', role: 'seller' });
  check('register seller (pending)', r.status === 201 && r.body.user.status === 'pending_approval');
  const sellerId = r.body && r.body.user.id;

  r = await call('POST', '/login', { email: sellerEmail, password: 'Passw0rd!' });
  check('pending seller cannot log in (403)', r.status === 403 && r.body.error.code === 'SELLER_PENDING');

  r = await call('POST', '/login', { email: 'admin@demo.local', password: 'Demo@12345' });
  check('demo admin login', r.status === 200, 'Did you start with npm run dev (it seeds demo users)?');
  const admin = r.body && r.body.token;

  r = await call('POST', `/sellers/${sellerId}/approve`, null, admin);
  check('admin approves seller', r.status === 200 && r.body.user.status === 'active');

  r = await call('POST', '/login', { email: sellerEmail, password: 'Passw0rd!' });
  check('seller can log in after approval', r.status === 200 && r.body.user.role === 'seller');

  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('Could not reach the system. Is `npm run dev` running?', e.message);
  process.exit(1);
});
