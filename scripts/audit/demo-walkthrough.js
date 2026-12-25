'use strict';
// Walks the parts of docs/Demo_Scenarios.md that had not been followed in one pass: the seller's
// My sales numbers, the invoice link on a paid order, and a formal complaint that becomes a dispute
// the support agent answers and resolves.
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
  const agent = await token('support@demo.local');

  // There has to be a paid order to look at.
  let orders = ((await (await fetch(api('/orders'), { headers: auth(buyer) })).json()).orders || []);
  let paid = orders.find((o) => o.paymentStatus === 'paid');
  if (!paid) {
    const cats = await (await fetch(api('/products/categories'))).json();
    const product = (await (await fetch(api('/products'), { method: 'POST', headers: auth(seller), body: JSON.stringify({ name: `Demo Item ${Date.now().toString().slice(-5)}`, price: 300, categoryId: cats.categories[0].id, stock: 5 }) })).json()).product;
    await fetch(api('/orders/cart'), { method: 'DELETE', headers: auth(buyer) });
    await fetch(api('/orders/cart/items'), { method: 'POST', headers: auth(buyer), body: JSON.stringify({ productId: product.id, qty: 1 }) });
    paid = (await (await fetch(api('/orders'), { method: 'POST', headers: auth(buyer), body: JSON.stringify({ shippingAddress: { line1: '1 Demo St', city: 'Bengaluru', state: 'KA', pincode: '560001' } }) })).json()).order;
    await fetch(api('/payments/create'), { method: 'POST', headers: auth(buyer), body: JSON.stringify({ orderId: paid.id }) });
    await fetch(api('/payments/mock-pay'), { method: 'POST', headers: auth(buyer), body: JSON.stringify({ orderId: paid.id }) });
  }

  const b = await launch();
  const page = await b.newPage();
  await page.setViewport({ width: 1280, height: 950 });
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Refunded the shipping and apologised.' : undefined));
  const signIn = async (t) => { await page.goto(BASE, { waitUntil: 'domcontentloaded' }); await page.evaluate((x) => localStorage.setItem('marketplace_token', x), t); };

  const out = {};

  // Demo 2: the seller's own numbers.
  await signIn(seller);
  await page.goto(`${BASE}/seller/dashboard`, { waitUntil: 'networkidle2' });
  await sleep(2000);
  out.sellerDashboard = await page.evaluate(() => {
    const t = document.body.innerText;
    return { hasRevenue: /Revenue/.test(t), hasUnits: /Units sold/.test(t), charts: document.querySelectorAll('[role=img][aria-label="bar chart"]').length };
  });

  // Demo 1: the invoice link on a paid order.
  await signIn(buyer);
  await page.goto(`${BASE}/orders/${paid.id}`, { waitUntil: 'networkidle2' });
  await sleep(2000);
  out.invoiceLink = await page.evaluate(() => {
    const a = Array.from(document.querySelectorAll('a')).find((x) => /invoice/i.test(x.innerText));
    return a ? a.getAttribute('href') : null;
  });
  if (out.invoiceLink) {
    await page.goto(BASE + out.invoiceLink, { waitUntil: 'networkidle2' });
    await sleep(1500);
    out.invoice = await page.evaluate(() => ({ text: document.body.innerText.slice(0, 120).replace(/\n/g, ' | '), hasTotal: /Total/i.test(document.body.innerText) }));
  }

  // Demo 4: a formal complaint becomes a dispute, and support answers and resolves it.
  const subject = `Audit complaint ${Date.now().toString().slice(-5)}`;
  await page.goto(`${BASE}/support`, { waitUntil: 'networkidle2' });
  await sleep(1500);
  await page.type('input', subject, { delay: 8 });
  await page.type('textarea', 'The box arrived crushed and nobody answered my email.', { delay: 2 });
  await page.evaluate(() => { const cb = document.querySelector('input[type=checkbox]'); if (cb) cb.click(); });
  await page.evaluate(() => { const b2 = Array.from(document.querySelectorAll('button')).find((x) => x.innerText.trim() === 'Start chat'); if (b2) b2.click(); });
  await sleep(2500);
  out.customerTicketUrl = page.url();
  out.customerSeesDispute = await page.evaluate(() => /dispute|complaint/i.test(document.body.innerText));

  await signIn(agent);
  await page.goto(`${BASE}/agent`, { waitUntil: 'networkidle2' });
  await sleep(2500);
  out.agentSeesTicket = await page.evaluate((s) => document.body.innerText.includes(s), subject);
  await page.evaluate((s) => { const btn = Array.from(document.querySelectorAll('button')).find((x) => (x.innerText || '').includes(s)); if (btn) btn.click(); }, subject);
  await sleep(2000);
  out.agentOpenedTicket = await page.evaluate((s) => document.body.innerText.includes(s), subject);
  out.agentCanReply = await page.evaluate(() => Boolean(document.querySelector('input[aria-label=Message]')));
  if (out.agentCanReply) {
    await page.evaluate(() => { const t = Array.from(document.querySelectorAll('button')).find((x) => x.innerText.trim() === 'Take this chat'); if (t) t.click(); });
    await sleep(1200);
    await page.type('input[aria-label=Message]', 'Sorry about that. I have refunded the shipping.', { delay: 2 });
    await page.evaluate(() => { const s2 = Array.from(document.querySelectorAll('button')).find((x) => x.innerText.trim() === 'Send'); if (s2) s2.click(); });
    await sleep(2000);
    out.replyShown = await page.evaluate(() => /refunded the shipping/i.test(document.body.innerText));
    await page.evaluate(() => { const r = Array.from(document.querySelectorAll('button')).find((x) => x.innerText.trim() === 'Mark resolved'); if (r) r.click(); });
    await sleep(2200);
    out.resolutionShown = await page.evaluate(() => /Resolution:/.test(document.body.innerText));
    out.resolvedStatus = await page.evaluate(() => /Resolved/.test(document.body.innerText));
  }

  await b.close();
  console.log(JSON.stringify({ ...out, problems }, null, 1));
  const ok = out.sellerDashboard.hasRevenue && out.sellerDashboard.hasUnits && out.sellerDashboard.charts > 0
    && out.invoiceLink && out.invoice && out.invoice.hasTotal
    && out.customerSeesDispute && out.agentSeesTicket && out.agentCanReply && out.replyShown && out.resolutionShown && out.resolvedStatus && problems.length === 0;
  console.log(ok ? 'PASS: seller numbers, invoice and the dispute path all work as the demo says' : 'FAIL');
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
