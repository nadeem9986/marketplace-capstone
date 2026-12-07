'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

test('creating a payment uses the exact order total in paise', async () => {
  const app = await startApp();
  const r = await app.start();
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.amountPaise, 105000);
  assert.strictEqual(r.body.currency, 'INR');
  assert.ok(r.body.razorpayOrderId);
  app.close();
});

test('asking twice reuses the same Razorpay order', async () => {
  const app = await startApp();
  const a = (await app.start()).body; const b = (await app.start()).body;
  assert.strictEqual(a.razorpayOrderId, b.razorpayOrderId);
  app.close();
});

test('only the owner can pay; login required; sellers cannot', async () => {
  const app = await startApp();
  assert.strictEqual((await app.start('o1', app.tokens.other)).status, 404);
  assert.strictEqual((await app.start('o1', null)).status, 401);
  assert.strictEqual((await app.start('o1', app.tokens.seller)).status, 403);
  assert.strictEqual((await app.start('nope')).status, 404);
  app.close();
});

test('valid signature marks the order paid and makes an invoice', async () => {
  const app = await startApp();
  const r = await app.payOk();
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.status, 'paid');
  assert.deepStrictEqual(app.orders.calls[0], ['paid', 'o1']);
  const inv = (await app.call('GET', '/invoice/o1', { token: app.tokens.customer })).body.invoice;
  assert.strictEqual(inv.total, 1050);
  assert.strictEqual(inv.lines[0].amount, 1000);
  assert.match(inv.number, /^INV-/);
  app.close();
});

test('a wrong signature is rejected and the order is not paid', async () => {
  const app = await startApp();
  const c = (await app.start()).body;
  const r = await app.call('POST', '/verify', { token: app.tokens.customer, body: { orderId: 'o1', razorpay_order_id: c.razorpayOrderId, razorpay_payment_id: 'pay_x', razorpay_signature: 'f'.repeat(64) } });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.error.code, 'BAD_SIGNATURE');
  assert.notStrictEqual(app.orders.db.get('o1').paymentStatus, 'paid');
  assert.strictEqual((await app.call('GET', '/invoice/o1', { token: app.tokens.customer })).status, 404);
  app.close();
});

test('a signature from another order cannot be reused', async () => {
  const app = await startApp();
  const a = (await app.start('o1')).body; const b = (await app.start('o2')).body;
  const r = await app.call('POST', '/verify', { token: app.tokens.customer, body: { orderId: 'o2', razorpay_order_id: a.razorpayOrderId, razorpay_payment_id: 'pay_1', razorpay_signature: app.razorpay.sign(a.razorpayOrderId, 'pay_1') } });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.error.code, 'ORDER_MISMATCH');
  assert.ok(b.razorpayOrderId);
  app.close();
});

test('paying an already paid order is refused', async () => {
  const app = await startApp();
  await app.payOk();
  assert.strictEqual((await app.start()).status, 409);
  app.close();
});

test('another customer cannot read the invoice', async () => {
  const app = await startApp();
  await app.payOk();
  assert.strictEqual((await app.call('GET', '/invoice/o1', { token: app.tokens.other })).status, 404);
  app.close();
});

test('mock-pay completes a payment in practice mode', async () => {
  const app = await startApp();
  await app.start();
  const r = await app.call('POST', '/mock-pay', { token: app.tokens.customer, body: { orderId: 'o1' } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(app.orders.db.get('o1').paymentStatus, 'paid');
  app.close();
});
