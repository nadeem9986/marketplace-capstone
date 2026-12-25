'use strict';
// Poke the API with bad input. Anything that answers 500 is a defect: a client's mistake
// should be a 400 with a code, never a crash.
const API = process.env.FUZZ_API || 'http://127.0.0.1:8090/api';
const stamp = Date.now();
const PW = 'Fuzz@12345';
const out = [];

async function raw(method, path, { token, body, headers, text } = {}) {
  const h = { ...(headers || {}) };
  let payload;
  if (text !== undefined) payload = text;
  else if (body !== undefined) { h['content-type'] = h['content-type'] || 'application/json'; payload = JSON.stringify(body); }
  if (token) h.authorization = `Bearer ${token}`;
  const t0 = Date.now();
  let status = 0, bodyText = '';
  try {
    const r = await fetch(`${API}${path}`, { method, headers: h, body: payload });
    status = r.status; bodyText = await r.text();
  } catch (e) { status = -1; bodyText = String(e.message); }
  const ms = Date.now() - t0;
  let code = '';
  try { const j = JSON.parse(bodyText); code = (j.error && j.error.code) || ''; } catch { code = bodyText.slice(0, 60).replace(/\s+/g, ' '); }
  return { status, code, ms, len: bodyText.length, bodyText };
}

function record(label, r, note) {
  const bad = r.status >= 500 || r.status === -1;
  out.push({ label, status: r.status, code: r.code, ms: r.ms, bad, note });
  console.log(`${bad ? 'CRASH' : 'ok   '}  ${String(r.status).padEnd(4)} ${label}${r.code ? '  [' + r.code + ']' : ''}`);
}

async function signup(role) {
  const email = `${role}.fuzz.${stamp}.${Math.random().toString(36).slice(2, 6)}@fuzz.local`;
  await raw('POST', '/users/register', { body: { name: 'Fuzz', email, password: PW, role } });
  return email;
}

(async () => {
  const health = await raw('GET', '/users/health');
  if (health.status !== 200) { console.error('stack is not up'); process.exit(2); }
  const custEmail = await signup('customer');
  const cust = (await raw('POST', '/users/login', { body: { email: custEmail, password: PW } })).bodyText;
  const ct = JSON.parse(cust).token;
  const adminEmail = 'admin@demo.local';
  const admin = JSON.parse((await raw('POST', '/users/login', { body: { email: adminEmail, password: 'Demo@12345' } })).bodyText).token;
  const seller = JSON.parse((await raw('POST', '/users/login', { body: { email: 'seller@demo.local', password: 'Demo@12345' } })).bodyText).token;

  // --- signup and login
  for (const [label, body] of [
    ['signup: empty body', {}],
    ['signup: no password', { name: 'x', email: `a${stamp}@f.local` }],
    ['signup: password is a number', { name: 'x', email: `b${stamp}@f.local`, password: 12345678 }],
    ['signup: email is an object', { name: 'x', email: { $ne: null }, password: PW }],
    ['signup: email with no @', { name: 'x', email: 'not-an-email', password: PW }],
    ['signup: 5k-char name', { name: 'n'.repeat(5000), email: `c${stamp}@f.local`, password: PW }],
    ['signup: unicode name', { name: 'आदित्य 🚀 ñ', email: `d${stamp}@f.local`, password: PW }],
    ['signup: role is an array', { name: 'x', email: `e${stamp}@f.local`, password: PW, role: ['admin'] }],
    ['signup: role is sql-ish', { name: 'x', email: `f${stamp}@f.local`, password: PW, role: "' OR 1=1 --" }],
    ['signup: nulls everywhere', { name: null, email: null, password: null }],
    ['signup: __proto__ key', { name: 'x', email: `g${stamp}@f.local`, password: PW, __proto__: { role: 'admin' } }],
    ['login: password is an object', { email: custEmail, password: { $gt: '' } }],
    ['login: email missing', { password: PW }],
    ['login: 10k-char password', { email: custEmail, password: 'p'.repeat(10000) }],
  ]) record(label, await raw('POST', '/users/register'.replace('/register', label.startsWith('login') ? '/login' : '/register'), { body }));

  // --- bodies that are not JSON at all
  record('signup: broken JSON', await raw('POST', '/users/register', { text: '{"name":', headers: { 'content-type': 'application/json' } }));
  record('signup: JSON null', await raw('POST', '/users/register', { text: 'null', headers: { 'content-type': 'application/json' } }));
  record('signup: JSON array', await raw('POST', '/users/register', { text: '[]', headers: { 'content-type': 'application/json' } }));
  record('signup: text/plain body', await raw('POST', '/users/register', { text: 'name=x', headers: { 'content-type': 'text/plain' } }));
  record('signup: 300k-char body', await raw('POST', '/users/register', { text: JSON.stringify({ name: 'x'.repeat(300000), email: `h${stamp}@f.local`, password: PW }), headers: { 'content-type': 'application/json' } }));

  // --- product listing and search
  for (const [label, path] of [
    ['products: limit=abc', '/products?limit=abc'],
    ['products: limit=-5', '/products?limit=-5'],
    ['products: limit=1e9', '/products?limit=1000000000'],
    ['products: page=99999', '/products?page=99999'],
    ['products: price min>max', '/products?minPrice=99999&maxPrice=1'],
    ['products: price=abc', '/products?minPrice=abc&maxPrice=xyz'],
    ['products: q is sql-ish', "/products?q=%27%20OR%201%3D1%20--"],
    ['products: q is mongo-ish', '/products?q[$ne]=null'],
    ['products: category $ne', '/products?categoryId[$ne]=null'],
    ['products: sort=DROP', '/products?sort=DROP%20TABLE'],
    ['products: huge q', '/products?q=' + 'a'.repeat(5000)],
  ]) record(label, await raw('GET', path));

  // --- product ids that do not exist or are not ids
  for (const id of ['nope', '../../etc/passwd', '%00', '1;DROP TABLE products', 'x'.repeat(300)]) {
    record(`product: GET /products/${id.slice(0, 20)}`, await raw('GET', `/products/${encodeURIComponent(id)}`));
  }
  record('product: reviews of a made-up id', await raw('GET', '/products/nope/reviews'));
  record('product: related of a made-up id', await raw('GET', '/products/nope/related'));

  // --- adding to the cart
  const prods = JSON.parse((await raw('GET', '/products?limit=30&inStock=true')).bodyText).products || [];
  const plain = prods.find((p) => !p.variants || !p.variants.length) || prods[0];
  for (const [label, body] of [
    ['cart: qty 0', { productId: plain.id, qty: 0 }],
    ['cart: qty -3', { productId: plain.id, qty: -3 }],
    ['cart: qty 1.5', { productId: plain.id, qty: 1.5 }],
    ['cart: qty "two"', { productId: plain.id, qty: 'two' }],
    ['cart: qty 1e9', { productId: plain.id, qty: 1000000000 }],
    ['cart: qty null', { productId: plain.id, qty: null }],
    ['cart: no productId', { qty: 1 }],
    ['cart: productId is an object', { productId: { $ne: null }, qty: 1 }],
    ['cart: productId does not exist', { productId: 'nope', qty: 1 }],
    ['cart: empty body', {}],
  ]) record(label, await raw('POST', '/orders/cart/items', { token: ct, body }));
  record('cart: PUT qty "two"', await raw('PUT', '/orders/cart/items/nope', { token: ct, body: { qty: 'two' } }));

  // --- placing an order
  for (const [label, body] of [
    ['order: no shipping address', {}],
    ['order: address is a string', { shippingAddress: 'Bengaluru' }],
    ['order: pincode is an object', { shippingAddress: { line1: 'x', city: 'y', state: 'z', pincode: { $ne: 1 } } }],
    ['order: 5k-char address', { shippingAddress: { line1: 'x'.repeat(5000), city: 'y', state: 'z', pincode: '560001' } }],
  ]) record(label, await raw('POST', '/orders', { token: ct, body }));

  // --- reviews
  for (const [label, body] of [
    ['review: rating 0', { rating: 0, title: 't', body: 'b' }],
    ['review: rating 6', { rating: 6, title: 't', body: 'b' }],
    ['review: rating "five"', { rating: 'five', title: 't', body: 'b' }],
    ['review: rating null', { rating: null, title: 't', body: 'b' }],
    ['review: 50k-char body', { rating: 5, title: 't', body: 'b'.repeat(50000) }],
  ]) record(label, await raw('POST', `/products/${plain.id}/reviews`, { token: ct, body }));

  // --- support
  for (const [label, body] of [
    ['ticket: empty', {}],
    ['ticket: subject is an array', { subject: ['a'], message: 'm' }],
    ['ticket: 50k-char message', { subject: 's', message: 'm'.repeat(50000) }],
  ]) record(label, await raw('POST', '/support/tickets', { token: ct, body }));

  // --- admin/seller routes with bad bodies
  record('admin: category name missing', await raw('POST', '/products/categories', { token: admin, body: {} }));
  record('admin: category name is an object', await raw('POST', '/products/categories', { token: admin, body: { name: { $ne: null } } }));
  record('admin: settings are a string', await raw('PUT', '/orders/settings', { token: admin, body: { returnWindowDays: 'soon' } }));
  record('admin: settings negative', await raw('PUT', '/orders/settings', { token: admin, body: { returnWindowDays: -1 } }));
  record('seller: product price is a string', await raw('POST', '/products', { token: seller, body: { name: 'Fuzz p', price: 'cheap', categoryId: 'nope', stock: 1 } }));
  record('seller: product price negative', await raw('POST', '/products', { token: seller, body: { name: 'Fuzz p', price: -5, categoryId: 'nope', stock: 1 } }));
  record('seller: product stock is an object', await raw('POST', '/products', { token: seller, body: { name: 'Fuzz p', price: 10, categoryId: 'nope', stock: { $ne: 1 } } }));
  record('seller: product name 50k', await raw('POST', '/products', { token: seller, body: { name: 'n'.repeat(50000), price: 10, categoryId: 'nope', stock: 1 } }));

  // --- the image upload: a file from somebody's disk is the most likely place to break
  const tinyPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const badBase64 = 'not-base64-at-all!!';
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
  const gif = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'binary').toString('base64');
  const html = Buffer.from('<html><body>hi</body></html>').toString('base64');
  for (const [label, body] of [
    ['image: empty body', {}],
    ['image: no base64', { filename: 'x.png', contentType: 'image/png' }],
    ['image: no content type', { filename: 'x.png', base64: tinyPng }],
    ['image: base64 is not base64', { filename: 'x.png', contentType: 'image/png', base64: badBase64 }],
    ['image: base64 is an object', { filename: 'x.png', contentType: 'image/png', base64: { $ne: null } }],
    ['image: gif refused', { filename: 'x.gif', contentType: 'image/gif', base64: gif }],
    ['image: html pretending to be png', { filename: 'x.png', contentType: 'image/png', base64: html }],
    ['image: svg refused', { filename: 'x.svg', contentType: 'image/svg+xml', base64: svg }],
    ['image: data URL instead of base64', { filename: 'x.png', contentType: 'image/png', base64: `data:image/png;base64,${tinyPng}` }],
    ['image: 10k-char filename', { filename: 'f'.repeat(10000) + '.png', contentType: 'image/png', base64: tinyPng }],
    ['image: 3MB of base64', { filename: 'big.png', contentType: 'image/png', base64: 'A'.repeat(3 * 1024 * 1024) }],
    ['image: as a customer', { filename: 'x.png', contentType: 'image/png', base64: tinyPng }],
  ]) record(label, await raw('POST', '/products/images', { token: label.includes('customer') ? ct : seller, body }));
  for (const id of ['nope', '../../etc/passwd', '%00', 'x'.repeat(200)]) {
    record(`image: GET /products/images/${id.slice(0, 16)}`, await raw('GET', `/products/images/${encodeURIComponent(id)}`));
  }

  // --- the support chat, and the invoice renderer
  const t = JSON.parse((await raw('POST', '/support/tickets', { token: ct, body: { subject: 'Fuzz ticket', message: 'hello' } })).bodyText);
  const tid = t && t.ticket && t.ticket.id;
  for (const [label, body] of [
    ['chat: empty text', {}],
    ['chat: text is an object', { body: { $ne: null } }],
    ['chat: 100k-char text', { body: 'm'.repeat(100000) }],
    ['chat: no such ticket', { body: 'hello' }],
  ]) record(label, await raw('POST', `/support/tickets/${label.includes('no such') ? 'nope' : tid}/messages`, { token: ct, body }));
  for (const id of ['nope', '%00', '../../etc/passwd']) {
    record(`invoice: ${id.slice(0, 16)}`, await raw('GET', `/payments/invoice/${encodeURIComponent(id)}`, { token: ct }));
    record(`invoice: ${id.slice(0, 16)} as nobody`, await raw('GET', `/payments/invoice/${encodeURIComponent(id)}`));
  }
  record('invoice: an order that was never paid', await raw('GET', `/payments/invoice/${'0'.repeat(36)}`, { token: ct }));

  // --- methods and paths that do not exist
  record('no such route', await raw('GET', '/nope/nope'));
  record('wrong method on orders', await raw('PATCH', '/orders', { token: ct, body: {} }));
  record('HEAD on a product', await raw('HEAD', `/products/${plain.id}`));

  const crashes = out.filter((r) => r.bad);
  console.log(`\n${out.length - crashes.length}/${out.length} answered without a crash`);
  if (crashes.length) {
    console.log('CRASHES (a 500 where a 400 belongs):');
    for (const c of crashes) console.log(` - ${c.label}: ${c.status} [${c.code}]`);
    process.exitCode = 1;
  }
})().catch((e) => { console.error('FUZZ ERROR', e.message); process.exitCode = 2; });
