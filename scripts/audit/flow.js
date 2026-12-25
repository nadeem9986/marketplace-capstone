'use strict';
// Real-browser audit of the marketplace web app.
// Runs the main journeys the way a person would click them, in headless Chrome.
// Usage: node scripts/audit/flow.js [all|customer|seller|admin|live|mobile]
// `all` is the three journeys. It deliberately leaves out `live`, which needs three Chrome pages at
// once and has crashed headless Chrome on a small machine: use live-updates.js for that, which does
// the same job on its own and cannot take the rest of the run down with it.
// Needs Chrome and puppeteer-core; see scripts/audit/README.md.
const { launch } = require('./browser');
const fs = require('node:fs');
const path = require('node:path');

const BASE = process.env.AUDIT_BASE || 'http://127.0.0.1:5173';
const OUT = process.env.AUDIT_OUT || path.join(__dirname, 'shots');
const PASSWORD = 'Demo@12345';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const noise = [];

function log(...a) { console.log(...a); }

async function newPage(browser, viewport = { width: 1440, height: 900 }, label = 'p') {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  page.on('console', (m) => {
    if (m.type() === 'error') noise.push({ kind: 'console', label, text: m.text().slice(0, 400) });
  });
  page.on('pageerror', (e) => noise.push({ kind: 'pageerror', label, text: String(e).slice(0, 400) }));
  page.on('response', (r) => {
    const u = r.url();
    if (r.status() >= 400) noise.push({ kind: 'http', label, text: `${r.status()} ${r.request().method()} ${u}` });
  });
  page.on('dialog', (d) => d.accept());
  return page;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function bodyText(page) {
  return page.evaluate(() => document.body.innerText);
}

async function waitText(page, substr, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const t = await bodyText(page);
    if (t.includes(substr)) return true;
    await sleep(120);
  }
  throw new Error(`text not found: "${substr}"`);
}

async function clickText(page, text, { timeout = 8000 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const clicked = await page.evaluate((t) => {
      const nodes = Array.from(document.querySelectorAll('button, [role=button], li button, .linkish, a'));
      // buttons win over links: a nav "Log in" link must not steal the form's "Log in" button
      nodes.sort((a, b) => (a.tagName === 'BUTTON' ? 0 : 1) - (b.tagName === 'BUTTON' ? 0 : 1));
      const visible = nodes.filter((n) => n.offsetParent !== null || n.tagName === 'A');
      const exact = visible.find((n) => (n.innerText || n.textContent || '').trim() === t);
      const near = exact || visible.find((n) => (n.innerText || n.textContent || '').trim().startsWith(t));
      const loose = near || visible.find((n) => (n.innerText || n.textContent || '').includes(t));
      if (loose) { loose.scrollIntoView({ block: 'center' }); loose.click(); return (loose.innerText || loose.textContent || '').trim().slice(0, 80); }
      return null;
    }, text);
    if (clicked) { await sleep(250); return clicked; }
    await sleep(150);
  }
  throw new Error(`nothing clickable with text "${text}"`);
}

async function fill(page, selector, value) {
  await page.waitForSelector(selector, { timeout: 8000 });
  await page.click(selector, { clickCount: 3 });
  await page.type(selector, value, { delay: 4 });
}

async function shot(page, name) {
  const p = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: p, fullPage: true });
  return p;
}

async function step(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ step: name, ok: true, ms: Date.now() - started, detail: detail || '' });
    log(`PASS ${name}${detail ? ' :: ' + detail : ''}`);
  } catch (e) {
    results.push({ step: name, ok: false, ms: Date.now() - started, error: String(e.message || e).slice(0, 500) });
    log(`FAIL ${name} :: ${e.message || e}`);
  }
}

async function login(page, email) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
  await fill(page, 'input[name=email]', email);
  await fill(page, 'input[name=password]', PASSWORD);
  await clickText(page, 'Log in');
  await waitText(page, '(');
  await sleep(400);
  return bodyText(page);
}

async function logout(page) {
  await page.evaluate(() => localStorage.removeItem('marketplace_token'));
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
}

// ---------------------------------------------------------------- customer
async function customerFlow(browser) {
  const page = await newPage(browser, undefined, 'customer');
  let orderUrl = '';
  let productUrl = '';
  let newEmail = '';

  await step('guest: home loads with products', async () => {
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
    await waitText(page, 'All products');
    await shot(page, '01-home-guest');
    const cards = await page.$$eval('.grid a, .card', (n) => n.length);
    return `${cards} product cards`;
  });

  await step('guest: search filters the catalogue', async () => {
    await fill(page, 'input[aria-label=Search]', 'shirt');
    await clickText(page, 'Search');
    await sleep(1200);
    const t = await bodyText(page);
    if (!t.includes('Results for "shirt"')) throw new Error('search results heading missing');
    return t.split('\n').find((l) => l.includes('Results for')) || '';
  });

  await step('guest: opening a product page', async () => {
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
    await waitText(page, 'All products');
    await page.evaluate(() => {
      const a = Array.from(document.querySelectorAll('a[href^="/product/"]')).find((x) => x.offsetParent !== null);
      if (a) a.click();
    });
    await waitText(page, 'in stock');
    const t = await bodyText(page);
    return t.split('\n').slice(0, 3).join(' | ');
  });

  await step('customer: sign up as a new customer', async () => {
    const email = `audit${Date.now().toString().slice(-7)}@demo.local`;
    await page.goto(`${BASE}/register`, { waitUntil: 'networkidle2' });
    await fill(page, 'input[name=name]', 'Audit Customer');
    await fill(page, 'input[name=email]', email);
    await fill(page, 'input[name=password]', PASSWORD);
    await clickText(page, 'Create account');
    await waitText(page, 'Account created');
    newEmail = email;
    return email;
  });

  await step('customer: log in', async () => {
    await clickText(page, 'Go to log in');
    await fill(page, 'input[name=email]', newEmail);
    await fill(page, 'input[name=password]', PASSWORD);
    await clickText(page, 'Log in');
    await waitText(page, '(customer)');
    await sleep(400);
    return 'logged in as ' + newEmail;
  });

  await step('customer: add a product to the cart', async () => {
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
    await waitText(page, 'All products');
    const start = Number(process.env.AUDIT_PICK || 0);
    let found = false;
    for (let i = start; i < start + 6 && !found; i++) {
      await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
      await waitText(page, 'All products');
      await page.evaluate((pick) => {
        const links = Array.from(document.querySelectorAll('a[href^="/product/"]')).filter((x) => x.offsetParent !== null);
        const a = links[pick % Math.max(links.length, 1)];
        if (a) a.click();
      }, i);
      await sleep(900);
      const t = await bodyText(page);
      if (/in stock/.test(t) && !/Out of stock/.test(t)) found = true;
    }
    if (!found) throw new Error('every product tried was out of stock');
    await clickText(page, 'Add to cart');
    await waitText(page, 'Added to your cart');
    productUrl = page.url();
    return 'cart note shown';
  });

  await step('customer: wishlist add', async () => {
    await clickText(page, 'Add to wishlist');
    await waitText(page, 'Saved to your wishlist');
    await page.goto(`${BASE}/wishlist`, { waitUntil: 'networkidle2' });
    await sleep(800);
    const t = await bodyText(page);
    if (t.includes('No saved items')) throw new Error('wishlist did not show the saved item');
    return t.split('\n').slice(0, 6).join(' | ');
  });

  await step('customer: cart shows the line and the summary', async () => {
    await page.goto(`${BASE}/cart`, { waitUntil: 'networkidle2' });
    await waitText(page, 'Your cart');
    await waitText(page, 'Shipping address');
    const t = await bodyText(page);
    if (!/Total/.test(t)) throw new Error('no total in summary');
    await shot(page, '02-cart');
    return t.split('\n').filter((l) => /Items|Tax|Shipping|Total|each/.test(l)).join(' | ');
  });

  await step('customer: place the order', async () => {
    await fill(page, 'input[name=line1]', '12 Test Street');
    await fill(page, 'input[name=city]', 'Bengaluru');
    await fill(page, 'input[name=state]', 'Karnataka');
    await fill(page, 'input[name=pincode]', '560001');
    await fill(page, 'input[name=phone]', '9999999999');
    await clickText(page, 'Place order');
    await sleep(2000);
    orderUrl = page.url();
    if (!/\/orders\/[0-9a-f-]{10,}/.test(orderUrl)) throw new Error(`did not land on an order page: ${orderUrl}`);
    await waitText(page, 'Status:');
    return orderUrl.replace(BASE, '');
  });

  await step('customer: pay with practice mode', async () => {
    await clickText(page, 'Pay ');
    await sleep(2500);
    const t = await bodyText(page);
    if (!/Payment received/.test(t)) throw new Error('no payment confirmation: ' + t.split('\n').slice(0, 8).join(' | '));
    if (!/Payment: paid/.test(t)) throw new Error('order still not marked paid');
    await shot(page, '03-order-paid');
    return 'paid';
  });

  await step('customer: invoice page renders', async () => {
    await clickText(page, 'View invoice');
    await sleep(1500);
    const t = await bodyText(page);
    if (!/Invoice|invoice/.test(t)) throw new Error('invoice heading missing');
    await shot(page, '04-invoice');
    return t.split('\n').slice(0, 5).join(' | ');
  });

  await step('customer: review a bought product', async () => {
    await page.goto(`${BASE}/orders`, { waitUntil: 'networkidle2' });
    await waitText(page, 'Your orders');
    if (!productUrl) throw new Error('no product URL captured earlier');
    await page.goto(productUrl, { waitUntil: 'networkidle2' });
    await waitText(page, 'Write a review');
    await page.type('textarea', 'Real browser audit review.');
    await clickText(page, 'Submit review');
    await waitText(page, 'Thanks for your review');
    await waitText(page, 'Verified purchase');
    await shot(page, '05b-review');
    return 'review accepted and marked as a verified purchase';
  });

  await step('customer: start a support chat', async () => {
    await page.goto(`${BASE}/support`, { waitUntil: 'networkidle2' });
    await waitText(page, 'Start a new chat');
    await page.type('input', 'Order arrived damaged');
    await page.type('textarea', 'The box was crushed on arrival.');
    await clickText(page, 'Start chat');
    await sleep(2000);
    const t = await bodyText(page);
    if (!/damaged|crushed/.test(t)) throw new Error('ticket page did not open');
    await shot(page, '05-ticket');
    return page.url().replace(BASE, '');
  });

  await step('customer: mobile viewport home', async () => {
    await page.setViewport({ width: 390, height: 844 });
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
    await waitText(page, 'All products');
    await shot(page, '06-home-mobile');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await page.setViewport({ width: 1440, height: 900 });
    if (overflow > 2) throw new Error(`page is ${overflow}px wider than a phone screen`);
    return 'no horizontal overflow';
  });

  await page.close();
  return orderUrl;
}

// ------------------------------------------------------------------ seller
async function sellerFlow(browser) {
  const page = await newPage(browser, undefined, 'seller');
  await step('seller: log in', async () => {
    const t = await login(page, 'seller@demo.local');
    if (!t.includes('(seller)')) throw new Error('seller header missing');
    return 'ok';
  });

  await step('seller: incoming orders list', async () => {
    await page.goto(`${BASE}/seller/orders`, { waitUntil: 'networkidle2' });
    await sleep(1500);
    const t = await bodyText(page);
    await shot(page, '07-seller-orders');
    if (t.includes('No paid orders yet.')) throw new Error('no paid order visible to the seller');
    return t.split('\n').slice(0, 4).join(' | ');
  });

  await step('seller: sales dashboard and charts', async () => {
    await page.goto(`${BASE}/seller/dashboard`, { waitUntil: 'networkidle2' });
    await waitText(page, 'Your sales');
    await sleep(1200);
    const bars = await page.$$eval('.bars, [role=img]', (n) => n.length);
    await shot(page, '08-seller-dashboard');
    return `${bars} chart(s)`;
  });

  await page.close();
}

// ------------------------------------------------------------------- admin
async function adminFlow(browser) {
  const page = await newPage(browser, undefined, 'admin');
  await step('admin: log in', async () => {
    const t = await login(page, 'admin@demo.local');
    if (!t.includes('(admin)')) throw new Error('admin header missing');
    return 'ok';
  });

  for (const tab of ['Dashboard', 'Users and sellers', 'Platform settings', 'Catalogue', 'Returns']) {
    await step(`admin: ${tab} tab`, async () => {
      await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle2' });
      await waitText(page, 'Admin');
      await clickText(page, tab);
      await sleep(1500);
      const t = await bodyText(page);
      await shot(page, `09-admin-${tab.replace(/\W+/g, '-').toLowerCase()}`);
      return t.split('\n').filter((l) => l.trim()).slice(1, 4).join(' | ');
    });
  }

  await step('admin: analytics charts draw real bars', async () => {
    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle2' });
    await sleep(2000);
    const info = await page.evaluate(() => {
      const charts = Array.from(document.querySelectorAll('.bars'));
      return charts.map((c) => ({ bars: c.children.length, label: c.getAttribute('aria-label') }));
    });
    if (!info.length) throw new Error('no chart elements');
    if (!info.some((c) => c.bars > 0)) throw new Error('charts rendered empty');
    return JSON.stringify(info);
  });

  await step('admin: add and delete a category', async () => {
    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle2' });
    await clickText(page, 'Catalogue');
    await sleep(1000);
    const name = 'AuditCategory' + Date.now().toString().slice(-5);
    await fill(page, 'input[aria-label="New category name"]', name);
    await clickText(page, 'Add category');
    await sleep(1500);
    let t = await bodyText(page);
    if (!t.includes(name)) throw new Error('category not added');
    const deleted = await page.evaluate((n) => {
      const li = Array.from(document.querySelectorAll('li')).find((x) => x.innerText.trim().startsWith(n));
      if (!li) return false;
      const b = li.querySelector('button');
      if (b) { b.click(); return true; }
      return false;
    }, name);
    await sleep(1500);
    t = await bodyText(page);
    if (deleted && t.includes(name)) throw new Error('category still listed after delete');
    return `${name} added${deleted ? ' and deleted' : ''}`;
  });

  await page.close();
}

// ------------------------------------------------- live updates (SSE + WS)
async function liveFlow(browser, orderUrl) {
  const customer = await newPage(browser, undefined, 'live-customer');
  const seller = await newPage(browser, undefined, 'live-seller');

  await step('live: customer order page receives a seller status change without reload', async () => {
    if (!orderUrl) throw new Error('no order URL from the customer flow');
    await login(customer, 'customer@demo.local');
    await customer.goto(orderUrl, { waitUntil: 'networkidle2' });
    await waitText(customer, 'Status:');
    const before = await bodyText(customer);
    await login(seller, 'seller@demo.local');
    await seller.goto(`${BASE}/seller/orders`, { waitUntil: 'networkidle2' });
    await sleep(1200);
    const moved = await seller.evaluate(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => /Mark (shipped|delivered)/.test(x.innerText));
      if (!b) return null;
      const label = b.innerText;
      b.click();
      return label;
    });
    if (!moved) throw new Error('seller had no Mark shipped/delivered button');
    let updated = false;
    for (let i = 0; i < 40; i++) {
      const t = await bodyText(customer);
      if (/Shipped|Delivered/.test(t) && !/Status: Pending/.test(t)) { updated = true; break; }
      await sleep(250);
    }
    await shot(customer, '10-order-live');
    if (!updated) throw new Error(`customer page did not update after "${moved}" (still: ${(await bodyText(customer)).split('\n').slice(0, 3).join(' | ')})`);
    return `${moved} appeared on the open page`;
  });

  await step('live: support dashboard sees a new chat without reload', async () => {
    const agent = await newPage(browser, undefined, 'live-agent');
    await login(agent, 'support@demo.local');
    await agent.goto(`${BASE}/agent`, { waitUntil: 'networkidle2' });
    await sleep(1500);
    await login(customer, 'customer@demo.local');
    await customer.goto(`${BASE}/support`, { waitUntil: 'networkidle2' });
    await waitText(customer, 'Start a new chat');
    const subj = 'Live audit chat ' + Date.now().toString().slice(-5);
    await customer.type('input', subj);
    await customer.type('textarea', 'Checking the live alert path.');
    await clickText(customer, 'Start chat');
    await sleep(3000);
    let seen = false;
    for (let i = 0; i < 30; i++) {
      const t = await bodyText(agent);
      if (t.includes(subj)) { seen = true; break; }
      await sleep(300);
    }
    await shot(agent, '11-agent-dashboard');
    if (!seen) throw new Error('new ticket did not appear on the agent dashboard');
    await agent.close();
    return 'ticket appeared live';
  });

  await customer.close();
  await seller.close();
}

(async () => {
  const which = process.argv[2] || 'all';
  const browser = await launch({
    executablePath: '/usr/bin/google-chrome',
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1440,900'],
  });
  let orderUrl = '';
  try {
    if (which === 'all' || which === 'customer') orderUrl = await customerFlow(browser);
    if (which === 'all' || which === 'seller') await sellerFlow(browser);
    if (which === 'all' || which === 'admin') await adminFlow(browser);
    if (which === 'live') { orderUrl = process.env.AUDIT_ORDER_URL || ''; await liveFlow(browser, orderUrl); }
  } finally {
    await browser.close();
  }
  const report = { ran: which, results, noise };
  fs.writeFileSync(path.join(OUT, `report-${which}.json`), JSON.stringify(report, null, 2));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n==== ${results.length - failed.length}/${results.length} steps passed ====`);
  if (failed.length) console.log('FAILED:\n' + failed.map((f) => ` - ${f.step}: ${f.error}`).join('\n'));
  const realNoise = noise.filter((n) => !/favicon/.test(n.text));
  if (realNoise.length) console.log('\nNOISE:\n' + realNoise.slice(0, 20).map((n) => ` - [${n.kind}/${n.label}] ${n.text}`).join('\n'));
  process.exit(failed.length ? 1 : 0);
})();
