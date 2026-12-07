'use strict';
// Payment rules: start a payment, confirm it, handle webhooks, make invoices, refund.
const crypto = require('node:crypto');
const { bad, forbidden, notFound, conflict } = require('./errors');

const round2 = (n) => Math.round(n * 100) / 100;
const uid = () => crypto.randomUUID();

function createPaymentService({ razorpay, orders, now = () => new Date() }) {
  const payments = new Map();   // by order id
  const invoices = new Map();   // by order id
  const refunds = new Map();    // by order id
  const seenEvents = new Set(); // webhook event ids already handled

  async function ownOrder(user, orderId) {
    const o = await orders.getOrder(orderId);
    if (o.customerId !== user.sub && user.role !== 'admin') throw notFound('Order not found');
    return o;
  }

  // Step 1: the customer wants to pay. We open a Razorpay order for the exact total.
  async function createPayment(user, orderId) {
    if (!orderId) throw bad('ORDER_REQUIRED', 'orderId is required');
    const o = await ownOrder(user, orderId);
    if (o.status === 'cancelled') throw conflict('ORDER_CANCELLED', 'This order was cancelled');
    if (o.paymentStatus === 'paid') throw conflict('ALREADY_PAID', 'This order is already paid');
    let p = payments.get(orderId);
    if (!p || p.status !== 'created') {
      const amountPaise = Math.round(o.total * 100);
      const rz = await razorpay.createOrder({ amountPaise, receipt: o.number });
      p = { id: uid(), orderId, customerId: o.customerId, razorpayOrderId: rz.id, amount: o.total, amountPaise, currency: 'INR', status: 'created', createdAt: now().toISOString() };
      payments.set(orderId, p);
    }
    return { paymentId: p.id, razorpayOrderId: p.razorpayOrderId, keyId: razorpay.keyId, amount: p.amount, amountPaise: p.amountPaise, currency: p.currency, mode: razorpay.mode };
  }

  function makeInvoice(o, p) {
    if (invoices.has(o.id)) return invoices.get(o.id);
    const inv = {
      number: `INV-${o.number.replace(/^ORD-/, '')}`, orderId: o.id, orderNumber: o.number, customerId: o.customerId,
      issuedAt: now().toISOString(), paymentId: p.razorpayPaymentId, shippingAddress: o.shippingAddress,
      lines: o.items.map((i) => ({ name: i.name, variant: i.variantLabel || '', qty: i.qty, unitPrice: i.price, amount: round2(i.price * i.qty) })),
      subtotal: o.subtotal, tax: o.tax, shipping: o.shipping, total: o.total, currency: 'INR',
    };
    invoices.set(o.id, inv);
    return inv;
  }

  // Shared by "verify" (browser) and the webhook (Razorpay server): safe to run twice.
  async function capture(orderId, razorpayPaymentId) {
    const p = payments.get(orderId);
    if (!p) throw notFound('No payment started for this order');
    if (p.status === 'paid') return p;
    const o = await orders.markPaid(orderId, razorpayPaymentId);
    p.status = 'paid'; p.razorpayPaymentId = razorpayPaymentId; p.paidAt = now().toISOString();
    makeInvoice(o, p);
    return p;
  }

  // Step 2: the browser sends back what Razorpay gave it. We check the signature before believing it.
  async function verify(user, body) {
    const { orderId, razorpay_order_id: rzOrder, razorpay_payment_id: rzPay, razorpay_signature: sig } = body || {};
    if (!orderId || !rzOrder || !rzPay || !sig) throw bad('MISSING_FIELDS', 'orderId, razorpay_order_id, razorpay_payment_id and razorpay_signature are required');
    await ownOrder(user, orderId);
    const p = payments.get(orderId);
    if (!p || p.razorpayOrderId !== rzOrder) throw bad('ORDER_MISMATCH', 'This payment does not belong to this order');
    if (!razorpay.verifyPayment({ orderId: rzOrder, paymentId: rzPay, signature: sig })) {
      await orders.markFailed(orderId).catch(() => {});
      p.status = p.status === 'paid' ? 'paid' : 'failed';
      throw bad('BAD_SIGNATURE', 'Payment signature is not valid');
    }
    const done = await capture(orderId, rzPay);
    return { status: done.status, invoiceNumber: invoices.get(orderId).number };
  }

  // Razorpay calls us by itself. Only the signature proves it is really Razorpay.
  async function webhook(rawBody, signature) {
    if (!razorpay.verifyWebhook(rawBody, signature)) throw forbidden('BAD_SIGNATURE', 'Webhook signature is not valid');
    let ev;
    try { ev = JSON.parse(rawBody); } catch { throw bad('INVALID_JSON', 'Body must be valid JSON'); }
    const eventId = ev.id || `${ev.event}:${JSON.stringify(ev.payload).length}`;
    if (seenEvents.has(eventId)) return { received: true, duplicate: true };
    seenEvents.add(eventId);
    const pay = ev.payload && ev.payload.payment && ev.payload.payment.entity;
    if (pay) {
      const p = [...payments.values()].find((x) => x.razorpayOrderId === pay.order_id);
      if (p && ev.event === 'payment.captured') await capture(p.orderId, pay.id);
      if (p && ev.event === 'payment.failed' && p.status !== 'paid') { p.status = 'failed'; await orders.markFailed(p.orderId); }
    }
    return { received: true };
  }

  async function getPayment(user, orderId) {
    await ownOrder(user, orderId);
    const p = payments.get(orderId);
    if (!p) throw notFound('No payment for this order');
    return { ...p, refund: refunds.get(orderId) || null };
  }

  async function getInvoice(user, orderId) {
    await ownOrder(user, orderId);
    const inv = invoices.get(orderId);
    if (!inv) throw notFound('No invoice yet. Invoices are made when payment succeeds.');
    return inv;
  }

  // Admin refunds the full amount of a paid order that was cancelled (or any paid order, by decision).
  async function refund(user, orderId, reason) {
    const o = await orders.getOrder(orderId);
    const p = payments.get(orderId);
    if (!p || p.status !== 'paid') throw conflict('NOT_PAID', 'Only paid orders can be refunded');
    if (refunds.has(orderId)) throw conflict('ALREADY_REFUNDED', 'This order was already refunded');
    const r = await razorpay.refund({ razorpayPaymentId: p.razorpayPaymentId, amountPaise: p.amountPaise });
    const rec = { id: r.id, orderId, amount: p.amount, reason: String(reason || '').slice(0, 200), status: r.status || 'processed', by: user.sub, at: now().toISOString() };
    refunds.set(orderId, rec);
    p.status = 'refunded';
    await orders.markRefunded(orderId, r.id);
    return rec;
  }

  const listRefundable = async () => [...payments.values()].filter((p) => p.status === 'paid' && !refunds.has(p.orderId));
  return { createPayment, verify, webhook, getPayment, getInvoice, refund, listRefundable, _payments: payments };
}
module.exports = { createPaymentService };
