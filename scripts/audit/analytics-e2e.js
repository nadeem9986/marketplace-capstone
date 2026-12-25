'use strict';
// The money numbers, checked against odd orders rather than a clean demo: a paid order, a
// partly refunded one, a fully refunded one, a cancelled one and one never paid.
// Two checks: each case contributes what it should, and the report equals a recomputation from
// the same orders using the rule the code documents.
const API = process.env.AN_API || 'http://127.0.0.1:8090/api';
const PW = 'An@12345';
const stamp = Date.now();
const rows = [];
const check = (name, ok, detail) => { rows.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`); };

async function call(method, path, { token, body } = {}) {
  const r = await fetch(`${API}${path}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
}
const round2 = (n) => Math.round(n * 100) / 100;

(async () => {
  const admin = (await call('POST', '/users/login', { body: { email: 'admin@demo.local', password: 'Demo@12345' } })).body.token;
  const seller = (await call('POST', '/users/login', { body: { email: 'seller@demo.local', password: 'Demo@12345' } })).body.token;
  const email = `an.${stamp}@an.local`;
  await call('POST', '/users/register', { body: { name: 'Analytics', email, password: PW, role: 'customer' } });
  const cust = (await call('POST', '/users/login', { body: { email, password: PW } })).body.token;

  const prods = (await call('GET', '/products?limit=30&inStock=true')).body.products;
  // this script places several orders, so pick an item with room for them: audit runs leave junk
  // products behind with a stock of one or two, and a sold-out pick fails deep inside the run
  const plain = prods.find((p) => (!p.variants || !p.variants.length) && p.price < 900 && (p.stock == null || p.stock >= 10))
    || prods.find((p) => (!p.variants || !p.variants.length) && (p.stock == null || p.stock >= 5))
    || prods[0];
  if (!plain) throw new Error('no product to order; the catalogue is empty');

  async function buy(qty) {
    await call('POST', '/orders/cart/items', { token: cust, body: { productId: plain.id, qty } });
    const o = (await call('POST', '/orders', { token: cust, body: { shippingAddress: { line1: '1 An Rd', city: 'Bengaluru', state: 'KA', pincode: '560001' } } })).body.order;
    return o;
  }
  async function pay(o) { await call('POST', '/payments/create', { token: cust, body: { orderId: o.id } }); await call('POST', '/payments/mock-pay', { token: cust, body: { orderId: o.id } }); }
  async function deliver(o) {
    await call('PUT', `/orders/${o.id}/seller-status`, { token: seller, body: { status: 'shipped' } });
    await call('PUT', `/orders/${o.id}/seller-status`, { token: seller, body: { status: 'delivered' } });
  }
  async function refundAll(o) {
    const items = (await call('GET', `/orders/${o.id}`, { token: cust })).body.order.items;
    const r = await call('POST', `/orders/${o.id}/returns`, { token: cust, body: { items: items.map((i) => ({ itemId: i.id, qty: i.qty })), reason: 'all of it, testing' } });
    const id = r.body && r.body.return && r.body.return.id;
    await call('PUT', `/orders/returns/${id}/seller`, { token: seller, body: { decision: 'approve' } });
    await call('PUT', `/orders/returns/${id}/admin`, { token: admin, body: { decision: 'approve' } });
    // approving is not paying: the money moves when the admin refunds the order
    const refund = await call('POST', '/payments/refund', { token: admin, body: { orderId: o.id, returnId: id, reason: 'testing the report' } });
    return { id, status: refund.status, body: refund.body };
  }

  // 1. a plain paid order that is delivered and kept
  const keep = await buy(1); await pay(keep); await deliver(keep);
  // 2. a paid order with one of two units sent back and refunded
  const partial = await buy(2); await pay(partial); await deliver(partial);
  const pItems = (await call('GET', `/orders/${partial.id}`, { token: cust })).body.order.items;
  const rp = await call('POST', `/orders/${partial.id}/returns`, { token: cust, body: { items: [{ itemId: pItems[0].id, qty: 1 }], reason: 'one of two, testing' } });
  await call('PUT', `/orders/returns/${rp.body.return.id}/seller`, { token: seller, body: { decision: 'approve' } });
  await call('PUT', `/orders/returns/${rp.body.return.id}/admin`, { token: admin, body: { decision: 'approve' } });
  await call('POST', '/payments/refund', { token: admin, body: { orderId: partial.id, returnId: rp.body.return.id, reason: 'one unit back, testing' } });
  // 3. a paid order that is returned in full and refunded
  const full = await buy(1); await pay(full); await deliver(full);
  await refundAll(full);
  // 4. a paid order that is cancelled
  const cancelled = await buy(1); await pay(cancelled);
  await call('POST', `/orders/${cancelled.id}/cancel`, { token: cust });
  // 5. an order that was never paid
  const unpaid = await buy(1);

  // read everything back from the server: the objects returned at creation time are stale
  const fresh = {};
  for (const id of [keep.id, partial.id, full.id, cancelled.id, unpaid.id]) fresh[id] = (await call('GET', `/orders/${id}`, { token: admin })).body.order;
  const all = (await call('GET', '/orders/admin/all', { token: admin })).body.orders;
  const report = (await call('GET', '/support/analytics/report', { token: admin })).body.report;
  console.log(`this run: kept ₹${fresh[keep.id].total}, partial ₹${fresh[partial.id].total} (refunded ₹${fresh[partial.id].refundedAmount || 0}), full ₹${fresh[full.id].total} (refunded ₹${fresh[full.id].refundedAmount || 0}, ${fresh[full.id].refundStatus}), cancelled ${fresh[cancelled.id].status}/${fresh[cancelled.id].paymentStatus}, unpaid ${fresh[unpaid.id].paymentStatus}`);

  // The rule the code documents: paid, not fully refunded, minus what was refunded. Check the
  // report against a recomputation over every order the server has, not just this run's.
  const live = all.filter((o) => o.paymentStatus === 'paid' && o.refundStatus !== 'refunded');
  const expectedRevenue = round2(live.reduce((t, o) => t + Math.max(0, round2(o.total - (o.refundedAmount || 0))), 0));
  check('the report counts exactly the orders that are paid and not fully refunded',
    report.sales.paidOrders === live.length,
    `${report.sales.paidOrders} counted, ${live.length} expected from ${all.length} orders`);
  check('the revenue is the sum of what each of those kept',
    Math.abs(report.sales.totalRevenue - expectedRevenue) < 0.02,
    `report ₹${report.sales.totalRevenue}, recomputed ₹${expectedRevenue}`);

  const partialNow = fresh[partial.id];
  const refunded = partialNow.refundedAmount || 0;
  check('a partial refund is subtracted, not ignored', refunded > 0 && refunded < partialNow.total,
    `order ₹${partialNow.total}, refunded ₹${refunded}, net ₹${round2(partialNow.total - refunded)}`);

  const byDayTotal = round2(report.sales.byDay.reduce((t, d) => t + d.revenue, 0));
  check('the daily rows add up to the total', Math.abs(byDayTotal - report.sales.totalRevenue) < 0.02, `byDay ₹${byDayTotal} vs total ₹${report.sales.totalRevenue}`);
  const aov = report.sales.paidOrders ? round2(report.sales.totalRevenue / report.sales.paidOrders) : 0;
  check('average order value follows from revenue and count', Math.abs(report.sales.averageOrderValue - aov) < 0.02, `₹${report.sales.averageOrderValue} vs ₹${aov}`);

  // A customer who sends every unit back: what does the money say?
  const fullNow = fresh[full.id];
  const goods = round2(fullNow.items.reduce((t, i) => t + i.price * i.qty, 0));
  const back = round2(fullNow.refundedAmount || 0);
  const kept = round2(fullNow.total - back);
  console.log(`\nEVERY UNIT RETURNED: paid ₹${fullNow.total} (goods ₹${goods}, tax+shipping ₹${round2(fullNow.total - goods)}), refunded ₹${back}, kept ₹${kept}, order says "${fullNow.refundStatus}"`);
  check('a full return leaves the order saying what it is', ['refunded', 'partial'].includes(fullNow.refundStatus), `refundStatus "${fullNow.refundStatus}" with ₹${kept} kept`);

  const bad = rows.filter((r) => !r.ok);
  console.log(`\n${rows.length - bad.length}/${rows.length} as expected`);
  if (bad.length) process.exitCode = 1;
})().catch((e) => { console.error('ANALYTICS ERROR', e.message); process.exitCode = 2; });
