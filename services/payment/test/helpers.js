'use strict';
const { createApp } = require('../src/app');
const { createPaymentService } = require('../src/paymentService');
const { createMockClient, hmac } = require('../src/razorpay');
const { signToken } = require('../src/jwt');
const { HttpError } = require('../src/errors');

const SECRET = 'test-secret-at-least-16-chars';

// A pretend Order service holding a few orders in memory.
function fakeOrders() {
  const db = new Map();
  const db_returns = new Map();
  const calls = [];
  const get = (id) => { const o = db.get(id); if (!o) throw new HttpError(404, 'NOT_FOUND', 'Order not found'); return o; };
  return {
    db, calls, db_returns,
    getOrder: async (id) => JSON.parse(JSON.stringify(get(id))),
    markPaid: async (id, pid) => { calls.push(['paid', id]); const o = get(id); o.paymentStatus = 'paid'; o.paymentId = pid; return JSON.parse(JSON.stringify(o)); },
    markFailed: async (id) => { calls.push(['failed', id]); get(id).paymentStatus = 'failed'; return get(id); },
    markRefunded: async (id, rid, amount) => { calls.push(['refunded', id, amount]); get(id).refundStatus = 'refunded'; return get(id); },
    returns: new Map(),
    getReturn: async (id) => { const r = db_returns.get(id); if (!r) throw new HttpError(404, 'NOT_FOUND', 'Return not found'); return JSON.parse(JSON.stringify(r)); },
    returnRefunded: async (id, rid, amount) => { calls.push(['return-refunded', id, amount]); db_returns.get(id).status = 'refunded'; return db_returns.get(id); },
  };
}
const newOrder = (id, over = {}) => ({
  id, number: `ORD-${id.toUpperCase()}`, customerId: 'cust-1', status: 'pending', paymentStatus: 'unpaid',
  items: [{ name: 'Shirt', variantLabel: 'M', price: 500, qty: 2 }], shippingAddress: { line1: 'x' },
  subtotal: 1000, tax: 50, shipping: 0, total: 1050, ...over,
});

async function startApp() {
  const orders = fakeOrders();
  orders.db.set('o1', newOrder('o1'));
  orders.db.set('o2', newOrder('o2'));
  const razorpay = createMockClient();
  const paymentService = createPaymentService({ razorpay, orders });
  const server = createApp({ paymentService, razorpay, jwtSecret: SECRET, allowMock: true });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const t = (sub, role) => signToken({ sub, role }, SECRET, 3600);
  const tokens = { customer: t('cust-1', 'customer'), other: t('cust-2', 'customer'), admin: t('admin-1', 'admin'), seller: t('seller-1', 'seller') };
  async function call(method, path, { body, token, raw, headers } = {}) {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(headers || {}) }, body: raw !== undefined ? raw : body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  const start = (orderId = 'o1', token = tokens.customer) => call('POST', '/create', { token, body: { orderId } });
  async function payOk(orderId = 'o1') {
    const c = (await start(orderId)).body;
    const rzPay = 'pay_test1';
    return call('POST', '/verify', { token: tokens.customer, body: { orderId, razorpay_order_id: c.razorpayOrderId, razorpay_payment_id: rzPay, razorpay_signature: razorpay.sign(c.razorpayOrderId, rzPay) } });
  }
  const webhook = (event, signature) => { const raw = JSON.stringify(event); return call('POST', '/webhook', { raw, headers: { 'x-razorpay-signature': signature !== undefined ? signature : hmac(razorpay.webhookSecret, raw) } }); };
  return { call, tokens, orders, razorpay, start, payOk, webhook, close: () => server.close() };
}
module.exports = { startApp };
