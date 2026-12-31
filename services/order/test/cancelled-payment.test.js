'use strict';
// A customer can cancel an order while they are still in the payment window, and the money
// leaves their account anyway. The order used to refuse that payment outright, so the
// capture was lost: nothing recorded that this customer had paid. It records the payment,
// asks for the money back, refuses to ship, and lets the refund close the loop.
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

test('a payment that lands after the order was cancelled is recorded, not shipped, and refunded', async () => {
  const app = await startApp();
  try {
    await app.add(app.tokens.customer, 'shirt', 1, 'shirt-m');
    const placed = await app.place();
    assert.strictEqual(placed.status, 201);
    const id = placed.body.order.id;

    const cancelled = await app.call('POST', `/${id}/cancel`, { token: app.tokens.customer });
    assert.strictEqual(cancelled.status, 200);
    assert.strictEqual(cancelled.body.order.status, 'cancelled');

    // the payment service calls this when Razorpay says the money was taken
    const paid = await app.call('POST', `/internal/orders/${id}/paid`, { headers: { 'x-internal-key': app.KEY }, body: { paymentId: 'pay_late' } });
    assert.strictEqual(paid.status, 200, 'the late payment is not refused');
    assert.strictEqual(paid.body.order.paymentStatus, 'paid', 'the money is on the order');
    assert.strictEqual(paid.body.order.status, 'cancelled', 'the order stays cancelled');
    assert.strictEqual(paid.body.order.refundStatus, 'requested', 'and asks for the money back');

    const ship = await app.call('PUT', `/${id}/seller-status`, { token: app.tokens.seller, body: { status: 'shipped' } });
    assert.strictEqual(ship.status, 409, 'nothing ships from a cancelled order');
    assert.match(ship.body.error.message, /cancelled/i);

    const refunded = await app.call('POST', `/internal/orders/${id}/refunded`, { headers: { 'x-internal-key': app.KEY }, body: { refundId: 'rf_late', amount: paid.body.order.total } });
    assert.strictEqual(refunded.status, 200, 'the refund can be recorded against it');
    assert.strictEqual(refunded.body.order.refundStatus, 'refunded');
    assert.strictEqual(refunded.body.order.refundedAmount, paid.body.order.total);
  } finally {
    app.close();
  }
});
