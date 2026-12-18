'use strict';
// Checks the live order stream through the gateway. Start the system first: npm run dev
// Run:  node scripts/smoke-live-order.js
// The stream is read with fetch and the Authorization header, exactly as the web app does it,
// because EventSource cannot send headers. Payment is marked the way the other smoke scripts
// do it, straight on the order service with the local dev key.
const root = process.env.BASE || 'http://localhost:8080/api';
const direct = process.env.ORDER_DIRECT || 'http://localhost:3003';
const devKey = process.env.INTERNAL_KEY || 'dev-only-internal-key-1234';

async function call(path, { method = 'GET', body, token, base = root, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : extra}`); if (!ok) failed++; };
const login = async (email, password) => (await call('/users/login', { method: 'POST', body: { email, password } })).body.token;

// Reads server-sent events until one satisfies stop(), then returns it.
async function readEvent(url, token, stop, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: controller.signal });
    if (!res.ok || !res.body) return { error: `stream answered ${res.status}` };
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return { error: 'stream ended' };
      buffer += decoder.decode(value, { stream: true });
      let cut = buffer.indexOf('\n\n');
      while (cut !== -1) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
        if (data) {
          let event;
          try { event = JSON.parse(data); } catch { event = null; }
          if (event && stop(event)) return { event };
        }
        cut = buffer.indexOf('\n\n');
      }
    }
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

(async () => {
  const customer = await login('customer@demo.local', 'Demo@12345');
  const seller = await login('seller@demo.local', 'Demo@12345');
  check('demo customer and seller log in', !!customer && !!seller);

  const bottle = (await call('/products?q=bottle')).body.products[0];
  await call('/orders/cart', { method: 'DELETE', token: customer });
  await call('/orders/cart/items', { method: 'POST', token: customer, body: { productId: bottle.id, qty: 1 } });
  const placed = await call('/orders', { method: 'POST', token: customer, body: { shippingAddress: { line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' } } });
  check('order placed', placed.status === 201, JSON.stringify(placed));
  const order = placed.body.order;
  const paid = await call(`/internal/orders/${order.id}/paid`, { method: 'POST', base: direct, headers: { 'x-internal-key': devKey }, body: { paymentId: 'smoke-live' } });
  check('order confirmed', paid.status === 200 && paid.body.order.status === 'confirmed', JSON.stringify(paid));

  // Open the stream first, then change the status, the way a browser tab would.
  const waiting = readEvent(`${root}/orders/${order.id}/events`, customer, (e) => e.status === 'shipped');
  await new Promise((r) => setTimeout(r, 500));
  const shipped = await call(`/orders/${order.id}/seller-status`, { method: 'PUT', token: seller, body: { status: 'shipped' } });
  check('seller marks the order shipped', shipped.status === 200 && shipped.body.order.status === 'shipped', JSON.stringify(shipped));
  const got = await waiting;
  check('the open stream delivered the change', !!got.event && got.event.status === 'shipped' && got.event.orderId === order.id, JSON.stringify(got));
  check('the event carries the reason', !!got.event && /seller marked items shipped/i.test(got.event.reason || ''), JSON.stringify(got.event));

  const after = await call(`/orders/${order.id}`, { token: customer });
  check('a fresh read agrees', after.body.order.status === 'shipped');

  const noToken = await call(`/orders/${order.id}/events`);
  check('no token is refused', noToken.status === 401, String(noToken.status));
  const inUrl = await call(`/orders/${order.id}/events?token=${encodeURIComponent(customer)}`);
  check('a token in the query string is refused', inUrl.status === 401, String(inUrl.status));
  console.log(failed === 0 ? '\nAll live-order checks passed.' : `\n${failed} check(s) failed.`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
