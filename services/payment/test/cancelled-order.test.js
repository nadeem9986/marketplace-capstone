'use strict';
// The order is cancelled while the customer is still in the payment window, and the money
// leaves their account anyway. Both services have to agree on what that means: the payment
// is recorded (it happened), the order asks for the money back, nothing ships, and an admin
// refund goes all the way through and closes the loop.
const test = require('node:test');
const assert = require('node:assert');
const { createApp: createPaymentApp } = require('../src/app');
const { createPaymentService } = require('../src/paymentService');
const { createMockClient } = require('../src/razorpay');
const { signToken } = require('../src/jwt');
const { createOrderService } = require('../../order/src/orderService');
const { createMemoryStore } = require('../../order/src/store');

const SECRET = 'test-secret-at-least-16-chars';
const ADDRESS = { line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };
const CATALOGUE = { shirt: { id: 'shirt', name: 'Shirt', price: 500, sellerId: 'seller-1', stock: 5, images: [] } };

function productsStub() {
  return {
    getProduct: async (id) => JSON.parse(JSON.stringify(CATALOGUE[id])),
    reserve: async () => {},
    release: async () => {},
  };
}

// The real order service, wired to the payment service the way the services are wired to
// each other in the deployment: every call goes through its own methods.
function orderAdapter(orderService) {
  return {
    getOrder: (id) => orderService.getInternal(id),
    markPaid: (id, paymentId) => orderService.markPaid(id, paymentId),
    markFailed: (id) => orderService.markPaymentFailed(id),
    markRefunded: (id, refundId, amount) => orderService.markRefunded(id, refundId, amount),
    getReturn: (id) => orderService.getReturnInternal(id),
    returnRefunded: (id, refundId, amount) => orderService.returnRefunded(id, refundId, amount),
  };
}

test('a payment captured after the order was cancelled is recorded, refundable and refunded', async () => {
  const orderService = createOrderService({ store: createMemoryStore(), products: productsStub() });
  const customer = { sub: 'cust-1', role: 'customer' };
  await orderService.addToCart('cust-1', { productId: 'shirt', qty: 2 });
  const order = await orderService.placeOrder(customer, { shippingAddress: ADDRESS });

  const razorpay = createMockClient();
  const paymentService = createPaymentService({ razorpay, orders: orderAdapter(orderService) });
  const server = createPaymentApp({ paymentService, razorpay, jwtSecret: SECRET, allowMock: true });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const token = signToken(customer, SECRET, 3600);
  const admin = signToken({ sub: 'admin-1', role: 'admin' }, SECRET, 3600);
  const call = async (method, path, { body, as } = {}) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${as || token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };

  try {
    const started = await call('POST', '/create', { body: { orderId: order.id } });
    assert.strictEqual(started.status, 200, 'the customer opens the payment window');
    const rzOrder = started.body.razorpayOrderId;
    // and cancels the order while they are still in it
    await orderService.cancelOrder(customer, order.id);
    assert.strictEqual((await orderService.getInternal(order.id)).status, 'cancelled');
    const rzPay = 'pay_cancelled1';
    const verified = await call('POST', '/verify', { body: { orderId: order.id, razorpay_order_id: rzOrder, razorpay_payment_id: rzPay, razorpay_signature: razorpay.sign(rzOrder, rzPay) } });
    assert.strictEqual(verified.status, 200, 'the capture is not refused');

    const paidOrder = await orderService.getInternal(order.id);
    assert.strictEqual(paidOrder.paymentStatus, 'paid', 'the order records the money that was taken');
    assert.strictEqual(paidOrder.status, 'cancelled', 'and stays cancelled');
    assert.strictEqual(paidOrder.refundStatus, 'requested', 'with a refund due');

    const payment = (await call('GET', `/order/${order.id}`)).body.payment;
    assert.strictEqual(payment.status, 'paid');
    assert.strictEqual(payment.needsRefund, true, 'the payment is flagged for a refund');

    const refundable = await call('GET', '/refundable', { as: admin });
    assert.deepStrictEqual(refundable.body.payments.map((p) => p.orderId), [order.id], 'the admin sees it waiting to be refunded');

    // nothing ships from a cancelled order, even though it is now paid
    await assert.rejects(() => orderService.sellerUpdate({ sub: 'seller-1', role: 'seller' }, order.id, 'shipped'), /cancelled/i);

    const refunded = await call('POST', '/refund', { as: admin, body: { orderId: order.id, reason: 'order cancelled before payment landed' } });
    assert.strictEqual(refunded.status, 201, 'the refund goes through');
    const closed = await orderService.getInternal(order.id);
    assert.strictEqual(closed.refundStatus, 'refunded', 'the order is refunded in full');
    assert.strictEqual(closed.refundedAmount, closed.total, 'and the amount matches what was paid');
    const after = (await call('GET', `/order/${order.id}`)).body.payment;
    assert.strictEqual(after.status, 'refunded');
    assert.strictEqual(after.needsRefund, false, 'nothing is left waiting');
  } finally {
    server.close();
  }
});
