'use strict';
// Tries the product flow through the gateway. Start the system first with `npm run dev`.
// Run:  node scripts/smoke-product.js        (Windows cmd and PowerShell)
const root = process.env.BASE || 'http://localhost:8080/api';
async function call(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(root + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : extra}`); if (!ok) failed++; };

(async () => {
  const stamp = Date.now();
  let r = await call('/products/health');
  check('product service health through gateway', r.status === 200 && r.body.service === 'product-service', JSON.stringify(r));

  // Dev demo admin (created by npm run dev).
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@demo.local';
  const adminPassword = process.env.ADMIN_PASSWORD || 'Demo@12345';
  r = await call('/users/login', { method: 'POST', body: { email: adminEmail, password: adminPassword } });
  check('admin login', r.status === 200 && !!r.body.token, JSON.stringify(r));
  const admin = r.body && r.body.token;

  const sellerEmail = `seller${stamp}@example.com`;
  r = await call('/users/register', { method: 'POST', body: { name: 'Smoke Seller', email: sellerEmail, password: 'Passw0rd!', role: 'seller' } });
  const sellerId = r.body && r.body.user && r.body.user.id;
  r = await call(`/users/sellers/${sellerId}/approve`, { method: 'POST', token: admin });
  check('admin approves seller', r.status === 200, JSON.stringify(r));
  r = await call('/users/login', { method: 'POST', body: { email: sellerEmail, password: 'Passw0rd!' } });
  const seller = r.body && r.body.token;
  check('seller login', !!seller, JSON.stringify(r));

  const custEmail = `cust${stamp}@example.com`;
  await call('/users/register', { method: 'POST', body: { name: 'Smoke Customer', email: custEmail, password: 'Passw0rd!' } });
  r = await call('/users/login', { method: 'POST', body: { email: custEmail, password: 'Passw0rd!' } });
  const customer = r.body && r.body.token;

  r = await call('/products/categories', { method: 'POST', token: admin, body: { name: `Fashion ${stamp}` } });
  check('admin creates category', r.status === 201, JSON.stringify(r));
  const cat = r.body && r.body.category;

  r = await call('/products', { method: 'POST', token: customer, body: { name: 'Nope', price: 1, categoryId: cat.id, stock: 1 } });
  check('customer cannot create product (403)', r.status === 403, JSON.stringify(r));

  r = await call('/products', { method: 'POST', token: seller, body: { name: `Blue Shirt ${stamp}`, description: 'Cotton', price: 499, categoryId: cat.id, stock: 10 } });
  check('seller creates product', r.status === 201, JSON.stringify(r));
  const product = r.body && r.body.product;

  r = await call(`/products?q=blue&category=${cat.id}&sort=price_asc`);
  check('search with query string through gateway', r.status === 200 && r.body.total === 1, JSON.stringify(r));

  r = await call(`/products/${product.id}`);
  check('get product by id', r.status === 200 && r.body.product.id === product.id);

  r = await call(`/products/${product.id}/reviews`, { method: 'POST', token: customer, body: { rating: 5, comment: 'Nice' } });
  check('review without buying is refused (verified purchase)', r.status === 403 && r.body.error.code === 'NOT_PURCHASED', JSON.stringify(r));

  r = await call(`/products/wishlist/${product.id}`, { method: 'PUT', token: customer });
  check('add to wishlist', r.status === 204, JSON.stringify(r));
  r = await call('/products/wishlist', { token: customer });
  check('wishlist lists it', r.status === 200 && r.body.products.length === 1);

  r = await call('/products/internal/stock/reserve', { method: 'POST', body: { items: [{ productId: product.id, qty: 1 }] } });
  check('internal stock endpoint is hidden from outsiders (404)', r.status === 404, JSON.stringify(r));

  r = await call(`/products/${product.id}`, { method: 'DELETE', token: seller });
  check('seller removes own product', r.status === 204);
  r = await call(`/products/${product.id}`);
  check('removed product is 404', r.status === 404);

  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll product checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('Smoke test crashed. Is `npm run dev` running?', e.message); process.exit(1); });
