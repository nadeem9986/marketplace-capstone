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
