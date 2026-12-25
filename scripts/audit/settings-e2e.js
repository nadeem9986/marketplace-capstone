'use strict';
// Do the admin's settings actually change what happens next? Tax, shipping threshold and the
// return window, end to end: change one, then buy or return something and read the numbers.
const API = process.env.SET_API || 'http://127.0.0.1:8090/api';
const PW = 'Set@12345';
const stamp = Date.now();
const rows = [];
function check(name, ok, detail) { rows.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`); }

async function call(method, path, { token, body } = {}) {
  const r = await fetch(`${API}${path}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
}
async function signup(role) {
  const email = `${role}.set.${stamp}.${Math.random().toString(36).slice(2, 5)}@set.local`;
  await call('POST', '/users/register', { body: { name: 'Set', email, password: PW, role } });
  const l = await call('POST', '/users/login', { body: { email, password: PW } });
  return l.body.token;
}

(async () => {
  const admin = (await call('POST', '/users/login', { body: { email: 'admin@demo.local', password: 'Demo@12345' } })).body.token;
  const seller = (await call('POST', '/users/login', { body: { email: 'seller@demo.local', password: 'Demo@12345' } })).body.token;
  const cust = await signup('customer');
  const before = (await call('GET', '/orders/settings')).body.settings;

  const prods = (await call('GET', '/products?limit=30&inStock=true')).body.products;
  // this script places two orders, and audit runs leave the in-memory store short of stock:
  // pick a plain item with room for both, and say so plainly if there is none
  const plain = prods.find((p) => (!p.variants || !p.variants.length) && p.price < 900 && (p.stock == null || p.stock >= 10))
    || prods.find((p) => (!p.variants || !p.variants.length) && (p.stock == null || p.stock >= 2))
    || prods.find((p) => !p.variants || !p.variants.length);
  if (!plain) throw new Error('no plain product to order; the store has none in stock');

  // --- tax: 18% -> 40%, and the cart total must follow
  await call('POST', '/orders/cart/items', { token: cust, body: { productId: plain.id, qty: 1 } });
  const cartBefore = (await call('GET', '/orders/cart', { token: cust })).body;
  const taxAt18 = cartBefore.summary.tax;
  await call('PUT', '/orders/settings', { token: admin, body: { taxPercent: 40 } });
  const cartAfter = (await call('GET', '/orders/cart', { token: cust })).body;
  const taxAt40 = cartAfter.summary.tax;
  const expectTax = Math.round(plain.price * 0.4 * 100) / 100;
  check('tax change reaches an open cart', Math.abs(taxAt40 - expectTax) < 1 && taxAt40 !== taxAt18,
    `₹${taxAt18} at 18%, ₹${taxAt40} at 40% (expected ₹${expectTax}) for a ₹${plain.price} item`);

  // --- shipping: raise the free-shipping threshold above the item, shipping must come back
  const shipBefore = cartAfter.summary.shipping;
  // "free shipping over X": lower X and the charge goes away, raise it and the charge comes back
  await call('PUT', '/orders/settings', { token: admin, body: { freeShippingOver: 1 } });
  const freeCart = (await call('GET', '/orders/cart', { token: cust })).body;
  await call('PUT', '/orders/settings', { token: admin, body: { freeShippingOver: 1000000 } });
  const chargedCart = (await call('GET', '/orders/cart', { token: cust })).body;
  const cartShip = chargedCart;
  check('free-shipping threshold reaches an open cart', freeCart.summary.shipping === 0 && chargedCart.summary.shipping > 0,
    `shipping ₹${shipBefore} at the default threshold, ₹${freeCart.summary.shipping} with free shipping over ₹1, ₹${chargedCart.summary.shipping} with it out of reach`);

  // --- and the order that gets placed carries the same numbers
  const made = await call('POST', '/orders', { token: cust, body: { shippingAddress: { line1: '1 Set Rd', city: 'Bengaluru', state: 'KA', pincode: '560001' } } });
  const order = made.body.order;
  const cartTotal = cartShip.summary.total;
  check('the placed order totals what the cart promised', Math.abs(order.total - cartTotal) < 0.01, `order ₹${order.total}, cart ₹${cartTotal}`);

  // --- put the numbers back before testing the return window
  await call('PUT', '/orders/settings', { token: admin, body: { taxPercent: before.taxPercent, freeShippingOver: before.freeShippingOver } });

  // --- return window: deliver the order, then close the window and try to return
  await call('POST', '/payments/create', { token: cust, body: { orderId: order.id } });
  await call('POST', '/payments/mock-pay', { token: cust, body: { orderId: order.id } });
  await call('PUT', `/orders/${order.id}/seller-status`, { token: seller, body: { status: 'shipped' } });
  await call('PUT', `/orders/${order.id}/seller-status`, { token: seller, body: { status: 'delivered' } });
  const itemId = (await call('GET', `/orders/${order.id}`, { token: cust })).body.order.items[0].id;
  const openWindow = await call('POST', `/orders/${order.id}/returns`, { token: cust, body: { items: [{ itemId, qty: 1 }], reason: 'testing the window' } });
  check('a return inside the window is accepted', openWindow.status === 201, `status ${openWindow.status}`);

  // a second order, delivered, then the window is shut to zero days
  const addSecond = await call('POST', '/orders/cart/items', { token: cust, body: { productId: plain.id, qty: 1 } });
  if (addSecond.status !== 200 && addSecond.status !== 201) throw new Error(`second add to cart failed: ${addSecond.status} ${JSON.stringify(addSecond.body)}`);
  const madeSecond = await call('POST', '/orders', { token: cust, body: { shippingAddress: { line1: '2 Set Rd', city: 'Bengaluru', state: 'KA', pincode: '560001' } } });
  const second = madeSecond.body.order;
  if (!second) throw new Error(`second order was not created: ${madeSecond.status} ${JSON.stringify(madeSecond.body)}`);
  await call('POST', '/payments/create', { token: cust, body: { orderId: second.id } });
  await call('POST', '/payments/mock-pay', { token: cust, body: { orderId: second.id } });
  await call('PUT', `/orders/${second.id}/seller-status`, { token: seller, body: { status: 'shipped' } });
  await call('PUT', `/orders/${second.id}/seller-status`, { token: seller, body: { status: 'delivered' } });
  const secondItem = (await call('GET', `/orders/${second.id}`, { token: cust })).body.order.items[0].id;
  await call('PUT', '/orders/settings', { token: admin, body: { returnWindowDays: 0 } });
  const closed = await call('POST', `/orders/${second.id}/returns`, { token: cust, body: { items: [{ itemId: secondItem, qty: 1 }], reason: 'testing the window' } });
  const code = closed.body && closed.body.error && closed.body.error.code;
  check('a zero-day window refuses the return', closed.status === 409 && code === 'WINDOW_CLOSED', `status ${closed.status}, code ${code}`);

  // --- put everything back, and prove it took
  await call('PUT', '/orders/settings', { token: admin, body: { taxPercent: before.taxPercent, freeShippingOver: before.freeShippingOver, returnWindowDays: before.returnWindowDays } });
  const after = (await call('GET', '/orders/settings')).body.settings;
  const same = JSON.stringify(after) === JSON.stringify(before);
  check('the settings are back where they started', same, `${JSON.stringify(before)} -> ${JSON.stringify(after)}`);

  // --- and a non-admin cannot change them (checked again here because the stakes are the money)
  const custTry = await call('PUT', '/orders/settings', { token: cust, body: { taxPercent: 0 } });
  check('a customer cannot set the tax', custTry.status === 403, `status ${custTry.status}`);

  const bad = rows.filter((r) => !r.ok);
  console.log(`\n${rows.length - bad.length}/${rows.length} as expected`);
  if (bad.length) process.exitCode = 1;
})().catch((e) => { console.error('SETTINGS ERROR', e.message); process.exitCode = 2; });
