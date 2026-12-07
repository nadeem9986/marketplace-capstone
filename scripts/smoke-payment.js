'use strict';
// Tries the whole payment path in practice mode: order, pay, invoice, webhook, cancel, refund.
// Start the system first: npm run dev      Run:  node scripts/smoke-payment.js
const crypto = require('node:crypto');
const root = process.env.BASE || 'http://localhost:8080/api';

async function call(path, { method = 'GET', body, token, raw, headers = {} } = {}) {
  const res = await fetch(root + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: raw !== undefined ? raw : body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : extra}`); if (!ok) failed++; };
const login = async (email) => (await call('/users/login', { method: 'POST', body: { email, password: 'Demo@12345' } })).body.token;

(async () => {
  const customer = await login('customer@demo.local');
  const admin = await login('admin@demo.local');
  const address = { line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };
  const health = await call('/payments/health');
  check('payment service is up through the gateway', health.status === 200, JSON.stringify(health));
  const practice = health.body && health.body.mode === 'mock';

  async function newOrder() {
    const bottle = (await call('/products?q=bottle')).body.products[0];
    await call('/orders/cart', { method: 'DELETE', token: customer });
    await call('/orders/cart/items', { method: 'POST', token: customer, body: { productId: bottle.id, qty: 1 } });
    return (await call('/orders', { method: 'POST', token: customer, body: { shippingAddress: address } })).body.order;
  }
  const o = await newOrder();
  check('order placed', !!o && o.paymentStatus === 'unpaid');
  let r = await call('/payments/create', { method: 'POST', token: customer, body: { orderId: o.id } });
  check('payment started for exact total', r.status === 200 && r.body.amountPaise === Math.round(o.total * 100), JSON.stringify(r));
  const bad = await call('/payments/verify', { method: 'POST', token: customer, body: { orderId: o.id, razorpay_order_id: r.body.razorpayOrderId, razorpay_payment_id: 'pay_fake', razorpay_signature: 'nope' } });
  check('wrong signature rejected', bad.status === 400, JSON.stringify(bad));
  if (practice) {
    r = await call('/payments/mock-pay', { method: 'POST', token: customer, body: { orderId: o.id } });
    check('practice payment succeeds', r.status === 200 && r.body.status === 'paid', JSON.stringify(r));
    const after = (await call(`/orders/${o.id}`, { token: customer })).body.order;
    check('order is now paid and confirmed', after.paymentStatus === 'paid' && after.items[0].status === 'confirmed', JSON.stringify(after.paymentStatus));
    const inv = await call(`/payments/invoice/${o.id}`, { token: customer });
    check('invoice made with the right total', inv.status === 200 && inv.body.invoice.total === o.total, JSON.stringify(inv));
    const hook = await call('/payments/webhook', { method: 'POST', raw: '{"event":"x"}', headers: { 'x-razorpay-signature': 'bad' } });
    check('webhook with bad signature refused', hook.status === 403, JSON.stringify(hook));
    check('customer cannot refund', (await call('/payments/refund', { method: 'POST', token: customer, body: { orderId: o.id } })).status === 403);
    await call(`/orders/${o.id}/cancel`, { method: 'POST', token: customer });
    const ref = await call('/payments/refund', { method: 'POST', token: admin, body: { orderId: o.id, reason: 'Smoke test' } });
    check('admin refund works', ref.status === 201 && ref.body.refund.amount === o.total, JSON.stringify(ref));
    const fin = (await call(`/orders/${o.id}`, { token: customer })).body.order;
    check('order shows refunded', fin.refundStatus === 'refunded', fin.refundStatus);
  } else {
    console.log('Razorpay test mode is on: finish this payment in the web page (npm run web), then check the invoice.');
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll payment checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('Could not reach the system. Is `npm run dev` running?', e.message); process.exit(1); });
