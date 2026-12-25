'use strict';
// A buyer pays for something, through the gateway, against a stack that is already running.
// Used by the Docker workflow to prove the images do not just build but work together, and
// usable by hand:  node scripts/docker-smoke.js [api-base]
const API = process.argv[2] || process.env.SMOKE_API || 'http://localhost:8080/api';
const PASSWORD = 'Demo@12345';
const auth = (t) => ({ 'content-type': 'application/json', authorization: `Bearer ${t}` });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${API}${path}`, { method, headers: token ? auth(token) : { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, body: json };
}

async function waitForApi(attempts = 40) {
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await call('/users/health');
      if (r.status === 200) return true;
    } catch { /* not up yet */ }
    await sleep(3000);
  }
  return false;
}

(async () => {
  const steps = [];
  const step = async (name, fn) => {
    try { steps.push({ name, ok: true, detail: await fn() }); }
    catch (e) { steps.push({ name, ok: false, detail: e.message }); }
  };

  await step('the API answers', async () => {
    if (!(await waitForApi())) throw new Error(`no answer from ${API}/users/health`);
    return API;
  });

  await step('the demo users were seeded', async () => {
    const r = await call('/users/login', { method: 'POST', body: { email: 'customer@demo.local', password: PASSWORD } });
    if (r.status !== 200) throw new Error(`login returned ${r.status}`);
    return 'customer@demo.local';
  });

  let buyer; let seller;
  await step('a seller and a buyer log in', async () => {
    buyer = (await call('/users/login', { method: 'POST', body: { email: 'customer@demo.local', password: PASSWORD } })).body.token;
    seller = (await call('/users/login', { method: 'POST', body: { email: 'seller@demo.local', password: PASSWORD } })).body.token;
    if (!buyer || !seller) throw new Error('no token');
    return 'both have tokens';
  });

  let order;
  await step('the buyer puts something in the cart and orders it', async () => {
    const cats = await call('/products/categories');
    const product = (await call('/products', { method: 'POST', token: seller, body: { name: `Smoke Item ${Date.now().toString().slice(-5)}`, price: 250, categoryId: cats.body.categories[0].id, stock: 5 } })).body.product;
    await call('/orders/cart', { method: 'DELETE', token: buyer });
    await call('/orders/cart/items', { method: 'POST', token: buyer, body: { productId: product.id, qty: 1 } });
    const r = await call('/orders', { method: 'POST', token: buyer, body: { shippingAddress: { line1: '1 Smoke St', city: 'Bengaluru', state: 'KA', pincode: '560001' } } });
    if (r.status !== 201) throw new Error(`placing the order returned ${r.status}`);
    order = r.body.order;
    return `${order.number} for ${order.total}`;
  });

  await step('the payment service creates a payment', async () => {
    const r = await call('/payments/create', { method: 'POST', token: buyer, body: { orderId: order.id } });
    if (r.status !== 200) throw new Error(`create returned ${r.status}: ${JSON.stringify(r.body)}`);
    return `mode ${r.body.mode}`;
  });

  await step('the mock payment goes through, which is what ALLOW_MOCK_PAY controls', async () => {
    const r = await call('/payments/mock-pay', { method: 'POST', token: buyer, body: { orderId: order.id } });
    if (r.status !== 200) throw new Error(`mock-pay returned ${r.status}: ${JSON.stringify(r.body)}`);
    const after = await call(`/orders/${order.id}`, { token: buyer });
    if (after.body.order.paymentStatus !== 'paid') throw new Error(`order is ${after.body.order.paymentStatus}, not paid`);
    return 'the order is paid';
  });

  const failed = steps.filter((s) => !s.ok);
  for (const s of steps) console.log(`${s.ok ? 'PASS' : 'FAIL'} ${s.name} :: ${s.detail}`);
  console.log(`\n==== ${steps.length - failed.length}/${steps.length} steps passed ====`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
