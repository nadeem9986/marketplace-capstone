'use strict';
// API layer. Through the gateway these paths start with /api/support.
// Live chat: WebSocket at /api/support/ws?token=<login token>
const http = require('node:http');
const crypto = require('node:crypto');
const { verifyToken } = require('./jwt');
const { attach } = require('./ws');
const analytics = require('./analytics');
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

function createApp({ supportService, jwtSecret, sources, serviceName = 'support-service' }) {
  function auth(req, roles) {
    const h = req.headers.authorization || '';
    const user = verifyToken(h.startsWith('Bearer ') ? h.slice(7) : '', jwtSecret);
    if (!user) throw unauthorized('Login required or token expired');
    if (roles && !roles.includes(user.role)) throw forbidden('FORBIDDEN', 'Your role cannot do this');
    return user;
  }
  const any = ['customer', 'seller', 'support', 'admin'];
  const needSources = () => { if (!sources) throw notFound('Analytics is not set up'); return sources; };
  const routes = [
    ['GET', /^\/health$/, async () => [200, { status: 'ok', service: serviceName, time: new Date().toISOString() }]],
    ['GET', /^\/stats$/, async ({ req }) => { auth(req, ['support', 'admin']); return [200, { counts: supportService.counts() }]; }],
    ['GET', /^\/analytics\/report$/, async ({ req }) => {
      auth(req, ['admin']);
      const src = needSources();
      const [orders, users, products, categories, settings] = await Promise.all([src.orders(), src.users(req.headers.authorization), src.products(), src.categories(), src.settings()]);
      return [200, { report: analytics.fullReport({ orders, users, products, categories, settings }) }];
    }],
    ['GET', /^\/analytics\/seller$/, async ({ req }) => {
      const user = auth(req, ['seller']);
      return [200, analytics.sellerDashboard(await needSources().orders(), user.sub)];
    }],
    ['POST', /^\/tickets$/, async ({ req, body }) => [201, { ticket: supportService.createTicket(auth(req, ['customer', 'seller']), body) }]],
    ['GET', /^\/tickets$/, async ({ req, url }) => [200, { tickets: supportService.list(auth(req, any), url.searchParams.get('status')) }]],
    ['GET', /^\/tickets\/([\w-]+)$/, async ({ req, params }) => [200, { ticket: supportService.get(auth(req, any), params[0]) }]],
    ['POST', /^\/tickets\/([\w-]+)\/messages$/, async ({ req, params, body }) => [201, { message: supportService.addMessage(auth(req, any), params[0], body.text) }]],
    ['POST', /^\/tickets\/([\w-]+)\/claim$/, async ({ req, params }) => [200, { ticket: supportService.claim(auth(req, ['support', 'admin']), params[0]) }]],
    ['POST', /^\/tickets\/([\w-]+)\/resolve$/, async ({ req, params, body }) => [200, { ticket: supportService.resolve(auth(req, ['support', 'admin']), params[0], body.note) }]],
  ];

  const server = http.createServer(async (req, res) => {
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
      const body = req.method === 'POST' ? await readJson(req) : {};
      [status, payload] = await route[2]({ req, params, body, url });
    } catch (err) {
      if (err instanceof HttpError) { status = err.status; payload = { error: { code: err.code, message: err.message } }; }
      else { status = 500; payload = { error: { code: 'INTERNAL', message: 'Something went wrong' } }; log({ service: serviceName, requestId, level: 'error', message: err.message }); }
    }
    res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(payload));
    log({ service: serviceName, requestId, method: req.method, path: req.url, status, ms: Date.now() - started });
  });

  attach(server, {
    path: '/ws',
    authenticate: (url) => verifyToken(url.searchParams.get('token'), jwtSecret),
    onConnection: (conn) => supportService.connect(conn),
  });
  return server;
}
module.exports = { createApp, log };
