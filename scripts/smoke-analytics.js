'use strict';
// Tries analytics and admin functions through the gateway. Start the system first: npm run dev
// Run:  node scripts/smoke-analytics.js
const root = process.env.BASE || 'http://localhost:8080/api';
async function call(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(root + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : extra}`); if (!ok) failed++; };
const login = async (email) => (await call('/users/login', { method: 'POST', body: { email, password: 'Demo@12345' } })).body.token;

(async () => {
  const customer = await login('customer@demo.local');
  const seller = await login('seller@demo.local');
  const admin = await login('admin@demo.local');
  // make one paid order so there is something to report
  const bottle = (await call('/products?q=bottle')).body.products[0];
  await call('/orders/cart', { method: 'DELETE', token: customer });
  await call('/orders/cart/items', { method: 'POST', token: customer, body: { productId: bottle.id, qty: 1 } });
  const o = (await call('/orders', { method: 'POST', token: customer, body: { shippingAddress: { line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' } } })).body.order;
  await call('/payments/create', { method: 'POST', token: customer, body: { orderId: o.id } });
  const paid = await call('/payments/mock-pay', { method: 'POST', token: customer, body: { orderId: o.id } });
  check('test order paid', paid.status === 200, JSON.stringify(paid));

  let r = await call('/support/analytics/report', { token: admin });
  check('admin report loads', r.status === 200 && r.body.report.sales.totalRevenue >= o.total, JSON.stringify(r).slice(0, 200));
  const rep = r.body.report;
  check('report has orders, sellers, products and customers', !!(rep.orders && rep.sellers.length && rep.products && rep.customers.totalUsers >= 4));
  check('today is in the daily chart', rep.sales.byDay.at(-1).revenue >= o.total);
  check('customer cannot see the report', (await call('/support/analytics/report', { token: customer })).status === 403);
  r = await call('/support/analytics/seller', { token: seller });
  check('seller sees own numbers', r.status === 200 && r.body.summary.revenue > 0, JSON.stringify(r).slice(0, 200));
  check('internal order list is hidden from outside', (await call('/orders/internal/orders', { token: admin })).status === 404);

  const settings = (await call('/orders/settings')).body.settings;
  r = await call('/orders/settings', { method: 'PUT', token: admin, body: { ...settings, commissionPercent: 12 } });
  check('admin changes commission', r.status === 200 && r.body.settings.commissionPercent === 12, JSON.stringify(r));
  r = await call('/support/analytics/report', { token: admin });
  check('report uses the new commission', r.body.report.sales.commissionPercent === 12);
  await call('/orders/settings', { method: 'PUT', token: admin, body: settings });
  check('customer cannot change settings', (await call('/orders/settings', { method: 'PUT', token: customer, body: settings })).status === 403);
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll analytics checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('Could not reach the system. Is `npm run dev` running?', e.message); process.exit(1); });
