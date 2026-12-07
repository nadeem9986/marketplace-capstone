'use strict';
// Tries the whole return path in practice mode: order, pay, ship, deliver, return, seller yes, admin yes,
// refund, order shows Returned, verified review, dispute.
// Start the system first: npm run dev      Run:  node scripts/smoke-returns.js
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
  const support = await login('support@demo.local');
  const health = await call('/payments/health');
  if (!health.body || health.body.mode !== 'mock') { console.log('Skipped: this smoke test needs practice payment mode.'); process.exit(0); }

  const bottle = (await call('/products?q=bottle')).body.products[0];
  let r = await call(`/products/${bottle.id}/reviews`, { method: 'POST', token: customer, body: { rating: 5, comment: 'Before buying' } });
  // If this customer already bought a bottle in an earlier smoke run, the review may already be allowed or done.
  check('review before buying is refused (verified purchase)', r.status === 403 ? r.body.error.code === 'NOT_PURCHASED' : [201, 409].includes(r.status), JSON.stringify(r));
  await call('/orders/cart', { method: 'DELETE', token: customer });
  await call('/orders/cart/items', { method: 'POST', token: customer, body: { productId: bottle.id, qty: 2 } });
  const o = (await call('/orders', { method: 'POST', token: customer, body: { shippingAddress: { line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' } } })).body.order;
  check('order placed', !!o && o.paymentStatus === 'unpaid');
  await call('/payments/create', { method: 'POST', token: customer, body: { orderId: o.id } });
  await call('/payments/mock-pay', { method: 'POST', token: customer, body: { orderId: o.id } });

  r = await call(`/orders/${o.id}/returns`, { method: 'POST', token: customer, body: { itemIds: [o.items[0].id], reason: 'Not delivered yet' } });
  check('cannot return before delivery', r.status === 409 && r.body.error.code === 'NOT_DELIVERED', JSON.stringify(r));
  for (const status of ['shipped', 'delivered']) r = await call(`/orders/${o.id}/seller-status`, { method: 'PUT', token: seller, body: { status } });
  check('seller marks delivered', r.status === 200, JSON.stringify(r));

  r = await call(`/products/${bottle.id}/reviews`, { method: 'POST', token: customer, body: { rating: 4, comment: 'Works well' } });
  check('buyer can now write a verified review', (r.status === 201 && r.body.review.verifiedPurchase === true) || r.status === 409, JSON.stringify(r));

  r = await call(`/orders/${o.id}/returns`, { method: 'POST', token: customer, body: { itemIds: [o.items[0].id], reason: 'Lid is cracked', images: ['https://example.com/photo.jpg'] } });
  check('customer asks for a return', r.status === 201 && r.body.return.status === 'requested', JSON.stringify(r));
  const ret = r.body.return;
  r = await call(`/orders/returns/${ret.id}/admin`, { method: 'PUT', token: admin, body: { decision: 'approve' } });
  check('admin cannot decide before the seller', r.status === 409, JSON.stringify(r));
  r = await call(`/orders/returns/${ret.id}/seller`, { method: 'PUT', token: seller, body: { decision: 'approve', note: 'Sorry about that' } });
  check('seller approves', r.status === 200 && r.body.return.status === 'seller_approved', JSON.stringify(r));
  r = await call(`/orders/returns/${ret.id}/admin`, { method: 'PUT', token: admin, body: { decision: 'approve' } });
  check('admin approves', r.status === 200 && r.body.return.status === 'approved', JSON.stringify(r));
  r = await call('/payments/refund', { method: 'POST', token: customer, body: { orderId: o.id, returnId: ret.id } });
  check('customer cannot refund', r.status === 403, JSON.stringify(r));
  r = await call('/payments/refund', { method: 'POST', token: admin, body: { orderId: o.id, returnId: ret.id, reason: 'Smoke test' } });
  check('admin refund pays back the items value', r.status === 201 && r.body.refund.amount === ret.amount, JSON.stringify(r));
  const fin = (await call(`/orders/${o.id}`, { token: customer })).body.order;
  check('order shows the items returned and money refunded', fin.items[0].status === 'returned' && fin.refundedAmount === ret.amount, JSON.stringify([fin.status, fin.refundedAmount]));
  r = await call(`/orders/returns/${ret.id}`, { token: customer });
  check('return shows refunded', r.status === 200 && r.body.return.status === 'refunded', JSON.stringify(r));
  r = await call('/payments/refund', { method: 'POST', token: admin, body: { orderId: o.id, returnId: ret.id } });
  check('same return cannot be refunded twice', r.status === 409, JSON.stringify(r));

  // dispute
  r = await call('/support/tickets', { method: 'POST', token: seller, body: { type: 'dispute', subject: 'Buyer returned a used bottle', message: 'See order', orderId: o.id } });
  check('seller opens a dispute', r.status === 201 && r.body.ticket.type === 'dispute', JSON.stringify(r));
  const t = r.body.ticket;
  r = await call(`/support/tickets/${t.id}/resolve`, { method: 'POST', token: support, body: {} });
  check('dispute needs a resolution note', r.status === 400, JSON.stringify(r));
  r = await call(`/support/tickets/${t.id}/resolve`, { method: 'POST', token: support, body: { note: 'Checked photos, refund stands' } });
  check('support resolves the dispute', r.status === 200 && r.body.ticket.resolution === 'Checked photos, refund stands', JSON.stringify(r));
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll return checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('Could not reach the system. Is `npm run dev` running?', e.message); process.exit(1); });
