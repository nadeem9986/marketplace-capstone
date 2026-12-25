'use strict';
// API layer: HTTP in, service calls out. Includes token and role checks.
// Through the gateway these paths start with /api/products (for example /api/products/categories).
const http = require('node:http');
const crypto = require('node:crypto');
const { verifyToken } = require('./jwt');
const { HttpError, bad, unauthorized, forbidden, notFound } = require('./errors');

function log(fields) { console.log(JSON.stringify({ time: new Date().toISOString(), ...fields })); }

function readJson(req, limit = 200_000) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > limit) reject(bad('BODY_TOO_LARGE', 'Request body is too large')); });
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

function createApp({ productService, jwtSecret, internalKey, serviceName = 'product-service' }) {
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

  // [method, path pattern, handler]. Specific paths come before /:id.
  const routes = [
    ['GET', /^\/health$/, async () => [200, { status: 'ok', service: serviceName, time: new Date().toISOString() }]],

    ['GET', /^\/categories$/, async () => [200, { categories: await productService.listCategories() }]],
    ['POST', /^\/categories$/, async ({ req, body }) => { auth(req, ['admin']); return [201, { category: await productService.createCategory(body) }]; }],
    ['PUT', /^\/categories\/([\w-]+)$/, async ({ req, params, body }) => { auth(req, ['admin']); return [200, { category: await productService.updateCategory(params[0], body) }]; }],
    ['DELETE', /^\/categories\/([\w-]+)$/, async ({ req, params }) => { auth(req, ['admin']); await productService.deleteCategory(params[0]); return [204, null]; }],

    // An uploaded image comes in as base64, so this route gets a much bigger body than the rest.
    ['POST', /^\/images$/, async ({ req, body }) => { auth(req, ['seller']); return [201, { image: await productService.uploadImage(body) }]; }],

    ['GET', /^\/trending$/, async () => [200, { products: await productService.trending() }]],
    ['GET', /^\/seller\/mine$/, async ({ req }) => [200, { products: await productService.sellerProducts(auth(req, ['seller']).sub) }]],

    ['GET', /^\/wishlist$/, async ({ req }) => [200, { products: await productService.wishlist(auth(req, ['customer']).sub) }]],
    ['PUT', /^\/wishlist\/([\w-]+)$/, async ({ req, params }) => { await productService.addWish(auth(req, ['customer']).sub, params[0]); return [204, null]; }],
    ['DELETE', /^\/wishlist\/([\w-]+)$/, async ({ req, params }) => { await productService.removeWish(auth(req, ['customer']).sub, params[0]); return [204, null]; }],

    ['POST', /^\/internal\/stock\/reserve$/, async ({ req, body }) => { internal(req); return [200, { reserved: await productService.reserveStock(body.items) }]; }],
    ['POST', /^\/internal\/stock\/release$/, async ({ req, body }) => { internal(req); await productService.releaseStock(body.items); return [204, null]; }],

    ['GET', /^\/$/, async ({ url }) => [200, await productService.search(q(url))]],
    ['POST', /^\/$/, async ({ req, body }) => [201, { product: await productService.createProduct(auth(req, ['seller']).sub, body) }]],
    ['GET', /^\/([\w-]+)\/related$/, async ({ params }) => [200, { products: await productService.related(params[0]) }]],
    ['GET', /^\/([\w-]+)\/reviews$/, async ({ params }) => [200, { reviews: await productService.listReviews(params[0]) }]],
    ['POST', /^\/([\w-]+)\/reviews$/, async ({ req, params, body }) => [201, { review: await productService.addReview(auth(req, ['customer']), params[0], body) }]],
    ['GET', /^\/([\w-]+)$/, async ({ params }) => [200, { product: await productService.getProduct(params[0]) }]],
    ['PUT', /^\/([\w-]+)$/, async ({ req, params, body }) => [200, { product: await productService.updateProduct(auth(req, ['seller', 'admin']), params[0], body) }]],
    ['DELETE', /^\/([\w-]+)$/, async ({ req, params }) => { await productService.removeProduct(auth(req, ['seller', 'admin']), params[0]); return [204, null]; }],
  ];

  return http.createServer(async (req, res) => {
    const requestId = req.headers['x-request-id'] || crypto.randomUUID();
    const started = Date.now();
    res.setHeader('x-request-id', requestId);
    let status; let payload;
    try {
      const url = new URL(req.url, 'http://localhost');
      // An uploaded image is bytes, not JSON, so it leaves before the JSON dispatcher.
      const imagePath = req.method === 'GET' && /^\/images\/([\w-]+)$/.exec(url.pathname);
      if (imagePath) {
        const img = await productService.getImage(imagePath[1]);
        const bytes = Buffer.isBuffer(img.bytes) ? img.bytes : Buffer.from(img.bytes.buffer || img.bytes);
        // nosniff: the stored bytes are served as the type we checked them for, and the browser
        // must not decide for itself that they are HTML.
        res.writeHead(200, { 'content-type': img.contentType, 'content-length': bytes.length, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' });
        res.end(bytes);
        log({ service: serviceName, requestId, method: req.method, path: req.url, status: 200, ms: Date.now() - started });
        return;
      }
      const matches = routes.filter(([, re]) => re.test(url.pathname));
      if (!matches.length) throw notFound('No such route');
      const route = matches.find(([m]) => m === req.method);
      if (!route) throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
      const params = url.pathname.match(route[1]).slice(1);
      const limit = url.pathname === '/images' ? 3_000_000 : 200_000;
      const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readJson(req, limit) : {};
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
