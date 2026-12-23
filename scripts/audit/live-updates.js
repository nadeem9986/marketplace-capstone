'use strict';
// The open order page has to follow a seller's status change with no reload. This is the check the
// brief's "event-driven order updates" line rests on, kept separate from flow.js because it needs
// its own paid order and only two pages.
// Run against a live stack:  node scripts/audit/live-updates.js
const { launch, BASE, api } = require('./browser');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const auth = (t) => ({ 'content-type': 'application/json', authorization: `Bearer ${t}` });

async function token(email) {
  const r = await fetch(api('/users/login'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'Demo@12345' }) });
  return (await r.json()).token;
}

(async () => {
  const buyer = await token('customer@demo.local');
  const seller = await token('seller@demo.local');

  // Any paid, still-confirmed order of the demo customer will do; one is made if there is none.
  let order = ((await (await fetch(api('/orders'), { headers: auth(buyer) })).json()).orders || []).find((o) => o.paymentStatus === 'paid' && o.status === 'confirmed');
  if (!order) {
    const cats = await (await fetch(api('/products/categories'))).json();
    const product = (await (await fetch(api('/products'), { method: 'POST', headers: auth(seller), body: JSON.stringify({ name: `Live Item ${Date.now().toString().slice(-5)}`, price: 300, categoryId: cats.categories[0].id, stock: 5 }) })).json()).product;
    await fetch(api('/orders/cart'), { method: 'DELETE', headers: auth(buyer) });
    await fetch(api('/orders/cart/items'), { method: 'POST', headers: auth(buyer), body: JSON.stringify({ productId: product.id, qty: 1 }) });
    order = (await (await fetch(api('/orders'), { method: 'POST', headers: auth(buyer), body: JSON.stringify({ shippingAddress: { line1: '1 Live St', city: 'Bengaluru', state: 'KA', pincode: '560001' } }) })).json()).order;
    await fetch(api('/payments/create'), { method: 'POST', headers: auth(buyer), body: JSON.stringify({ orderId: order.id }) });
    await fetch(api('/payments/mock-pay'), { method: 'POST', headers: auth(buyer), body: JSON.stringify({ orderId: order.id }) });
  }

  const browser = await launch();
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 900 });
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));

  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate((t) => localStorage.setItem('marketplace_token', t), buyer);
  await page.goto(`${BASE}/orders/${order.id}`, { waitUntil: 'networkidle2' });
  await sleep(2500);
  const status = () => page.evaluate(() => (document.body.innerText.match(/Status: \w+/) || [''])[0]);
  const before = await status();

  await fetch(api(`/orders/${order.id}/seller-status`), { method: 'PUT', headers: auth(seller), body: JSON.stringify({ status: 'shipped' }) });
  let after = before;
  for (let i = 0; i < 40; i++) {
    after = await status();
    if (/Shipped/.test(after)) break;
    await sleep(250);
  }
  await page.screenshot({ path: `${process.env.AUDIT_OUT || __dirname + '/shots'}/live-order-after.png` });
  await browser.close();

  console.log(`  the page said "${before}" before the seller changed it, and "${after}" after, with no reload`);
  const ok = /Confirmed/.test(before) && /Shipped/.test(after) && problems.length === 0;
  console.log(ok ? 'PASS: the open order page followed the seller' : 'FAIL');
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
