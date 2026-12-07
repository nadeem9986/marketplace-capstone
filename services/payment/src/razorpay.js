'use strict';
// Talks to Razorpay. Two versions with the same shape:
//  - real: calls api.razorpay.com with your TEST keys (rzp_test_...)
//  - mock: pretends to be Razorpay, so everything works with no keys at all
const crypto = require('node:crypto');
const { HttpError } = require('./errors');

const hmac = (secret, text) => crypto.createHmac('sha256', secret).update(text).digest('hex');
function safeEqual(a, b) {
  const x = Buffer.from(String(a || '')); const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function createRealClient({ keyId, keySecret, webhookSecret }) {
  if (!/^rzp_test_/.test(keyId || '')) throw new Error('Only Razorpay TEST keys (starting rzp_test_) are allowed');
  const auth = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  async function call(path, body) {
    let res;
    try {
      res = await fetch('https://api.razorpay.com/v1' + path, { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    } catch { throw new HttpError(503, 'RAZORPAY_DOWN', 'Razorpay is not reachable'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new HttpError(502, 'RAZORPAY_ERROR', (data.error && data.error.description) || 'Razorpay rejected the request');
    return data;
  }
  return {
    mode: 'razorpay-test', keyId,
    createOrder: ({ amountPaise, receipt }) => call('/orders', { amount: amountPaise, currency: 'INR', receipt }),
    refund: ({ razorpayPaymentId, amountPaise }) => call(`/payments/${razorpayPaymentId}/refund`, { amount: amountPaise }),
    verifyPayment: ({ orderId, paymentId, signature }) => safeEqual(hmac(keySecret, `${orderId}|${paymentId}`), signature),
    verifyWebhook: (rawBody, signature) => !!webhookSecret && safeEqual(hmac(webhookSecret, rawBody), signature),
  };
}

const MOCK_SECRET = 'mock-razorpay-secret';
function createMockClient() {
  let n = 0;
  return {
    mode: 'mock', keyId: 'rzp_test_mock', secret: MOCK_SECRET, webhookSecret: MOCK_SECRET,
    createOrder: async ({ amountPaise }) => ({ id: `order_mock${++n}`, amount: amountPaise, currency: 'INR' }),
    refund: async ({ amountPaise }) => ({ id: `rfnd_mock${++n}`, amount: amountPaise, status: 'processed' }),
    verifyPayment: ({ orderId, paymentId, signature }) => safeEqual(hmac(MOCK_SECRET, `${orderId}|${paymentId}`), signature),
    verifyWebhook: (rawBody, signature) => safeEqual(hmac(MOCK_SECRET, rawBody), signature),
    sign: (orderId, paymentId) => hmac(MOCK_SECRET, `${orderId}|${paymentId}`),
  };
}
module.exports = { createRealClient, createMockClient, hmac };
