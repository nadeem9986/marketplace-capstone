'use strict';
// What each page costs: how long until it paints, how many API calls it makes, and how much
// JSON comes back. Numbers, not opinions, and it points at the pages that ask twice.
const { launch } = require('./browser');
const BASE = process.env.PERF_BASE || 'http://127.0.0.1:5173';
const API = process.env.PERF_API || 'http://127.0.0.1:8090/api';
const PASSWORD = 'Demo@12345';

const PAGES = [
  { name: 'home', path: '/', who: null },
  { name: 'search', path: '/?q=shirt', who: null },
  { name: 'product', path: '/product/:first', who: null },
  { name: 'cart', path: '/cart', who: 'customer' },
  { name: 'order detail', path: '/orders/:order', who: 'customer' },
  { name: 'admin', path: '/admin', who: 'admin' },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function login(page, who) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type=email], input[name=email]', { timeout: 10000 });
  await page.type('input[type=email], input[name=email]', `${who}@demo.local`);
  await page.type('input[type=password]', PASSWORD);
  await page.evaluate(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => /log in|sign in/i.test(x.innerText)); if (b) b.click(); });
  await sleep(1500);
}

async function ids() {
  const p = await (await fetch(`${API}/products?limit=30&inStock=true`)).json();
  const list = (p.products || []).filter((x) => (x.stock || 0) > 0);
  const plain = list.find((x) => !x.variants || !x.variants.length) || list[0];
  const variantId = plain && plain.variants && plain.variants[0] && plain.variants[0].id;
  const l = await (await fetch(`${API}/users/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'customer@demo.local', password: PASSWORD }) })).json();
  const auth = { 'content-type': 'application/json', authorization: `Bearer ${l.token}` };
  let orders = await (await fetch(`${API}/orders`, { headers: auth })).json();
  let order = (orders.orders || [])[0] && (orders.orders || [])[0].id;
  if (!order && plain) {
    await fetch(`${API}/orders/cart/items`, { method: 'POST', headers: auth, body: JSON.stringify({ productId: plain.id, qty: 1, ...(variantId ? { variantId } : {}) }) });
    const made = await (await fetch(`${API}/orders`, { method: 'POST', headers: auth, body: JSON.stringify({ shippingAddress: { line1: '1 Perf Rd', city: 'Bengaluru', state: 'KA', pincode: '560001' } }) })).json();
    order = made.order && made.order.id;
    if (order) { await fetch(`${API}/payments/create`, { method: 'POST', headers: auth, body: JSON.stringify({ orderId: order }) }); await fetch(`${API}/payments/mock-pay`, { method: 'POST', headers: auth, body: JSON.stringify({ orderId: order }) }); }
  }
  return { first: plain && plain.id, order };
}

(async () => {
  const known = await ids();
  const browser = await launch();
  const rows = [];
  try {
    for (const p of PAGES) {
      const path = p.path.replace(':first', known.first || '').replace(':order', known.order || '');
      const page = await browser.newPage();
      await page.setViewport({ width: 1440, height: 900 });
      if (p.who) await login(page, p.who);
      const calls = [];
      page.on('response', async (r) => {
        const u = r.url();
        if (!u.includes('/api/')) return;
        let bytes = 0;
        try { bytes = (await r.buffer()).length; } catch { bytes = 0; }
        calls.push({ url: u.replace(BASE, ''), status: r.status(), bytes });
      });
      const started = Date.now();
      await page.goto(`${BASE}${path}`, { waitUntil: 'load' });
      await sleep(1200); // let the effects finish their fetches
      const timing = await page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0] || {};
        const fcp = performance.getEntriesByName('first-contentful-paint')[0];
        return {
          dcl: Math.round(nav.domContentLoadedEventEnd || 0),
          load: Math.round(nav.loadEventEnd || 0),
          fcp: fcp ? Math.round(fcp.startTime) : null,
          transfer: Math.round(nav.transferSize || 0),
        };
      });
      const heap = await page.metrics().then((m) => Math.round((m.JSHeapUsedSize || 0) / 1024)).catch(() => null);
      const api = calls.filter((c) => c.url.startsWith('/api/'));
      const bytes = api.reduce((s, c) => s + c.bytes, 0);
      const seen = new Map();
      for (const c of api) seen.set(c.url, (seen.get(c.url) || 0) + 1);
      const dupes = [...seen.entries()].filter(([, n]) => n > 1);
      rows.push({ page: p.name, wall: Date.now() - started, ...timing, apiCalls: api.length, apiBytes: bytes, heapKb: heap, dupes: dupes.map(([u, n]) => `${u} x${n}`) });
      console.log(`${p.name.padEnd(13)} fcp ${String(timing.fcp).padStart(4)}ms  dcl ${String(timing.dcl).padStart(4)}ms  load ${String(timing.load).padStart(4)}ms  api ${String(api.length).padStart(2)} calls ${String(Math.round(bytes / 1024)).padStart(4)}KB  heap ${heap}KB${dupes.length ? `  DUP: ${dupes.map(([u, n]) => u + ' x' + n).join(', ')}` : ''}`);
      if (dupes.length) console.log(`              ${dupes.map(([u, n]) => `${u} asked ${n} times`).join('; ')}`);
      await page.close();
    }
  } finally { await browser.close(); }
  console.log('\npage          fcp    load   api calls   api KB');
  for (const r of rows) console.log(`${r.page.padEnd(13)} ${String(r.fcp).padStart(4)}  ${String(r.load).padStart(5)}  ${String(r.apiCalls).padStart(6)}     ${String(Math.round(r.apiBytes / 1024)).padStart(5)}`);
  const dupes = rows.filter((r) => r.dupes.length);
  if (dupes.length) { console.log('\npages asking for the same thing twice:'); for (const r of dupes) console.log(` - ${r.page}: ${r.dupes.join(', ')}`); }
  require('node:fs').writeFileSync('/tmp/perf-report.json', JSON.stringify(rows, null, 2));
})().catch((e) => { console.error('PERF ERROR', e.message); process.exitCode = 2; });
