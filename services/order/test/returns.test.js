'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

// A delivered order: 2 x pan (seller-2, 300 each) and 1 x gold watch (seller-1, 5000).
async function delivered(app) {
  await app.add(app.tokens.customer, 'pan', 2);
  await app.add(app.tokens.customer, 'gold', 1);
  const o = (await app.place()).body.order;
  await app.pay(o.id);
  for (const [seller, sub] of [[app.tokens.seller, 'seller-1'], [app.tokens.seller2, 'seller-2']]) {
    await app.call('PUT', `/${o.id}/seller-status`, { token: seller, body: { status: 'shipped' } });
    await app.call('PUT', `/${o.id}/seller-status`, { token: seller, body: { status: 'delivered' } });
  }
  return (await app.call('GET', `/${o.id}`, { token: app.tokens.customer })).body.order;
}
const ask = (app, o, ids, extra = {}) => app.call('POST', `/${o.id}/returns`, { token: app.tokens.customer, body: { itemIds: ids, reason: 'Arrived damaged', ...extra } });
const pan = (o) => o.items.find((i) => i.productId === 'pan');
const gold = (o) => o.items.find((i) => i.productId === 'gold');

test('customer requests a return of delivered items; the amount is the items value plus their tax', async () => {
  const app = await startApp();
  const o = await delivered(app);
  const r = await ask(app, o, [pan(o).id], { images: ['https://example.com/a.jpg'] });
  assert.strictEqual(r.status, 201);
  // 600 of goods plus 18% tax on them: a returned sale reverses its own tax
  assert.strictEqual(r.body.return.amount, 708);
  assert.strictEqual(r.body.return.goodsAmount, 600);
  assert.strictEqual(r.body.return.status, 'requested');
  assert.match(r.body.return.number, /^RET-/);
  app.close();
});

test('rules: reason needed, only delivered items, no double request, own orders only, image links checked', async () => {
  const app = await startApp();
  const o = await delivered(app);
  assert.strictEqual((await app.call('POST', `/${o.id}/returns`, { token: app.tokens.customer, body: { itemIds: [pan(o).id], reason: 'x' } })).status, 400);
  assert.strictEqual((await app.call('POST', `/${o.id}/returns`, { token: app.tokens.customer, body: { itemIds: [], reason: 'Arrived damaged' } })).status, 400);
  assert.strictEqual((await ask(app, o, ['nope'])).status, 400);
  assert.strictEqual((await ask(app, o, [pan(o).id], { images: ['javascript:alert(1)'] })).status, 400);
  assert.strictEqual((await ask(app, o, [pan(o).id])).status, 201);
  assert.strictEqual((await ask(app, o, [pan(o).id])).body.error.code, 'ALREADY_REQUESTED');
  assert.strictEqual((await app.call('POST', `/${o.id}/returns`, { token: app.tokens.customer2, body: { itemIds: [gold(o).id], reason: 'Arrived damaged' } })).status, 404);
  assert.strictEqual((await app.call('POST', `/${o.id}/returns`, { token: app.tokens.seller, body: { itemIds: [gold(o).id], reason: 'Arrived damaged' } })).status, 403);
  // not delivered yet
  await app.add(app.tokens.customer, 'pan', 1);
  const o2 = (await app.place()).body.order; await app.pay(o2.id);
  assert.strictEqual((await ask(app, o2, [o2.items[0].id])).body.error.code, 'NOT_DELIVERED');
  app.close();
});

test('the return window closes after the number of days in the settings', async () => {
  const app = await startApp();
  const o = await delivered(app);
  const stored = await app.orderService.getInternal(o.id);
  for (const i of stored.items) i.deliveredAt = new Date(Date.now() - 8 * 86400000).toISOString(); // 8 days ago, window is 7
  assert.strictEqual((await ask(app, o, [pan(o).id])).body.error.code, 'WINDOW_CLOSED');
  app.close();
});

test('only the seller of the items reviews; admin only after the seller; full happy path to Returned', async () => {
  const app = await startApp();
  const o = await delivered(app);
  const r = (await ask(app, o, [pan(o).id])).body.return;
  const decideAdmin = (body) => app.call('PUT', `/returns/${r.id}/admin`, { token: app.tokens.admin, body });
  assert.strictEqual((await decideAdmin({ decision: 'approve' })).status, 409); // seller has not reviewed
  assert.strictEqual((await app.call('PUT', `/returns/${r.id}/seller`, { token: app.tokens.seller, body: { decision: 'approve' } })).status, 404); // other seller
  const s = await app.call('PUT', `/returns/${r.id}/seller`, { token: app.tokens.seller2, body: { decision: 'approve', note: 'Sorry about that' } });
  assert.strictEqual(s.body.return.status, 'seller_approved');
  assert.strictEqual((await app.call('PUT', `/returns/${r.id}/admin`, { token: app.tokens.customer, body: { decision: 'approve' } })).status, 403);
  assert.strictEqual((await decideAdmin({ decision: 'approve' })).body.return.status, 'approved');
  // Payment service reports the refund
  const stockBefore = app.products.db.get('pan').stock;
  const key = { 'x-internal-key': app.KEY };
  const done = await app.call('POST', `/internal/returns/${r.id}/refunded`, { headers: key, body: { refundId: 'rfnd_1', amount: 708 } });
  assert.strictEqual(done.body.return.status, 'refunded');
  assert.strictEqual(app.products.db.get('pan').stock, stockBefore + 2);
  let order = (await app.call('GET', `/${o.id}`, { token: app.tokens.customer })).body.order;
  assert.strictEqual(pan(order).status, 'returned');
  assert.strictEqual(order.refundStatus, 'partial'); // the watch is still with the customer
  assert.strictEqual(order.refundedAmount, 708);
  assert.strictEqual(order.status, 'delivered'); // the watch is still delivered
  // return the watch too: whole order becomes Returned
  const r2 = (await ask(app, order, [gold(order).id])).body.return;
  await app.call('PUT', `/returns/${r2.id}/seller`, { token: app.tokens.seller, body: { decision: 'approve' } });
  await app.call('PUT', `/returns/${r2.id}/admin`, { token: app.tokens.admin, body: { decision: 'approve' } });
  await app.call('POST', `/internal/returns/${r2.id}/refunded`, { headers: key, body: { refundId: 'rfnd_2', amount: 5900 } });
  order = (await app.call('GET', `/${o.id}`, { token: app.tokens.customer })).body.order;
  assert.strictEqual(order.status, 'returned');
  // every unit is back, so the order reads Refunded even though the shipping charge stayed
  assert.strictEqual(order.refundStatus, 'refunded');
  assert.strictEqual(order.refundedAmount, 6608);
  app.close();
});

test('admin can reject; the item can then be requested again; refund call needs the internal key and approval', async () => {
  const app = await startApp();
  const o = await delivered(app);
  const r = (await ask(app, o, [pan(o).id])).body.return;
  await app.call('PUT', `/returns/${r.id}/seller`, { token: app.tokens.seller2, body: { decision: 'reject', note: 'Used' } });
  const key = { 'x-internal-key': app.KEY };
  assert.strictEqual((await app.call('POST', `/internal/returns/${r.id}/refunded`, { headers: key, body: {} })).status, 409);
  assert.strictEqual((await app.call('POST', `/internal/returns/${r.id}/refunded`, { body: {} })).status, 403);
  const rej = await app.call('PUT', `/returns/${r.id}/admin`, { token: app.tokens.admin, body: { decision: 'reject', note: 'Agree' } });
  assert.strictEqual(rej.body.return.status, 'rejected');
  assert.strictEqual((await ask(app, o, [pan(o).id])).status, 201);
  app.close();
});

test('lists: customer sees own, seller sees theirs, admin sees all, strangers see nothing', async () => {
  const app = await startApp();
  const o = await delivered(app);
  const r = (await ask(app, o, [pan(o).id])).body.return;
  const list = async (t) => (await app.call('GET', '/returns/mine', { token: t })).body.returns.length;
  assert.strictEqual(await list(app.tokens.customer), 1);
  assert.strictEqual(await list(app.tokens.customer2), 0);
  assert.strictEqual(await list(app.tokens.seller2), 1);
  assert.strictEqual(await list(app.tokens.seller), 0);
  assert.strictEqual((await app.call('GET', '/returns/all', { token: app.tokens.admin })).body.returns.length, 1);
  assert.strictEqual((await app.call('GET', '/returns/all', { token: app.tokens.customer })).status, 403);
  assert.strictEqual((await app.call('GET', `/returns/${r.id}`, { token: app.tokens.customer2 })).status, 404);
  assert.strictEqual((await app.call('GET', `/returns/${r.id}`, { token: app.tokens.seller2 })).status, 200);
  app.close();
});

test('internal purchase check says yes only for paid, kept items', async () => {
  const app = await startApp();
  const key = { 'x-internal-key': app.KEY };
  const check = async () => (await app.call('GET', '/internal/purchases?userId=cust-1&productId=pan', { headers: key })).body.purchased;
  await app.add(app.tokens.customer, 'pan', 1);
  const o = (await app.place()).body.order;
  assert.strictEqual(await check(), false); // not paid yet
  await app.pay(o.id);
  assert.strictEqual(await check(), true);
  await app.call('POST', `/${o.id}/cancel`, { token: app.tokens.customer });
  assert.strictEqual(await check(), false);
  app.close();
});

// ---- part of a line (per-unit returns) ----

const askUnits = (app, o, itemId, qty) => app.call('POST', `/${o.id}/returns`, {
  token: app.tokens.customer, body: { items: [{ itemId, qty }], reason: 'One of them was damaged' },
});
async function drive(app, retId, sellerToken, amount) {
  await app.call('PUT', `/returns/${retId}/seller`, { token: sellerToken, body: { decision: 'approve' } });
  await app.call('PUT', `/returns/${retId}/admin`, { token: app.tokens.admin, body: { decision: 'approve' } });
  return app.call('POST', `/internal/returns/${retId}/refunded`, { headers: { 'x-internal-key': app.KEY }, body: { refundId: 'rfnd_' + retId, amount } });
}

test('part of a line can go back: only those units are refunded and restocked', async () => {
  const app = await startApp();
  const o = await delivered(app); // 2 x pan at 300
  const first = await askUnits(app, o, pan(o).id, 1);
  assert.strictEqual(first.status, 201);
  assert.strictEqual(first.body.return.amount, 354); // 300 of goods plus 18% tax
  assert.strictEqual(first.body.return.items[0].qty, 1);
  const stockBefore = app.products.db.get('pan').stock;
  const done = await drive(app, first.body.return.id, app.tokens.seller2, 354);
  assert.strictEqual(done.status, 200);
  assert.strictEqual(app.products.db.get('pan').stock, stockBefore + 1); // one unit back, not two
  let order = (await app.call('GET', `/${o.id}`, { token: app.tokens.customer })).body.order;
  assert.strictEqual(pan(order).status, 'delivered'); // the line is not finished
  assert.strictEqual(pan(order).returnedQty, 1);
  assert.strictEqual(order.refundedAmount, 354);

  // the remaining unit can still be sent back, and then the line is returned
  const second = await askUnits(app, order, pan(order).id, 1);
  assert.strictEqual(second.status, 201);
  assert.strictEqual(second.body.return.amount, 354);
  await drive(app, second.body.return.id, app.tokens.seller2, 354);
  order = (await app.call('GET', `/${o.id}`, { token: app.tokens.customer })).body.order;
  assert.strictEqual(pan(order).status, 'returned');
  assert.strictEqual(pan(order).returnedQty, 2);
  assert.strictEqual(order.refundedAmount, 708);
  app.close();
});

test('asking for more units than are left is refused, and so is zero', async () => {
  const app = await startApp();
  const o = await delivered(app);
  const tooMany = await askUnits(app, o, pan(o).id, 3);
  assert.strictEqual(tooMany.status, 400);
  assert.strictEqual(tooMany.body.error.code, 'TOO_MANY');
  const zero = await askUnits(app, o, pan(o).id, 0);
  assert.strictEqual(zero.status, 400);
  assert.strictEqual(zero.body.error.code, 'INVALID_QUANTITY');
  const none = await app.call('POST', `/${o.id}/returns`, { token: app.tokens.customer, body: { items: [], reason: 'One of them was damaged' } });
  assert.strictEqual(none.status, 400);
  // a part of a line leaves the rest available, but the line cannot be asked for twice at once
  assert.strictEqual((await askUnits(app, o, pan(o).id, 1)).status, 201);
  assert.strictEqual((await askUnits(app, o, pan(o).id, 1)).body.error.code, 'ALREADY_REQUESTED');
  app.close();
});

test('a rejected partial return leaves the units available again', async () => {
  const app = await startApp();
  const o = await delivered(app);
  const r = (await askUnits(app, o, pan(o).id, 1)).body.return;
  await app.call('PUT', `/returns/${r.id}/seller`, { token: app.tokens.seller2, body: { decision: 'reject', note: 'Looks fine to me' } });
  await app.call('PUT', `/returns/${r.id}/admin`, { token: app.tokens.admin, body: { decision: 'reject', note: 'Agreed' } });
  const again = await askUnits(app, o, pan(o).id, 2);
  assert.strictEqual(again.status, 201);
  assert.strictEqual(again.body.return.amount, 708);
  app.close();
});
