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

test('customer requests a return of delivered items; amount is the items value', async () => {
  const app = await startApp();
  const o = await delivered(app);
  const r = await ask(app, o, [pan(o).id], { images: ['https://example.com/a.jpg'] });
  assert.strictEqual(r.status, 201);
  // The refund includes the tax on those lines, which is what the customer paid for
  // them; the goods value is reported separately.
  assert.strictEqual(r.body.return.goodsAmount, 600);
  assert.strictEqual(r.body.return.amount, 708);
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
  // The payment service refunds what the return says, which includes the tax on its lines.
  const done = await app.call('POST', `/internal/returns/${r.id}/refunded`, { headers: key, body: { refundId: 'rfnd_1', amount: r.amount } });
  assert.strictEqual(done.body.return.status, 'refunded');
  assert.strictEqual(app.products.db.get('pan').stock, stockBefore + 2);
  let order = (await app.call('GET', `/${o.id}`, { token: app.tokens.customer })).body.order;
  assert.strictEqual(pan(order).status, 'returned');
  assert.strictEqual(order.refundStatus, 'partial');
  assert.strictEqual(order.refundedAmount, r.amount);
  assert.strictEqual(order.status, 'delivered'); // the watch is still delivered
  // return the watch too: whole order becomes Returned
  const r2 = (await ask(app, order, [gold(order).id])).body.return;
  await app.call('PUT', `/returns/${r2.id}/seller`, { token: app.tokens.seller, body: { decision: 'approve' } });
  await app.call('PUT', `/returns/${r2.id}/admin`, { token: app.tokens.admin, body: { decision: 'approve' } });
  await app.call('POST', `/internal/returns/${r2.id}/refunded`, { headers: key, body: { refundId: 'rfnd_2', amount: r2.amount } });
  order = (await app.call('GET', `/${o.id}`, { token: app.tokens.customer })).body.order;
  assert.strictEqual(order.status, 'returned');
  // Every line came back, so the two refunds add up to the whole order.
  assert.strictEqual(order.refundStatus, 'refunded');
  assert.strictEqual(order.refundedAmount, order.total);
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

test('a product on its way back is not "kept": no verified review while the return is open', async () => {
  const app = await startApp();
  const key = { 'x-internal-key': app.KEY };
  const check = async () => (await app.call('GET', '/internal/purchases?userId=cust-1&productId=pan', { headers: key })).body.purchased;
  const o = await delivered(app);
  assert.strictEqual(await check(), true);
  const r = (await ask(app, o, [pan(o).id])).body.return;
  // The item is still "delivered" until the money goes back, but the customer asked to send it
  // back, so the review badge would be a lie for however many days the return takes.
  assert.strictEqual(await check(), false);
  await app.call('PUT', `/returns/${r.id}/seller`, { token: app.tokens.seller2, body: { decision: 'reject', note: 'No' } });
  await app.call('PUT', `/returns/${r.id}/admin`, { token: app.tokens.admin, body: { decision: 'reject', note: 'Agree' } });
  // Refused return: the customer keeps the pan, so the badge comes back.
  assert.strictEqual(await check(), true);
  app.close();
});

test('the seller sees the same money as the report: a returned line is not theirs to be paid for', async () => {
  const app = await startApp();
  const o = await delivered(app);
  const view = async (token) => (await app.call('GET', `/${o.id}`, { token })).body.order;
  // seller-2 sold the two pans (300 each); seller-1 sold the watch.
  assert.strictEqual((await view(app.tokens.seller2)).sellerTotal, 600);
  assert.strictEqual((await view(app.tokens.seller)).sellerTotal, 5000);
  const r = (await ask(app, o, [pan(o).id])).body.return;
  await app.call('PUT', `/returns/${r.id}/seller`, { token: app.tokens.seller2, body: { decision: 'approve' } });
  await app.call('PUT', `/returns/${r.id}/admin`, { token: app.tokens.admin, body: { decision: 'approve' } });
  await app.call('POST', `/internal/returns/${r.id}/refunded`, { headers: { 'x-internal-key': app.KEY }, body: { refundId: 'rfnd_p', amount: r.amount } });
  // The pans came back, so the seller's figure for them is zero; the watch seller is untouched.
  assert.strictEqual((await view(app.tokens.seller2)).sellerTotal, 0);
  assert.strictEqual((await view(app.tokens.seller)).sellerTotal, 5000);
  app.close();
});

test('a return holding two sellers\' items waits for both of them before the money goes back', async () => {
  const app = await startApp();
  const o = await delivered(app);
  const r = (await ask(app, o, [pan(o).id, gold(o).id])).body.return;
  assert.deepStrictEqual([...r.sellerIds].sort(), ['seller-1', 'seller-2']);
  const decide = (token, body) => app.call('PUT', `/returns/${r.id}/seller`, { token, body });
  const decideAdmin = (body) => app.call('PUT', `/returns/${r.id}/admin`, { token: app.tokens.admin, body });
  // The pans are seller-2's, the watch is seller-1's. One of them agreeing is not both.
  const first = await decide(app.tokens.seller2, { decision: 'approve', note: 'Sorry about the pan' });
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.body.return.status, 'requested');
  // Nothing may be refunded while a seller in this return has not looked at it.
  const early = await decideAdmin({ decision: 'approve' });
  assert.strictEqual(early.status, 409);
  assert.strictEqual(early.body.error.code, 'NOT_READY');
  // One seller agreeing twice is still one seller.
  assert.strictEqual((await decide(app.tokens.seller2, { decision: 'approve' })).body.error.code, 'ALREADY_REVIEWED');
  const second = await decide(app.tokens.seller, { decision: 'approve' });
  assert.strictEqual(second.body.return.status, 'seller_approved');
  assert.strictEqual((await decideAdmin({ decision: 'approve' })).body.return.status, 'approved');
  app.close();
});

test('one seller refusing holds the whole return, even after the other agreed', async () => {
  const app = await startApp();
  const o = await delivered(app);
  const r = (await ask(app, o, [pan(o).id, gold(o).id])).body.return;
  await app.call('PUT', `/returns/${r.id}/seller`, { token: app.tokens.seller2, body: { decision: 'approve' } });
  const no = await app.call('PUT', `/returns/${r.id}/seller`, { token: app.tokens.seller, body: { decision: 'reject', note: 'Watch was fine' } });
  assert.strictEqual(no.body.return.status, 'seller_rejected');
  assert.strictEqual((await app.call('PUT', `/returns/${r.id}/admin`, { token: app.tokens.admin, body: { decision: 'approve' } })).body.return.status, 'approved');
  app.close();
});

test('a return gives back the tax that was charged, not the rate in the settings today', async () => {
  const app = await startApp();
  const o = await delivered(app);
  // The shop moves to a lower tax rate after this order was paid and delivered.
  await app.call('PUT', '/settings', { token: app.tokens.admin, body: { taxPercent: 5 } });
  const r = (await ask(app, o, [pan(o).id])).body.return;
  // 600 of pans, at the 18% that was charged on them when they were bought.
  assert.strictEqual(r.goodsAmount, 600);
  assert.strictEqual(r.amount, 708);
  app.close();
});
