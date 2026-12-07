'use strict';
// Tries cart, order, payment confirmation, shipping and cancellation. Start the system first: npm run dev
// Run:  node scripts/smoke-order.js     (Windows cmd and PowerShell)
// The "payment received" step calls the order service directly with the local dev key, because Phase 6 (Razorpay) is not needed here.
const root = process.env.BASE || 'http://localhost:8080/api';
const direct = process.env.ORDER_DIRECT || 'http://localhost:3003';
const devKey = process.env.INTERNAL_KEY || 'dev-only-internal-key-1234';

async function call(path, { method = 'GET', body, token, base = root, headers = {} } = {}) {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : extra}`); if (!ok) failed++; };
const login = async (email, password) => (await call('/users/login', { method: 'POST', body: { email, password } })).body.token;

(async () => {
  const customer = await login('customer@demo.local', 'Demo@12345');
  const seller = await login('seller@demo.local', 'Demo@12345');
  check('demo customer logs in', !!customer);
  const address = { line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };

  let r = await call('/products?q=bottle');
  const bottle = r.body.products[0];
  check('demo catalogue has the water bottle', !!bottle, JSON.stringify(r));
  const stock0 = bottle.stock;

  await call('/orders/cart', { method: 'DELETE', token: customer });
  r = await call('/orders/cart/items', { method: 'POST', token: customer, body: { productId: bottle.id, qty: 2 } });
  check('add to cart with totals', r.status === 200 && r.body.summary.subtotal === 1198 && r.body.summary.total > 1198, JSON.stringify(r));

  r = await call('/orders', { method: 'POST', token: customer, body: { shippingAddress: address } });
  check('place order', r.status === 201 && r.body.order.status === 'pending', JSON.stringify(r));
  const order = r.body.order;

  r = await call(`/products/${bottle.id}`);
  check('stock went down by 2', r.body.product.stock === stock0 - 2, JSON.stringify(r.body.product.stock));

  r = await call(`/orders/internal/orders/${order.id}/paid`, { method: 'POST', token: customer, body: {} });
  check('internal payment endpoint is not reachable through the gateway', r.status === 404, JSON.stringify(r));

  r = await call(`/internal/orders/${order.id}/paid`, { method: 'POST', base: direct, headers: { 'x-internal-key': devKey }, body: { paymentId: 'smoke' } });
  check('payment received marks order confirmed', r.status === 200 && r.body.order.status === 'confirmed', JSON.stringify(r));

  r = await call(`/orders/${order.id}/seller-status`, { method: 'PUT', token: customer, body: { status: 'shipped' } });
  check('customer cannot ship an order (403)', r.status === 403);

  r = await call(`/orders/${order.id}/cancel`, { method: 'POST', token: customer });
  check('cancel before shipping works and asks for a refund', r.status === 200 && r.body.order.status === 'cancelled' && r.body.order.refundStatus === 'requested', JSON.stringify(r));

  r = await call(`/products/${bottle.id}`);
  check('stock is back after cancel', r.body.product.stock === stock0, String(r.body.product.stock));

  r = await call('/orders', { token: customer });
  check('order history lists the order', r.body.orders.some((o) => o.id === order.id));

  r = await call('/orders/seller/mine', { token: seller });
  check('seller dashboard endpoint works', r.status === 200, JSON.stringify(r));

  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll order checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('Smoke test crashed. Is `npm run dev` running?', e.message); process.exit(1); });
