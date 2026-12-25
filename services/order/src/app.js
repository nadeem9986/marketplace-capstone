'use strict';
// API layer: HTTP in, service calls out. Includes token and role checks.
// Through the gateway these paths start with /api/products (for example /api/products/categories).
const http = require('node:http');
const crypto = require('node:crypto');
const { verifyToken } = require('./jwt');
const { HttpError, bad, unauthorized, forbidden, notFound } = require('./errors');

function log(fields) { console.log(JSON.stringify({ time: new Date().toISOString(), ...fields })); }

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 200_000) reject(bad('BODY_TOO_LARGE', 'Request body is too large')); });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        // `null`, a bare string, a number or an array are valid JSON but not a request body.
        // Refusing them here keeps the handlers below from reading a field off null.
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(bad('INVALID_BODY', 'Body must be a JSON object'));
        }
        resolve(parsed);
      } catch { reject(bad('INVALID_JSON', 'Body must be valid JSON')); }
    });
  });
}

function createApp({ orderService, jwtSecret, internalKey, serviceName = 'order-service' }) {
  function auth(req, roles) {
    const h = req.headers.authorization || '';
    const user = verifyToken(h.startsWith('Bearer ') ? h.slice(7) : '', jwtSecret);
    if (!user) throw unauthorized('Login required or token expired');
    if (roles && !roles.includes(user.role)) throw forbidden('FORBIDDEN', 'Your role cannot do this');
    return user;
  }
  function internal(req) {
    const given = String(req.headers['x-internal-key'] || '');
    const ok = internalKey && given.length === internalKey.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(internalKey));
    if (!ok) throw forbidden('FORBIDDEN', 'Internal endpoint');
  }
  const q = (url) => Object.fromEntries(url.searchParams);

  // GET /<orderId>/events : live order updates for one order, as Server-Sent Events.
  // Credentials stay in the Authorization header, like every other route: a browser reads this
  // stream with fetch(), because EventSource cannot send headers and a token in the URL would
  // end up in logs and history. The stream ends when the client goes away; a comment line every
  // 20s keeps proxies from closing an idle connection.
  async function streamEvents(req, res, id) {
    const user = auth(req);
    await orderService.getOrder(user, id); // throws when this user cannot see the order
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write(': connected\n\n');
    const send = (event) => { res.write(`event: order\ndata: ${JSON.stringify(event)}\n\n`); };
    const stop = orderService.watch(id, send);
    const beat = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 20_000);
    let done = false;
    const finish = () => { if (done) return; done = true; clearInterval(beat); stop(); if (!res.writableEnded) res.end(); };
    req.on('close', finish);
    res.on('close', finish);
    res.on('error', finish);
  }

  // [method, path pattern, handler]. Specific paths come before /:id.
  const customer = (req) => auth(req, ['customer']);
  const routes = [
    ['GET', /^\/health$/, async () => [200, { status: 'ok', service: serviceName, time: new Date().toISOString() }]],
    ['GET', /^\/settings$/, async () => [200, { settings: orderService.getSettings() }]],
    ['PUT', /^\/settings$/, async ({ req, body }) => { auth(req, ['admin']); return [200, { settings: orderService.updateSettings(body) }]; }],

    ['GET', /^\/cart$/, async ({ req }) => [200, await orderService.viewCart(customer(req).sub)]],
    ['DELETE', /^\/cart$/, async ({ req }) => { orderService.clearCart(customer(req).sub); return [204, null]; }],
    ['POST', /^\/cart\/items$/, async ({ req, body }) => [200, await orderService.addToCart(customer(req).sub, body)]],
    ['PUT', /^\/cart\/items\/([\w-]+)$/, async ({ req, params, body }) => [200, await orderService.setCartQty(customer(req).sub, params[0], body.qty)]],
    ['DELETE', /^\/cart\/items\/([\w-]+)$/, async ({ req, params }) => [200, await orderService.removeCartItem(customer(req).sub, params[0])]],

    ['GET', /^\/seller\/mine$/, async ({ req }) => [200, { orders: await orderService.sellerOrders(auth(req, ['seller']).sub) }]],
    ['GET', /^\/admin\/all$/, async ({ req }) => { auth(req, ['admin', 'support']); return [200, { orders: await orderService.allOrders() }]; }],

    ['GET', /^\/internal\/returns\/([\w-]+)$/, async ({ req, params }) => { internal(req); return [200, { return: await orderService.getReturnInternal(params[0]) }]; }],
    ['POST', /^\/internal\/returns\/([\w-]+)\/refunded$/, async ({ req, params, body }) => { internal(req); return [200, { return: await orderService.returnRefunded(params[0], body.refundId, body.amount) }]; }],
    ['GET', /^\/internal\/purchases$/, async ({ req, url }) => { internal(req); return [200, { purchased: orderService.hasPurchased(url.searchParams.get('userId'), url.searchParams.get('productId')) }]; }],
    ['GET', /^\/returns\/mine$/, async ({ req }) => [200, { returns: await orderService.myReturns(auth(req, ['customer', 'seller'])) }]],
    ['GET', /^\/returns\/all$/, async ({ req }) => { auth(req, ['admin', 'support']); return [200, { returns: await orderService.allReturns() }]; }],
    ['GET', /^\/returns\/([\w-]+)$/, async ({ req, params }) => [200, { return: orderService.getReturnFor(auth(req), params[0]) }]],
    ['PUT', /^\/returns\/([\w-]+)\/seller$/, async ({ req, params, body }) => [200, { return: await orderService.sellerDecide(auth(req, ['seller']), params[0], body) }]],
    ['PUT', /^\/returns\/([\w-]+)\/admin$/, async ({ req, params, body }) => [200, { return: await orderService.adminDecide(auth(req, ['admin']), params[0], body) }]],
    ['GET', /^\/internal\/orders$/, async ({ req }) => { internal(req); return [200, { orders: await orderService.allOrders() }]; }],
    ['GET', /^\/internal\/orders\/([\w-]+)$/, async ({ req, params }) => { internal(req); return [200, { order: await orderService.getInternal(params[0]) }]; }],
    ['POST', /^\/internal\/orders\/([\w-]+)\/paid$/, async ({ req, params, body }) => { internal(req); return [200, { order: await orderService.markPaid(params[0], body.paymentId) }]; }],
    ['POST', /^\/internal\/orders\/([\w-]+)\/refunded$/, async ({ req, params, body }) => { internal(req); return [200, { order: await orderService.markRefunded(params[0], body.refundId, body.amount) }]; }],
    ['POST', /^\/internal\/orders\/([\w-]+)\/payment-failed$/, async ({ req, params }) => { internal(req); return [200, { order: await orderService.markPaymentFailed(params[0]) }]; }],

    ['POST', /^\/$/, async ({ req, body }) => [201, { order: await orderService.placeOrder(customer(req), body) }]],
    ['GET', /^\/$/, async ({ req }) => [200, { orders: await orderService.myOrders(customer(req).sub) }]],
    ['GET', /^\/([\w-]+)$/, async ({ req, params }) => [200, { order: await orderService.getOrder(auth(req), params[0]) }]],
    ['POST', /^\/([\w-]+)\/returns$/, async ({ req, params, body }) => [201, { return: await orderService.requestReturn(auth(req, ['customer']), params[0], body) }]],
    ['POST', /^\/([\w-]+)\/cancel$/, async ({ req, params }) => [200, { order: await orderService.cancelOrder(auth(req, ['customer', 'admin']), params[0]) }]],
    ['PUT', /^\/([\w-]+)\/seller-status$/, async ({ req, params, body }) => [200, { order: await orderService.sellerUpdate(auth(req, ['seller']), params[0], body.status) }]],
  ];

  return http.createServer(async (req, res) => {
    const requestId = req.headers['x-request-id'] || crypto.randomUUID();
    const started = Date.now();
    res.setHeader('x-request-id', requestId);
    const url = new URL(req.url, 'http://localhost');
    const events = req.method === 'GET' && /^\/([\w-]+)\/events$/.exec(url.pathname);
    if (events) {
      try { await streamEvents(req, res, events[1]); }
      catch (err) {
        const code = err instanceof HttpError ? err.status : 500;
        res.writeHead(code, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { code: err.code || 'INTERNAL', message: err.message || 'Something went wrong' } }));
        log({ service: serviceName, requestId, level: 'error', message: err.message });
      }
      log({ service: serviceName, requestId, method: req.method, path: req.url, status: res.statusCode, ms: Date.now() - started, stream: true });
      return;
    }
    let status; let payload;
    try {
      const matches = routes.filter(([, re]) => re.test(url.pathname));
      if (!matches.length) throw notFound('No such route');
      const route = matches.find(([m]) => m === req.method);
      if (!route) throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
      const params = url.pathname.match(route[1]).slice(1);
      const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readJson(req) : {};
      [status, payload] = await route[2]({ req, params, body, url });
    } catch (err) {
      if (err instanceof HttpError) { status = err.status; payload = { error: { code: err.code, message: err.message } }; }
      else { status = 500; payload = { error: { code: 'INTERNAL', message: 'Something went wrong' } }; log({ service: serviceName, requestId, level: 'error', message: err.message }); }
    }
    if (payload === null) { res.writeHead(status); res.end(); }
    else { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(payload)); }
    log({ service: serviceName, requestId, method: req.method, path: req.url, status, ms: Date.now() - started });
  });
}

module.exports = { createApp, log };
