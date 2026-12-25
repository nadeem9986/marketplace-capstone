'use strict';
// Sending part of a line back: two units ordered, one returned, the other still returnable.
// Run against a live stack:  node scripts/audit/partial-return.js
const { launch, BASE, api } = require('./browser');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'Audit@12345';
const auth = (t) => ({ 'content-type': 'application/json', authorization: `Bearer ${t}` });
const post = (path, body, token) => fetch(api(path), { method: 'POST', headers: token ? auth(token) : { 'content-type': 'application/json' }, body: JSON.stringify(body) });

async function login(email, password) {
  const r = await post('/users/login', { email, password });
  return (await r.json()).token;
}

(async () => {
  const seller = await login('seller@demo.local', 'Demo@12345');
  const stamp = Date.now().toString().slice(-7);
  const email = `partial${stamp}@demo.local`;
  await post('/users/register', { name: 'Partial Buyer', email, password: PASSWORD, role: 'customer' });
  const buyer = await login(email, PASSWORD);

  const cats = await (await fetch(api('/products/categories'))).json();
  const product = (await (await post('/products', { name: `Pair Item ${stamp}`, price: 400, categoryId: cats.categories[0].id, stock: 6 }, seller)).json()).product;
  await post('/orders/cart/items', { productId: product.id, qty: 2 }, buyer);
  const order = (await (await post('/orders', { shippingAddress: { line1: '9 Pair Rd', city: 'Bengaluru', state: 'KA', pincode: '560001' } }, buyer)).json()).order;
  await post('/payments/create', { orderId: order.id }, buyer);
  await post('/payments/mock-pay', { orderId: order.id }, buyer);
  for (const status of ['shipped', 'delivered']) {
    await fetch(api(`/orders/${order.id}/seller-status`), { method: 'PUT', headers: auth(seller), body: JSON.stringify({ status }) });
  }

  const browser = await launch();
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 950 });
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));

  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate((t) => localStorage.setItem('marketplace_token', t), buyer);
  await page.goto(`${BASE}/orders/${order.id}`, { waitUntil: 'networkidle2' });
  await sleep(2000);

  await page.evaluate(() => { const c = document.querySelector('form.form input[type=checkbox]'); if (c) c.click(); });
  await sleep(600);
  const field = await page.$('input[aria-label^="How many"]');
  const shown = field ? await page.evaluate((f) => ({ value: f.value, max: f.max }), field) : null;
  if (!shown) { console.log('FAIL: no "How many" field appeared'); await browser.close(); process.exit(1); }
  await field.click();
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await field.type('1', { delay: 30 });
  await sleep(300);
  const refundText = await page.evaluate(() => (document.body.innerText.match(/Refund \u20b9[\d,.]+/) || [''])[0]);
  await page.type('form.form textarea', 'One of the two arrived broken.');
  await page.evaluate(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => x.innerText.trim() === 'Request return'); if (b) b.click(); });
  await sleep(2500);
  const pageText = await page.evaluate(() => document.body.innerText);
  const mine = await (await fetch(api('/orders/returns/mine'), { headers: { authorization: `Bearer ${buyer}` } })).json();
  const made = mine.returns[0];

  console.log(`  the line offers "How many" up to ${shown.max}, and 1 of 2 shows ${refundText}`);
  console.log(`  the page says Return requested: ${/Return requested/.test(pageText)}`);
  console.log(`  the return on the server: qty ${made && made.items[0].qty}, amount ${made && made.amount}`);
  await browser.close();
  // 400 of goods plus 18% tax on them: the refund follows the tax as well as the item
  const ok = shown.value === '2' && made && made.items[0].qty === 1 && made.amount === 472 && /Return requested/.test(pageText) && problems.length === 0;
  console.log(ok ? 'PASS: one of two units went back and the refund is for one' : 'FAIL');
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
