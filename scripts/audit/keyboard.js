'use strict';
// The part axe cannot check: can a keyboard get around the page, and is the page's shape
// readable? Tabs through each page and records where focus goes and whether it is visible,
// then reads the heading outline and the landmarks.
const puppeteer = require('/workspace/tools/node_modules/puppeteer-core');
const BASE = process.env.KB_BASE || 'http://127.0.0.1:5173';
const API = process.env.KB_API || 'http://127.0.0.1:8090/api';
const PASSWORD = 'Demo@12345';

const PAGES = [
  { name: 'home', path: '/', who: null },
  { name: 'product', path: '/product/:first', who: null },
  { name: 'cart', path: '/cart', who: 'customer' },
  { name: 'account', path: '/account', who: 'customer' },
  { name: 'order detail', path: '/orders/:order', who: 'customer' },
  { name: 'admin', path: '/admin', who: 'admin' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];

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
  const loginRes = await (await fetch(`${API}/users/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'customer@demo.local', password: PASSWORD }) })).json();
  const auth = { 'content-type': 'application/json', authorization: `Bearer ${loginRes.token}` };
  let orders = await (await fetch(`${API}/orders`, { headers: auth })).json();
  let order = (orders.orders || [])[0] && (orders.orders || [])[0].id;
  if (!order && plain) {
    await fetch(`${API}/orders/cart/items`, { method: 'POST', headers: auth, body: JSON.stringify({ productId: plain.id, qty: 1, ...(variantId ? { variantId } : {}) }) });
    const made = await (await fetch(`${API}/orders`, { method: 'POST', headers: auth, body: JSON.stringify({ shippingAddress: { line1: '1 Key Rd', city: 'Bengaluru', state: 'KA', pincode: '560001' } }) })).json();
    order = made.order && made.order.id;
    if (order) {
      await fetch(`${API}/payments/create`, { method: 'POST', headers: auth, body: JSON.stringify({ orderId: order }) });
      await fetch(`${API}/payments/mock-pay`, { method: 'POST', headers: auth, body: JSON.stringify({ orderId: order }) });
    }
  }
  return { first: plain && plain.id, order };
}

function note(page, kind, detail) { problems.push({ page, kind, detail }); }

(async () => {
  const known = await ids();
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    for (const p of PAGES) {
      const path = p.path.replace(':first', known.first || '').replace(':order', known.order || '');
      const page = await browser.newPage();
      await page.setViewport({ width: 1440, height: 900 });
      if (p.who) await login(page, p.who);
      await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
      await sleep(1200);
      const body = await page.evaluate(() => document.body.innerText);
      if (/Page not found/i.test(body)) { console.log(`${p.name}: MISSING PAGE ${path}`); note(p.name, 'missing', path); await page.close(); continue; }

      const shape = await page.evaluate(() => {
        const heads = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => ({ level: Number(h.tagName[1]), text: h.innerText.trim().slice(0, 40) }));
        const landmarks = { header: !!document.querySelector('header'), nav: !!document.querySelector('nav'), main: !!document.querySelector('main'), footer: !!document.querySelector('footer') };
        const skip = [...document.querySelectorAll('a')].find((a) => /skip/i.test(a.innerText || ''));
        return { heads, landmarks, skip: skip ? { text: skip.innerText.trim(), href: skip.getAttribute('href') } : null };
      });

      const h1s = shape.heads.filter((h) => h.level === 1);
      let prev = 0; const skips = [];
      for (const h of shape.heads) { if (prev && h.level > prev + 1) skips.push(`h${prev}->h${h.level} at "${h.text}"`); prev = h.level; }
      console.log(`\n${p.name} (${path})`);
      console.log(`  headings: ${shape.heads.map((h) => 'h' + h.level).join(' ') || 'none'}${h1s.length === 1 ? '' : `  <-- ${h1s.length} h1`}`);
      if (h1s.length !== 1) note(p.name, 'h1', `${h1s.length} h1 elements`);
      if (skips.length) { console.log(`  skipped levels: ${skips.join(', ')}`); note(p.name, 'heading-skip', skips.join(', ')); }
      const missingLandmarks = Object.entries(shape.landmarks).filter(([k, v]) => !v && k !== 'footer').map(([k]) => k);
      if (missingLandmarks.length) { console.log(`  missing landmarks: ${missingLandmarks.join(', ')}`); note(p.name, 'landmark', missingLandmarks.join(', ')); }
      console.log(`  skip link: ${shape.skip ? shape.skip.text + ' -> ' + shape.skip.href : 'NONE'}`);
      if (!shape.skip) note(p.name, 'skip-link', 'none');

      // Tab through the page and watch where focus lands and whether it is visible.
      const stops = [];
      for (let i = 0; i < 15; i += 1) {
        await page.keyboard.press('Tab');
        const stop = await page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body) return null;
          const s = getComputedStyle(el);
          const visible = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
          return {
            tag: el.tagName.toLowerCase(),
            text: (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().slice(0, 36).replace(/\s+/g, ' '),
            href: el.getAttribute && el.getAttribute('href'),
            visible,
            outline: `${s.outlineStyle} ${s.outlineWidth}`,
            shadow: s.boxShadow !== 'none',
          };
        });
        if (!stop) break;
        stops.push(stop);
      }
      const invisible = stops.filter((s) => !s.visible);
      console.log(`  tab stops: ${stops.map((s) => s.tag + (s.text ? ':' + s.text : '')).slice(0, 8).join(' | ')}${stops.length > 8 ? ' ...' : ''}`);
      console.log(`  focus visible on ${stops.length - invisible.length}/${stops.length} stops${invisible.length ? `  <-- invisible: ${invisible.map((s) => s.tag + ':' + s.text).join(', ')}` : ''}`);
      if (invisible.length) note(p.name, 'focus-invisible', invisible.map((s) => `${s.tag}:${s.text} (${s.outline})`).join(', '));
      if (stops.length && stops[0].href === '/' && stops[0].text === 'Marketplace') {
        console.log('  first tab stop is the brand link, and there is no skip link to jump past the nav');
      }
      await page.close();
    }
  } finally { await browser.close(); }

  console.log(`\n${problems.length} problems`);
  for (const p of problems) console.log(` - [${p.page}] ${p.kind}: ${p.detail}`);
  if (process.env.KB_STRICT === '1' && problems.length) process.exitCode = 1;
})().catch((e) => { console.error('KEYBOARD ERROR', e.message); process.exitCode = 2; });
