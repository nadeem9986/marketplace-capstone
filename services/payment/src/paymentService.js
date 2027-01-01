'use strict';
// Payment rules: start a payment, confirm it, handle webhooks, make invoices, refund.
const crypto = require('node:crypto');
const { bad, forbidden, notFound, conflict } = require('./errors');

const round2 = (n) => Math.round(n * 100) / 100;
const uid = () => crypto.randomUUID();

function createPaymentService({ razorpay, orders, now = () => new Date(), data = {} }) {
  // Plain in-memory collections by default; the server passes MongoDB-backed ones when MONGO_URL is set.
  const payments = data.payments || new Map();   // by order id
  const invoices = data.invoices || new Map();   // by order id
  const refunds = data.refunds || new Map();     // by order id
  const seenEvents = data.seenEvents || new Set(); // webhook event ids already handled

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
    // The order was cancelled while the customer was paying, so the money has to go back.
    // Flagged here so the refundable list shows it without anyone having to notice it.
    if (o && o.status === 'cancelled') p.needsRefund = true;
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
    // Razorpay sends an event id. When one is missing the body itself is the identity: the
    // fallback used to be the event name plus the body's length, and two captured payments are
    // always the same shape, so the second customer's payment was answered "duplicate" and
    // their order was never marked paid while their money had gone.
    const eventId = ev.id || crypto.createHash('sha256').update(rawBody).digest('hex');
    if (seenEvents.has(eventId)) return { received: true, duplicate: true };
    const pay = ev.payload && ev.payload.payment && ev.payload.payment.entity;
    if (pay) {
      const p = [...payments.values()].find((x) => x.razorpayOrderId === pay.order_id);
      if (p && ev.event === 'payment.captured') await capture(p.orderId, pay.id);
      if (p && ev.event === 'payment.failed' && p.status !== 'paid') { p.status = 'failed'; await orders.markFailed(p.orderId); }
    }
    // Recorded only once the event has been acted on. Razorpay repeats an event until it
    // gets a 2xx, and marking it seen first meant a delivery that failed halfway was
    // remembered as done: the retry came back "duplicate" and the payment was never captured.
    seenEvents.add(eventId);
    return { received: true };
  }

  async function getPayment(user, orderId) {
    await ownOrder(user, orderId);
    const p = payments.get(orderId);
    if (!p) throw notFound('No payment for this order');
    const list = refunds.get(orderId) || [];
    return { ...p, refund: list.length ? list[list.length - 1] : null, refunds: list };
  }

  async function getInvoice(user, orderId) {
    await ownOrder(user, orderId);
    const inv = invoices.get(orderId);
    if (!inv) throw notFound('No invoice yet. Invoices are made when payment succeeds.');
    return inv;
  }

  // Admin refunds money. Two kinds:
  //  - a return the seller and admin approved (returnId): the amount comes from that return, never from the caller
  //  - a whole order (cancelled after payment): everything not yet refunded
  async function refund(user, orderId, reason, returnId) {
    const p = payments.get(orderId);
    if (!p || !['paid', 'partially_refunded'].includes(p.status)) throw conflict('NOT_PAID', 'Only paid orders can be refunded');
    const remaining = p.amountPaise - (p.refundedPaise || 0);
    if (remaining <= 0) throw conflict('ALREADY_REFUNDED', 'This order was already refunded');
    let ret = null; let amountPaise = remaining;
    if (returnId) {
      ret = await orders.getReturn(returnId);
      if (ret.orderId !== orderId) throw bad('RETURN_MISMATCH', 'This return belongs to another order');
      if (ret.status === 'refunded') throw conflict('ALREADY_REFUNDED', 'This return was already refunded');
      if (ret.status !== 'approved') throw conflict('NOT_APPROVED', 'The return must be approved first');
      amountPaise = Math.round(ret.amount * 100);
      if (amountPaise > remaining) throw conflict('TOO_MUCH', 'Refund is more than what is left to refund');
    }
    const r = await razorpay.refund({ razorpayPaymentId: p.razorpayPaymentId, amountPaise });
    const rec = { id: r.id, orderId, returnId: returnId || null, amount: amountPaise / 100, reason: String(reason || '').slice(0, 200), status: r.status || 'processed', by: user.sub, at: now().toISOString() };
    refunds.set(orderId, [...(refunds.get(orderId) || []), rec]);
    p.refundedPaise = (p.refundedPaise || 0) + amountPaise;
    p.status = p.refundedPaise >= p.amountPaise ? 'refunded' : 'partially_refunded';
    if (p.status === 'refunded') p.needsRefund = false;
    if (ret) await orders.returnRefunded(returnId, r.id, rec.amount);
    else await orders.markRefunded(orderId, r.id, rec.amount);
    return rec;
  }

  const listRefundable = async () => [...payments.values()].filter((p) => ['paid', 'partially_refunded'].includes(p.status) && (p.refundedPaise || 0) < p.amountPaise);
  return { createPayment, verify, webhook, getPayment, getInvoice, refund, listRefundable, _payments: payments };
}
module.exports = { createPaymentService };
