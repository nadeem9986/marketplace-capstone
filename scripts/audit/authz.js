'use strict';
// Does the API stop one user from touching another user's things?
// Talks to the gateway over HTTP, the way any client can.
const API = process.env.AUTHZ_API || 'http://127.0.0.1:8090/api';
const PW = 'Authz@12345';
const stamp = Date.now();
const rows = [];

async function call(method, path, { token, body, headers } = {}) {
  const h = { ...(body ? { 'content-type': 'application/json' } : {}), ...(headers || {}) };
  if (token) h.authorization = `Bearer ${token}`;
  const r = await fetch(`${API}${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  const text = await r.text();
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 120) }; }
  return { status: r.status, json };
}

async function signup(name, role, { approve } = {}) {
  const email = `${role}.${stamp}.${Math.random().toString(36).slice(2, 6)}@authz.local`;
  const reg = await call('POST', '/users/register', { body: { name, email, password: PW, role } });
  const user = reg.json && reg.json.user;
  if (approve) {
    const ok = await call('POST', `/users/sellers/${user.id}/approve`, { token: approve });
    if (ok.status !== 200) throw new Error(`could not approve ${email}: ${ok.status} ${JSON.stringify(ok.json)}`);
  }
  const login = await call('POST', '/users/login', { body: { email, password: PW } });
  if (!login.json || !login.json.token) throw new Error(`no token for ${email}: ${JSON.stringify(login.json)}`);
  return { email, token: login.json.token, user: login.json.user };
}

async function login(email, password) {
  const r = await call('POST', '/users/login', { body: { email, password } });
  if (!r.json || !r.json.token) throw new Error(`login failed ${email}: ${JSON.stringify(r.json)}`);
  return { email, token: r.json.token, user: r.json.user };
}

function check(name, got, want) {
  const ok = want.includes(got);
  rows.push({ name, got, want: want.join('/'), ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  -> ${got} (want ${want.join('/')})`);
}

function b64(o) { return Buffer.from(JSON.stringify(o)).toString('base64url'); }

(async () => {
  const health = await call('GET', '/users/health');
  if (health.status !== 200) throw new Error('stack is not up');
  const A = await signup('Authz A', 'customer');
  const B = await signup('Authz B', 'customer');
  const admin = await login('admin@demo.local', 'Demo@12345');
  const S2 = await signup('Authz Seller B', 'seller', { approve: admin.token });
  const seller = await login('seller@demo.local', 'Demo@12345');
  const support = await login('support@demo.local', 'Demo@12345');
  const prod = await call('GET', '/products?limit=30&inStock=true');
  // Products with sizes or colours need a variant picked; take one that does not.
  const product = prod.json.products.find((p) => !p.variants || p.variants.length === 0) || prod.json.products[0];

  // A buys one of the demo seller's products and pays for it.
  await call('POST', '/orders/cart/items', { token: A.token, body: { productId: product.id, qty: 2 } });
  const made = await call('POST', '/orders', { token: A.token, body: { shippingAddress: { line1: '1 Authz Rd', city: 'Bengaluru', state: 'KA', pincode: '560001' } } });
  const orderId = made.json && made.json.order && made.json.order.id;
  if (!orderId) throw new Error(`no order: ${JSON.stringify(made.json)}`);
  await call('POST', '/payments/create', { token: A.token, body: { orderId } });
  await call('POST', '/payments/mock-pay', { token: A.token, body: { orderId } });
  const ticket = await call('POST', '/support/tickets', { token: A.token, body: { subject: 'Authz ticket', message: 'mine' } });
  const ticketId = ticket.json && (ticket.json.ticket ? ticket.json.ticket.id : ticket.json.id);
  // The seller ships it and it arrives, so a return is allowed at all.
  const o1 = await call('GET', `/orders/${orderId}`, { token: A.token });
  const itemId = o1.json && o1.json.order && o1.json.order.items && o1.json.order.items[0] && o1.json.order.items[0].id;
  await call('PUT', `/orders/${orderId}/seller-status`, { token: seller.token, body: { status: 'shipped' } });
  await call('PUT', `/orders/${orderId}/seller-status`, { token: seller.token, body: { status: 'delivered' } });
  const ret = await call('POST', `/orders/${orderId}/returns`, { token: A.token, body: { items: [{ itemId, qty: 1 }], reason: 'changed mind' } });
  const returnId = ret.json && (ret.json.return ? ret.json.return.id : ret.json.id);
  if (!returnId) console.log(`  (return request answered ${ret.status}: ${JSON.stringify(ret.json).slice(0, 200)})`);
  console.log(`setup: order ${orderId}, ticket ${ticketId}, return ${returnId}, product ${product.id} (seller ${product.sellerId || '?'})`);

  // --- one customer reaching for another customer's order
  check('B reads A\'s order', (await call('GET', `/orders/${orderId}`, { token: B.token })).status, [403, 404]);
  check('B cancels A\'s order', (await call('POST', `/orders/${orderId}/cancel`, { token: B.token })).status, [403, 404]);
  check('B asks for a return on A\'s order', (await call('POST', `/orders/${orderId}/returns`, { token: B.token, body: { qty: 1, reason: 'x' } })).status, [403, 404]);
  check('B reads A\'s return', (await call('GET', `/orders/returns/${returnId}`, { token: B.token })).status, [403, 404]);
  check('B reads A\'s invoice', (await call('GET', `/payments/invoice/${orderId}`, { token: B.token })).status, [403, 404]);
  check('B reads A\'s payment record', (await call('GET', `/payments/order/${orderId}`, { token: B.token })).status, [403, 404]);
  check('B reads A\'s support ticket', (await call('GET', `/support/tickets/${ticketId}`, { token: B.token })).status, [403, 404]);
  check('B writes into A\'s support ticket', (await call('POST', `/support/tickets/${ticketId}/messages`, { token: B.token, body: { body: 'hello from B' } })).status, [403, 404]);
  check('B resolves A\'s support ticket', (await call('POST', `/support/tickets/${ticketId}/resolve`, { token: B.token, body: { resolution: 'nope' } })).status, [403, 404]);

  // --- a customer reaching for staff/seller views
  check('B reads the seller order list', (await call('GET', '/orders/seller/mine', { token: B.token })).status, [403]);
  check('B reads every order', (await call('GET', '/orders/admin/all', { token: B.token })).status, [403]);
  check('B reads every return', (await call('GET', '/orders/returns/all', { token: B.token })).status, [403]);
  check('B reads the user list', (await call('GET', '/users/users', { token: B.token })).status, [403]);
  check('B approves a seller', (await call('POST', `/users/sellers/${S2.user.id}/approve`, { token: B.token })).status, [403, 404]);
  check('B reads the seller analytics', (await call('GET', '/support/analytics/seller', { token: B.token })).status, [403]);

  // --- one seller reaching for another seller's product and orders
  check('B(seller) edits the demo seller\'s product', (await call('PUT', `/products/${product.id}`, { token: S2.token, body: { price: 1 } })).status, [403, 404]);
  check('B(seller) deletes the demo seller\'s product', (await call('DELETE', `/products/${product.id}`, { token: S2.token })).status, [403, 404]);
  check('B(seller) moves A\'s order along', (await call('PUT', `/orders/${orderId}/seller-status`, { token: S2.token, body: { status: 'shipped' } })).status, [403, 404]);
  check('B(seller) answers A\'s return', (await call('PUT', `/orders/returns/${returnId}/seller`, { token: S2.token, body: { decision: 'approve' } })).status, [403, 404]);
  check('B(seller) reads A\'s order', (await call('GET', `/orders/${orderId}`, { token: S2.token })).status, [403, 404]);

  // --- no token, bad token, forged token
  check('no token reads orders', (await call('GET', '/orders')).status, [401]);
  check('no token reads a wishlist', (await call('GET', '/products/wishlist')).status, [401]);
  check('garbage token reads orders', (await call('GET', '/orders', { token: 'not.a.token' })).status, [401]);
  const tampered = A.token.slice(0, -2) + (A.token.endsWith('aa') ? 'bb' : 'aa');
  check('tampered token reads A\'s order', (await call('GET', `/orders/${orderId}`, { token: tampered })).status, [401]);
  const [h, p] = A.token.split('.');
  const noneToken = `${b64({ alg: 'none', typ: 'JWT' })}.${p}.`;
  check('alg=none token reads A\'s order', (await call('GET', `/orders/${orderId}`, { token: noneToken })).status, [401]);
  const forged = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), role: 'admin', sub: 'demo-admin' })}.${A.token.split('.')[2]}`;
  check('forged admin claim reads every order', (await call('GET', '/orders/admin/all', { token: forged })).status, [401]);

  // --- internal service routes from outside
  check('outside call to the internal order list', (await call('GET', '/orders/internal/orders')).status, [401, 403, 404]);
  check('outside call with a guessed internal key', (await call('GET', '/orders/internal/orders', { headers: { 'x-internal-key': 'guess' } })).status, [401, 403, 404]);
  check('outside call to internal stock reserve', (await call('POST', '/products/internal/stock/reserve', { body: { items: [] } })).status, [401, 403, 404]);

  // --- can a signup hand itself a role it should not have?
  const escEmail = `esc.${stamp}@authz.local`;
  const escReg = await call('POST', '/users/register', { body: { name: 'Esc', email: escEmail, password: PW, role: 'admin' } });
  check('a signup that asks for the admin role is refused', escReg.status, [400]);
  const esc2 = await signup('Esc customer', 'customer');
  check('a plain signup gets the customer role', esc2.user && esc2.user.role === 'customer' ? 200 : 201, [200]);
  const me = await call('PUT', '/users/me', { token: esc2.token, body: { role: 'admin', name: 'Esc customer' } });
  check('PUT /users/me cannot promote itself', me.json && me.json.user && me.json.user.role === 'admin' ? 201 : 200, [200]);
  check('the self-edited account still cannot read every order', (await call('GET', '/orders/admin/all', { token: esc2.token })).status, [403]);
  check('the self-edited account still cannot read every return', (await call('GET', '/orders/returns/all', { token: esc2.token })).status, [403]);

  // --- lists must not carry other people's rows
  const bOrders = await call('GET', '/orders', { token: B.token });
  const bOrderIds = ((bOrders.json && bOrders.json.orders) || []).map((o) => o.id);
  check('B\'s own order list leaves A\'s order out', bOrderIds.includes(orderId) ? 201 : 200, [200]);
  const bReturns = await call('GET', '/orders/returns/mine', { token: B.token });
  const bReturnIds = ((bReturns.json && bReturns.json.returns) || []).map((r) => r.id);
  check('B\'s return list leaves A\'s return out', bReturnIds.includes(returnId) ? 201 : 200, [200]);
  const bTickets = await call('GET', '/support/tickets', { token: B.token });
  const bTicketIds = ((bTickets.json && bTickets.json.tickets) || []).map((t) => t.id);
  check('B\'s ticket list leaves A\'s ticket out', bTicketIds.includes(ticketId) ? 201 : 200, [200]);

  // --- a seller's own dashboard must not carry another seller's sales
  const sAnalytics = await call('GET', '/support/analytics/seller', { token: S2.token });
  const sRows = (sAnalytics.json && (sAnalytics.json.sellers || sAnalytics.json.rows || sAnalytics.json.analytics)) || sAnalytics.json;
  const sRevenue = JSON.stringify(sRows).includes('demo-seller') ? 201 : 200;
  check('a new seller\'s dashboard shows none of the demo seller\'s sales', sRevenue, [200]);

  // --- customer-only and staff-only doors
  check('B claims A\'s ticket as staff', (await call('POST', `/support/tickets/${ticketId}/claim`, { token: B.token })).status, [403]);
  check('B lists the support queue as a customer', (await call('GET', '/support/stats', { token: B.token })).status, [403]);
  check('B adds a category', (await call('POST', '/products/categories', { token: B.token, body: { name: 'Authz cat' } })).status, [403]);
  check('B changes the return window', (await call('PUT', '/orders/settings', { token: B.token, body: { returnWindowDays: 3650 } })).status, [403]);
  check('B adds a product as a customer', (await call('POST', '/products', { token: B.token, body: { name: 'Authz product', price: 10, categoryId: 'x', stock: 1 } })).status, [403]);
  check('B reviews a product they never bought', (await call('POST', `/products/${product.id}/reviews`, { token: B.token, body: { rating: 5, title: 'fake', body: 'never bought it' } })).status, [403]);

  // --- positive controls: the right people do get in
  check('A reads their own order', (await call('GET', `/orders/${orderId}`, { token: A.token })).status, [200]);
  check('the demo seller sees the order for their product', (await call('GET', '/orders/seller/mine', { token: seller.token })).status, [200]);
  check('the admin sees every order', (await call('GET', '/orders/admin/all', { token: admin.token })).status, [200]);
  check('support reads A\'s ticket', (await call('GET', `/support/tickets/${ticketId}`, { token: support.token })).status, [200]);
  check('the demo seller answers the return', (await call('PUT', `/orders/returns/${returnId}/seller`, { token: seller.token, body: { decision: 'approve', note: 'ok' } })).status, [200, 409]);

  const bad = rows.filter((r) => !r.ok);
  console.log(`\n${rows.length - bad.length}/${rows.length} as expected`);
  if (bad.length) { console.log('UNEXPECTED:'); for (const b of bad) console.log(` - ${b.name}: got ${b.got}, wanted ${b.want}`); process.exitCode = 1; }
})().catch((e) => { console.error('PROBE ERROR', e.message); process.exitCode = 2; });
