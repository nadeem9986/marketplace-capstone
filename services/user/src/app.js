'use strict';
// API layer: turns HTTP requests into service calls. Includes the role check (middleware).
const http = require('node:http');
const crypto = require('node:crypto');
const { verifyToken } = require('./jwt');
const { HttpError, bad, unauthorized, forbidden, notFound } = require('./errors');

function log(fields) {
  console.log(JSON.stringify({ time: new Date().toISOString(), ...fields }));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 100_000) reject(bad('BODY_TOO_LARGE', 'Request body is too large'));
    });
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
      } catch {
        reject(bad('INVALID_JSON', 'Body must be valid JSON'));
      }
    });
  });
}

function createApp({ userService, jwtSecret, serviceName = 'user-service', loginLimit = { max: 10, windowMs: 60_000 } }) {
  // Simple login rate limit per IP: protects against password guessing.
  const attempts = new Map();
  function checkLoginRate(ip) {
    const now = Date.now();
    const recent = (attempts.get(ip) || []).filter((t) => now - t < loginLimit.windowMs);
    if (recent.length >= loginLimit.max) throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'Too many login attempts. Try again in a minute.');
    recent.push(now);
    attempts.set(ip, recent);
  }

  function auth(req, roles) {
    const header = req.headers.authorization || '';
    const payload = verifyToken(header.startsWith('Bearer ') ? header.slice(7) : '', jwtSecret);
    if (!payload) throw unauthorized('Login required or token expired');
    if (roles && !roles.includes(payload.role)) throw forbidden('FORBIDDEN', 'Your role cannot do this');
    return payload;
  }

  // Each route: [method, regex, handler(ctx)]. ctx has req, params, body, url.
  const routes = [
    ['GET', /^\/health$/, async () => [200, { status: 'ok', service: serviceName, time: new Date().toISOString() }]],

    ['POST', /^\/register$/, async ({ body }) => [201, { user: await userService.register(body) }]],

    ['POST', /^\/login$/, async ({ req, body }) => {
      checkLoginRate(req.socket.remoteAddress || 'unknown');
      return [200, await userService.login(body)];
    }],

    ['GET', /^\/me$/, async ({ req }) => [200, { user: await userService.getUser(auth(req).sub) }]],
    ['PUT', /^\/me$/, async ({ req, body }) => [200, { user: await userService.updateProfile(auth(req).sub, body) }]],
    ['POST', /^\/me\/addresses$/, async ({ req, body }) => [201, { address: await userService.addAddress(auth(req).sub, body) }]],
    ['DELETE', /^\/me\/addresses\/([\w-]+)$/, async ({ req, params }) => {
      await userService.removeAddress(auth(req).sub, params[0]);
      return [204, null];
    }],

    // Admin only
    ['GET', /^\/users$/, async ({ req, url }) => {
      auth(req, ['admin']);
      return [200, { users: await userService.listUsers({ role: url.searchParams.get('role') || undefined, status: url.searchParams.get('status') || undefined }) }];
    }],
    ['PATCH', /^\/users\/([\w-]+)\/status$/, async ({ req, params, body }) => {
      const admin = auth(req, ['admin']);
      return [200, { user: await userService.setStatus(admin.sub, params[0], body.status) }];
    }],
    ['POST', /^\/sellers\/([\w-]+)\/approve$/, async ({ req, params }) => {
      auth(req, ['admin']);
      return [200, { user: await userService.approveSeller(params[0]) }];
    }],

    // Other services call this to check a token (they can also verify it themselves with JWT_SECRET)
    ['GET', /^\/verify$/, async ({ req }) => {
      const p = auth(req);
      return [200, { userId: p.sub, role: p.role }];
    }],
  ];

  return http.createServer(async (req, res) => {
    const requestId = req.headers['x-request-id'] || crypto.randomUUID();
    const started = Date.now();
    res.setHeader('x-request-id', requestId);
    let status;
    let payload;
    try {
      const url = new URL(req.url, 'http://localhost');
      const matches = routes.filter(([, re]) => re.test(url.pathname));
      if (matches.length === 0) throw notFound('No such route');
      const route = matches.find(([m]) => m === req.method);
      if (!route) throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
      const params = url.pathname.match(route[1]).slice(1);
      const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readJson(req) : {};
      [status, payload] = await route[2]({ req, params, body, url });
    } catch (err) {
      if (err instanceof HttpError) {
        status = err.status;
        payload = { error: { code: err.code, message: err.message } };
      } else {
        status = 500;
        payload = { error: { code: 'INTERNAL', message: 'Something went wrong' } };
        log({ service: serviceName, requestId, level: 'error', message: err.message });
      }
    }
    if (payload === null) {
      res.writeHead(status);
      res.end();
    } else {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    }
    log({ service: serviceName, requestId, method: req.method, path: req.url, status, ms: Date.now() - started });
  });
}

module.exports = { createApp, log };
