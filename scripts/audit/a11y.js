'use strict';
// Run axe-core's WCAG 2 A/AA rules over the pages a person actually uses, in real Chrome.
// Needs the stack running (npm run dev + vite on 5173) and axe-core: `npm install --no-save axe-core`,
// or NODE_PATH pointing at a copy. See scripts/audit/README.md.
const { launch } = require('./browser');
const fs = require('node:fs');

function axePath() {
  try {
    return require.resolve('axe-core/axe.min.js');
  } catch {
    console.error([
      'This audit needs axe-core, which is not a dependency of this project.',
      'Install it somewhere and point NODE_PATH at it, or install it as a dev tool:',
      '  npm install --no-save axe-core',
    ].join('\n'));
    process.exit(2);
  }
}
const AXE = axePath();
const BASE = process.env.A11Y_BASE || 'http://127.0.0.1:5173';
const PASSWORD = 'Demo@12345';

const API = process.env.A11Y_API || 'http://127.0.0.1:8090/api';
const PAGES = [
  { name: 'home', path: '/', who: null },
  { name: 'search', path: '/?q=shirt', who: null },
  { name: 'product', path: '/product/:first', who: null },
  { name: 'login', path: '/login', who: null },
  { name: 'register', path: '/register', who: null },
  { name: 'cart', path: '/cart', who: 'customer' },
  { name: 'wishlist', path: '/wishlist', who: 'customer' },
  { name: 'account', path: '/account', who: 'customer' },
  { name: 'orders', path: '/orders', who: 'customer' },
  { name: 'order detail', path: '/orders/:order', who: 'customer' },
  { name: 'invoice', path: '/orders/:order/invoice', who: 'customer' },
  { name: 'returns', path: '/returns', who: 'customer' },
  { name: 'seller products', path: '/seller/products', who: 'seller' },
  { name: 'seller orders', path: '/seller/orders', who: 'seller' },
  { name: 'seller returns', path: '/seller/returns', who: 'seller' },
  { name: 'seller dashboard', path: '/seller/dashboard', who: 'seller' },
  { name: 'admin dashboard', path: '/admin', who: 'admin' },
  { name: 'support dashboard', path: '/support', who: 'support' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function login(page, who) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type=email], input[name=email]', { timeout: 10000 });
  await page.type('input[type=email], input[name=email]', `${who}@demo.local`);
  await page.type('input[type=password]', PASSWORD);
  await page.evaluate(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => /log in|sign in/i.test(x.innerText));
    if (b) b.click();
  });
  await sleep(1500);
}

async function ids() {
  const p = await (await fetch(`${API}/products?limit=30&inStock=true`)).json();
  const list = (p.products || []).filter((x) => (x.stock || 0) > 0);
  const plain = list.find((x) => !x.variants || !x.variants.length) || list[0];
  const first = plain && plain.id;
  const variantId = plain && plain.variants && plain.variants[0] && plain.variants[0].id;
  // a paid order of the demo customer, so the order detail and invoice pages have something to show
  const login = await (await fetch(`${API}/users/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'customer@demo.local', password: PASSWORD }) })).json();
  let orders = await (await fetch(`${API}/orders`, { headers: { authorization: `Bearer ${login.token}` } })).json();
  let order = (orders.orders || [])[0] && (orders.orders || [])[0].id;
  if (!order && first) {
    // the demo customer has bought nothing yet on a fresh stack; buy the cheapest thing so the
    // order detail and invoice pages have a real order to render.
    const auth = { 'content-type': 'application/json', authorization: `Bearer ${login.token}` };
    await fetch(`${API}/orders/cart/items`, { method: 'POST', headers: auth, body: JSON.stringify({ productId: first, qty: 1, ...(variantId ? { variantId } : {}) }) });
    const made = await (await fetch(`${API}/orders`, { method: 'POST', headers: auth, body: JSON.stringify({ shippingAddress: { line1: '1 A11y Rd', city: 'Bengaluru', state: 'KA', pincode: '560001' } }) })).json();
    order = made.order && made.order.id;
    if (order) {
      await fetch(`${API}/payments/create`, { method: 'POST', headers: auth, body: JSON.stringify({ orderId: order }) });
      await fetch(`${API}/payments/mock-pay`, { method: 'POST', headers: auth, body: JSON.stringify({ orderId: order }) });
    }
  }
  return { first, order };
}

(async () => {
  const browser = await launch();
  const axeSource = fs.readFileSync(AXE, 'utf8');
  const results = [];
  const byRule = new Map();
  const known = await ids();
  const MOBILE = [{ name: 'home (phone)', path: '/', who: null }, { name: 'product (phone)', path: '/product/:first', who: null }, { name: 'cart (phone)', path: '/cart', who: 'customer' }, { name: 'orders (phone)', path: '/orders', who: 'customer' }];
  try {
    for (const p of PAGES) {
      const path = p.path.replace(':first', known.first || '').replace(':order', known.order || '');
      const page = await browser.newPage();
      await page.setViewport({ width: 1440, height: 900 });
      if (p.who) await login(page, p.who);
      await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
      await sleep(1200);
      await page.evaluate(axeSource);
      const res = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
        return {
          url: location.pathname,
          violations: r.violations.map((v) => ({
            id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length,
            sample: v.nodes.slice(0, 3).map((n) => ({ target: n.target.join(' '), summary: (n.failureSummary || '').split('\n').slice(0, 2).join(' | ') })),
          })),
        };
      });
      const body = await page.evaluate(() => document.body.innerText);
      if (/Page not found/i.test(body)) {
        console.log(`${p.name.padEnd(20)} MISSING PAGE (${path})`);
        results.push({ page: p.name, who: p.who || 'visitor', url: path, missing: true, violations: [] });
        await page.close();
        continue;
      }
      const title = await page.title();
      results.push({ page: p.name, who: p.who || 'visitor', url: res.url, title, violations: res.violations });
      for (const v of res.violations) {
        const k = v.id;
        const cur = byRule.get(k) || { id: v.id, impact: v.impact, help: v.help, pages: [], nodes: 0 };
        cur.pages.push(p.name); cur.nodes += v.nodes;
        byRule.set(k, cur);
      }
      const line = res.violations.length ? res.violations.map((v) => `${v.id}(${v.impact}, ${v.nodes})`).join(' ') : 'clean';
      console.log(`${p.name.padEnd(20)} ${line}`);
      await page.close();
    }
    // The same rules at phone width: the layout changes, so what it breaks changes too.
    for (const p of MOBILE) {
      const path = p.path.replace(':first', known.first || '').replace(':order', known.order || '');
      const page = await browser.newPage();
      await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
      if (p.who) await login(page, p.who);
      await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
      await sleep(1200);
      await page.evaluate(axeSource);
      const res = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
        const wide = [...document.querySelectorAll('body *')].filter((el) => el.scrollWidth > window.innerWidth + 2).length;
        return { violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length })), wide };
      });
      results.push({ page: p.name, who: p.who || 'visitor', url: path, violations: res.violations, wideElements: res.wide });
      for (const v of res.violations) {
        const cur = byRule.get(v.id) || { id: v.id, impact: v.impact, help: v.help, pages: [], nodes: 0 };
        cur.pages.push(p.name); cur.nodes += v.nodes;
        byRule.set(v.id, cur);
      }
      console.log(`${p.name.padEnd(20)} ${res.violations.length ? res.violations.map((v) => `${v.id}(${v.nodes})`).join(' ') : 'clean'}${res.wide ? `  [${res.wide} elements wider than the screen]` : ''}`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
  const total = [...byRule.values()];
  const missing = results.filter((r) => r.missing);
  console.log(`\n${results.length - missing.length} real pages checked, ${missing.length} routes did not load, ${total.length} distinct rules violated`);
  if (missing.length) console.log(` missing: ${missing.map((m) => m.page).join(', ')}`);
  for (const r of total.sort((a, b) => b.nodes - a.nodes)) {
    console.log(` - ${r.id} [${r.impact}] ${r.help}  (${r.nodes} nodes on: ${[...new Set(r.pages)].join(', ')})`);
  }
  fs.writeFileSync('/tmp/a11y-report.json', JSON.stringify(results, null, 2));
  if (process.env.A11Y_STRICT === '1' && total.length) process.exitCode = 1;
})().catch((e) => { console.error('A11Y ERROR', e.message); process.exitCode = 2; });
