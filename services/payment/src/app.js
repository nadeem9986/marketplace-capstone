'use strict';
// API layer. Through the gateway these paths start with /api/payments.
const http = require('node:http');
const crypto = require('node:crypto');
const { verifyToken } = require('./jwt');
const { HttpError, bad, unauthorized, forbidden, notFound } = require('./errors');

function log(fields) { console.log(JSON.stringify({ time: new Date().toISOString(), ...fields })); }

function readRaw(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 200_000) reject(bad('BODY_TOO_LARGE', 'Request body is too large')); });
    req.on('end', () => resolve(raw));
  });
}

function createApp({ paymentService, razorpay, jwtSecret, serviceName = 'payment-service', allowMock = false }) {
  function auth(req, roles) {
    const h = req.headers.authorization || '';
    const user = verifyToken(h.startsWith('Bearer ') ? h.slice(7) : '', jwtSecret);
    if (!user) throw unauthorized('Login required or token expired');
    if (roles && !roles.includes(user.role)) throw forbidden('FORBIDDEN', 'Your role cannot do this');
    return user;
  }
  const routes = [
    ['GET', /^\/health$/, async () => [200, { status: 'ok', service: serviceName, mode: razorpay.mode, time: new Date().toISOString() }]],
    ['POST', /^\/create$/, async ({ req, body }) => [200, await paymentService.createPayment(auth(req, ['customer']), body.orderId)]],
    ['POST', /^\/verify$/, async ({ req, body }) => [200, await paymentService.verify(auth(req, ['customer']), body)]],
    ['POST', /^\/webhook$/, async ({ req, raw }) => [200, await paymentService.webhook(raw, req.headers['x-razorpay-signature'])]],
    // Practice mode only: pretends the customer paid in Razorpay's checkout window.
    ['POST', /^\/mock-pay$/, async ({ req, body }) => {
      if (!allowMock || razorpay.mode !== 'mock') throw notFound('No such route');
      const user = auth(req, ['customer']);
      const p = await paymentService.getPayment(user, body.orderId).catch(() => null);
      if (!p) throw bad('NOT_STARTED', 'Start the payment first');
      const rzPay = `pay_mock${crypto.randomBytes(4).toString('hex')}`;
      return [200, await paymentService.verify(user, { orderId: body.orderId, razorpay_order_id: p.razorpayOrderId, razorpay_payment_id: rzPay, razorpay_signature: razorpay.sign(p.razorpayOrderId, rzPay) })];
    }],
    ['GET', /^\/refundable$/, async ({ req }) => { auth(req, ['admin']); return [200, { payments: await paymentService.listRefundable() }]; }],
    ['POST', /^\/refund$/, async ({ req, body }) => [201, { refund: await paymentService.refund(auth(req, ['admin']), body.orderId, body.reason, body.returnId) }]],
    ['GET', /^\/invoice\/([\w-]+)$/, async ({ req, params }) => [200, { invoice: await paymentService.getInvoice(auth(req, ['customer', 'admin']), params[0]) }]],
    ['GET', /^\/order\/([\w-]+)$/, async ({ req, params }) => [200, { payment: await paymentService.getPayment(auth(req, ['customer', 'admin']), params[0]) }]],
  ];

  return http.createServer(async (req, res) => {
    const requestId = req.headers['x-request-id'] || crypto.randomUUID();
    const started = Date.now();
    res.setHeader('x-request-id', requestId);
    let status; let payload;
    try {
      const url = new URL(req.url, 'http://localhost');
      const matches = routes.filter(([, re]) => re.test(url.pathname));
      if (!matches.length) throw notFound('No such route');
      const route = matches.find(([m]) => m === req.method);
      if (!route) throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
      const params = url.pathname.match(route[1]).slice(1);
      let raw = ''; let body = {};
      if (req.method === 'POST') {
        raw = await readRaw(req);
        if (raw && url.pathname !== '/webhook') {
          try {
            body = JSON.parse(raw);
            // The webhook keeps the raw text because it verifies a signature over it; everything
            // else must be a JSON object, so a `null` body cannot reach a handler and crash it.
            if (body === null || typeof body !== 'object' || Array.isArray(body)) throw bad('INVALID_BODY', 'Body must be a JSON object');
          } catch (e) { throw e && e.status ? e : bad('INVALID_JSON', 'Body must be valid JSON'); }
        }
      }
      [status, payload] = await route[2]({ req, params, body, raw, url });
    } catch (err) {
      if (err instanceof HttpError) { status = err.status; payload = { error: { code: err.code, message: err.message } }; }
      else { status = 500; payload = { error: { code: 'INTERNAL', message: 'Something went wrong' } }; log({ service: serviceName, requestId, level: 'error', message: err.message }); }
    }
    res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(payload));
    log({ service: serviceName, requestId, method: req.method, path: req.url, status, ms: Date.now() - started });
  });
}
module.exports = { createApp, log };
