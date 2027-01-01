'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

const captured = (id, rzOrder, rzPay) => ({ id, event: 'payment.captured', payload: { payment: { entity: { id: rzPay, order_id: rzOrder } } } });

test('webhook with a bad signature is refused', async () => {
  const app = await startApp();
  const c = (await app.start()).body;
  const r = await app.webhook(captured('ev1', c.razorpayOrderId, 'pay_w'), 'bad');
  assert.strictEqual(r.status, 403);
  assert.notStrictEqual(app.orders.db.get('o1').paymentStatus, 'paid');
  app.close();
});

test('webhook with a good signature marks the order paid, and repeats are ignored', async () => {
  const app = await startApp();
  const c = (await app.start()).body;
  const ev = captured('ev2', c.razorpayOrderId, 'pay_w');
  assert.strictEqual((await app.webhook(ev)).status, 200);
  assert.strictEqual(app.orders.db.get('o1').paymentStatus, 'paid');
  const again = await app.webhook(ev);
  assert.strictEqual(again.body.duplicate, true);
  assert.strictEqual(app.orders.calls.filter((x) => x[0] === 'paid').length, 1);
  assert.strictEqual((await app.call('GET', '/invoice/o1', { token: app.tokens.customer })).status, 200);
  app.close();
});

test('browser verify then webhook does not pay twice', async () => {
  const app = await startApp();
  await app.payOk();
  const p = (await app.call('GET', '/order/o1', { token: app.tokens.customer })).body.payment;
  await app.webhook(captured('ev3', p.razorpayOrderId, 'pay_test1'));
  assert.strictEqual(app.orders.calls.filter((x) => x[0] === 'paid').length, 1);
  app.close();
});

test('payment.failed webhook marks the order payment failed', async () => {
  const app = await startApp();
  const c = (await app.start()).body;
  await app.webhook({ id: 'ev4', event: 'payment.failed', payload: { payment: { entity: { id: 'pay_f', order_id: c.razorpayOrderId } } } });
  assert.strictEqual(app.orders.db.get('o1').paymentStatus, 'failed');
  app.close();
});

test('admin can refund a paid order once; customers cannot', async () => {
  const app = await startApp();
  await app.payOk();
  assert.strictEqual((await app.call('POST', '/refund', { token: app.tokens.customer, body: { orderId: 'o1' } })).status, 403);
  const r = await app.call('POST', '/refund', { token: app.tokens.admin, body: { orderId: 'o1', reason: 'Customer cancelled' } });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.body.refund.amount, 1050);
  assert.strictEqual(app.orders.db.get('o1').refundStatus, 'refunded');
  assert.strictEqual((await app.call('POST', '/refund', { token: app.tokens.admin, body: { orderId: 'o1' } })).status, 409);
  app.close();
});

test('cannot refund an unpaid order', async () => {
  const app = await startApp();
  await app.start();
  assert.strictEqual((await app.call('POST', '/refund', { token: app.tokens.admin, body: { orderId: 'o1' } })).status, 409);
  app.close();
});

test('real client refuses non-test keys', () => {
  const { createRealClient } = require('../src/razorpay');
  assert.throws(() => createRealClient({ keyId: 'rzp_live_abc', keySecret: 'x' }));
});

test('a return refund uses the amount of the approved return, not a number from the caller', async () => {
  const app = await startApp();
  await app.payOk();
  app.orders.db_returns.set('r1', { id: 'r1', orderId: 'o1', status: 'approved', amount: 400 });
  const r = await app.call('POST', '/refund', { token: app.tokens.admin, body: { orderId: 'o1', returnId: 'r1', amount: 99999 } });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.body.refund.amount, 400);
  assert.deepStrictEqual(app.orders.calls.at(-1), ['return-refunded', 'r1', 400]);
  assert.strictEqual((await app.call('GET', '/order/o1', { token: app.tokens.customer })).body.payment.status, 'partially_refunded');
  // same return again is refused; rest of the order can still be refunded once
  assert.strictEqual((await app.call('POST', '/refund', { token: app.tokens.admin, body: { orderId: 'o1', returnId: 'r1' } })).status, 409);
  const rest = await app.call('POST', '/refund', { token: app.tokens.admin, body: { orderId: 'o1' } });
  assert.strictEqual(rest.body.refund.amount, 650);
  assert.strictEqual((await app.call('POST', '/refund', { token: app.tokens.admin, body: { orderId: 'o1' } })).status, 409);
  app.close();
});

test('a return that is not approved, or is for another order, cannot be refunded', async () => {
  const app = await startApp();
  await app.payOk();
  app.orders.db_returns.set('r2', { id: 'r2', orderId: 'o1', status: 'seller_approved', amount: 100 });
  app.orders.db_returns.set('r3', { id: 'r3', orderId: 'o2', status: 'approved', amount: 100 });
  assert.strictEqual((await app.call('POST', '/refund', { token: app.tokens.admin, body: { orderId: 'o1', returnId: 'r2' } })).body.error.code, 'NOT_APPROVED');
  assert.strictEqual((await app.call('POST', '/refund', { token: app.tokens.admin, body: { orderId: 'o1', returnId: 'r3' } })).body.error.code, 'RETURN_MISMATCH');
  assert.strictEqual((await app.call('GET', '/order/o1', { token: app.tokens.customer })).body.payment.status, 'paid');
  app.close();
});

test('a webhook that fails halfway is not swallowed when Razorpay retries it', async () => {
  // Razorpay repeats an event until it gets a 2xx. The event id used to be recorded before
  // the work, so a delivery that failed in the middle was remembered as done and the retry
  // was answered "duplicate": the payment was never captured and nobody was told.
  const app = await startApp();
  const c = (await app.start()).body;
  const ev = captured('ev-retry', c.razorpayOrderId, 'pay_w');
  const realMarkPaid = app.orders.markPaid;
  let first = true;
  app.orders.markPaid = async (id, pid) => { if (first) { first = false; throw new Error('order service down'); } return realMarkPaid(id, pid); };

  try {
    const failed = await app.webhook(ev);
    assert.strictEqual(failed.status, 500, 'the first delivery failed');
    assert.notStrictEqual(app.orders.db.get('o1').paymentStatus, 'paid');

    const retry = await app.webhook(ev);
    assert.strictEqual(retry.status, 200);
    assert.notStrictEqual(retry.body.duplicate, true, 'the retry is not thrown away as a duplicate');
    assert.strictEqual(app.orders.db.get('o1').paymentStatus, 'paid', 'the retry captured the payment');
  } finally {
    app.close();
  }
});

test('two captured payments without an event id are both applied', async () => {
  const app = await startApp();
  const a = (await app.start('o1')).body;
  const b = (await app.start('o2')).body;
  // Razorpay sends an event id, and the fallback is what tells two events apart when it does
  // not. That fallback was the body's length, and two captured payments are always the same
  // shape, so the second customer's payment came back "duplicate" and their order stayed unpaid.
  const ev = (rzOrder, rzPay) => ({ event: 'payment.captured', payload: { payment: { entity: { id: rzPay, order_id: rzOrder } } } });
  const first = await app.webhook(ev(a.razorpayOrderId, 'pay_one'));
  const second = await app.webhook(ev(b.razorpayOrderId, 'pay_two'));
  assert.strictEqual(first.status, 200);
  assert.notStrictEqual(second.body.duplicate, true);
  assert.strictEqual(app.orders.db.get('o2').paymentStatus, 'paid');
  app.close();
});
