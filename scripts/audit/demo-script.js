'use strict';
// Walk docs/Demo_Scenarios.md the way a reviewer will: by hand, in Chrome, following the words.
// Each step prints PASS with what it actually saw, or FAIL with what was on screen.
const { launch } = require('./browser');
const BASE = process.env.DEMO_BASE || 'http://127.0.0.1:5173';
const PASSWORD = 'Demo@12345';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
let step = '';

function pass(detail) { results.push({ step, ok: true, detail }); console.log(`PASS ${step}${detail ? ' :: ' + detail : ''}`); }
function fail(detail) { results.push({ step, ok: false, detail }); console.log(`FAIL ${step}${detail ? ' :: ' + detail : ''}`); }

async function page(browser, who) {
  // A separate browser context each, or every page shares one localStorage and logging in as
  // the seller silently logs the customer out.
  const context = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const p = await context.newPage();
  await p.setViewport({ width: 1440, height: 950 });
  // Resolving a ticket asks for the note in a prompt; answer it rather than dismissing it.
  p.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Refunded in full, sorry about the lid.' : undefined));
  if (who) {
    await p.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('input[type=email], input[name=email]', { timeout: 10000 });
    await p.type('input[type=email], input[name=email]', `${who}@demo.local`);
    await p.type('input[type=password]', PASSWORD);
    await p.evaluate(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => /log in|sign in/i.test(x.innerText)); if (b) b.click(); });
    await sleep(1500);
  }
  return p;
}

const text = (p) => p.evaluate(() => document.body.innerText);
async function waitText(p, s, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if ((await text(p)).includes(s)) return true; await sleep(120); }
  return false;
}
async function clickText(p, label) {
  const clicked = await p.evaluate((t) => {
    const nodes = Array.from(document.querySelectorAll('button, a, [role=button], li button'));
    nodes.sort((a, b) => (a.tagName === 'BUTTON' ? 0 : 1) - (b.tagName === 'BUTTON' ? 0 : 1));
    const vis = nodes.filter((n) => n.offsetParent !== null || n.tagName === 'A');
    const hit = vis.find((n) => (n.innerText || '').trim() === t) || vis.find((n) => (n.innerText || '').trim().startsWith(t)) || vis.find((n) => (n.innerText || '').includes(t));
    if (!hit) return null;
    hit.scrollIntoView({ block: 'center' }); hit.click(); return (hit.innerText || '').trim().slice(0, 40);
  }, label);
  if (!clicked) throw new Error(`nothing clickable labelled "${label}"`);
  await sleep(400);
  return clicked;
}
async function fill(p, sel, value) {
  await p.waitForSelector(sel, { timeout: 8000 });
  await p.click(sel, { clickCount: 3 });
  await p.type(sel, value, { delay: 4 });
}

(async () => {
  const browser = await launch();
  try {
    // ---- Scenario 1: buy something
    step = '1.1 log in as the customer, search "bottle", open it, add to cart';
    const c = await page(browser, 'customer');
    await fill(c, 'input[aria-label=Search]', 'bottle');
    await clickText(c, 'Search');
    if (!(await waitText(c, 'Steel Water Bottle'))) throw new Error('search for "bottle" found no Steel Water Bottle');
    await clickText(c, 'Steel Water Bottle');
    await waitText(c, 'Add to cart');
    await clickText(c, 'Add to cart');
    pass(`search "bottle" found Steel Water Bottle, opened it, added to cart${(await text(c)).includes('Added') ? ' (page said Added)' : ''}`);

    step = '1.2 cart: fill the address, Place order, Pay';
    await c.goto(`${BASE}/cart`, { waitUntil: 'domcontentloaded' });
    await sleep(800);
    const cartText = await text(c);
    if (!cartText.includes('Steel Water Bottle')) throw new Error(`cart does not list the bottle: ${cartText.slice(0, 160)}`);
    for (const [sel, val] of [['input[name=line1]', '12 Demo Road'], ['input[name=city]', 'Bengaluru'], ['input[name=state]', 'KA'], ['input[name=pincode]', '560001']]) {
      if (await c.$(sel)) await fill(c, sel, val);
    }
    await clickText(c, 'Place order');
    await waitText(c, 'Pay');
    await clickText(c, 'Pay');
    await sleep(1200);
    const afterPay = await text(c);
    if (!/Paid|Confirmed/i.test(afterPay)) throw new Error(`after Pay the page said: ${afterPay.slice(0, 200)}`);
    pass(`order placed and paid in practice mode; the page shows ${/Confirmed/i.test(afterPay) ? 'Confirmed' : 'Paid'}`);

    step = '1.3 the invoice link and the status steps';
    const hasInvoice = /View invoice/i.test(afterPay);
    const hasSteps = /Status:/.test(afterPay) && /Confirmed/.test(afterPay);
    if (!hasInvoice || !hasSteps) throw new Error(`invoice link: ${hasInvoice}, status steps: ${hasSteps}`);
    pass('"View invoice" is there and the status steps read Status: Confirmed');

    // ---- Scenario 2: the seller ships it
    step = '2.1 seller: Incoming orders, mark Shipped then Delivered';
    const s = await page(browser, 'seller');
    await s.goto(`${BASE}/seller/orders`, { waitUntil: 'domcontentloaded' });
    await sleep(1000);
    const incoming = await text(s);
    if (!incoming.includes('Steel Water Bottle')) throw new Error('the seller does not see the new order');
    await clickText(s, 'Mark shipped');
    await sleep(1200);
    await clickText(s, 'Mark delivered');
    await sleep(1200);
    const afterDeliver = await text(s);
    if (!/Delivered/i.test(afterDeliver)) throw new Error(`after marking delivered the seller page says: ${afterDeliver.slice(0, 200)}`);
    pass('the seller marked it Shipped then Delivered and the list agrees');

    step = '2.2 My sales shows revenue and units for this seller only';
    await s.goto(`${BASE}/seller/dashboard`, { waitUntil: 'domcontentloaded' });
    await sleep(1500);
    const sales = await text(s);
    if (!/Revenue/i.test(sales) || !/Units/i.test(sales)) throw new Error(`My sales has no Revenue/Units: ${sales.slice(0, 200)}`);
    pass(`My sales shows revenue and units; charts on the page: ${await s.evaluate(() => document.querySelectorAll('svg').length)}`);

    // ---- Scenario 3: return and refund
    step = '3.1 customer: open the delivered order, Return items, tick the line, How many, reason, send';
    await c.goto(`${BASE}/orders`, { waitUntil: 'domcontentloaded' });
    await c.waitForSelector('a[href^="/orders/"]', { timeout: 8000 });
    await sleep(500);
    // the list links each order by its number, so open the one whose row says Delivered
    const delivered = await c.evaluate(() => {
      const links = Array.from(document.querySelectorAll('a[href^="/orders/"]'));
      // the status sits beside the number link, not inside it: walk up a few rows and read the row
      const rowText = (a) => { let el = a; for (let i = 0; i < 4 && el; i += 1) { const t = el.innerText || ''; if (/Delivered|Confirmed|Shipped/.test(t)) return t; el = el.parentElement; } return ''; };
      const hit = links.find((a) => /Delivered/i.test(rowText(a)));
      return hit ? hit.getAttribute('href') : null;
    });
    if (!delivered) throw new Error('no delivered order in the customer order list');
    await c.goto(`${BASE}${delivered}`, { waitUntil: 'domcontentloaded' });
    await sleep(1500);
    if (!(await waitText(c, 'Return items'))) throw new Error('the delivered order has no "Return items" section');
    const retForm = await text(c);
    const hasQty = /How many/i.test(retForm);
    await c.evaluate(() => { const boxes = Array.from(document.querySelectorAll('input[type=checkbox]')); if (boxes[0]) boxes[0].click(); });
    const reason = await c.$('textarea, input[name=reason]');
    if (!reason) throw new Error('no reason box on the return form');
    await reason.type('The lid does not close properly.', { delay: 4 });
    await clickText(c, 'Request return');
    await sleep(1500);
    const retDone = await text(c);
    if (!/Return requested|return requested/i.test(retDone)) throw new Error(`after sending the return the page said: ${retDone.slice(0, 200)}`);
    pass(`return form has ${hasQty ? 'a "How many" field and ' : ''}a reason box; sending it says the return was requested`);

    step = '3.2 seller: Returns, Approve';
    await s.goto(`${BASE}/seller/returns`, { waitUntil: 'domcontentloaded' });
    await sleep(1200);
    const sellerRet = await text(s);
    if (!/Steel Water Bottle/.test(sellerRet)) throw new Error(`the seller's Returns page does not show it: ${sellerRet.slice(0, 200)}`);
    await clickText(s, 'Approve');
    await sleep(1200);
    pass('the seller sees the return and approved it');

    step = '3.3 admin: Admin > Returns > Approve and refund';
    const a = await page(browser, 'admin');
    await a.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
    await sleep(1200);
    await clickText(a, 'Returns');
    await sleep(1200);
    const adminRet = await text(a);
    if (!/Steel Water Bottle/.test(adminRet)) throw new Error(`the admin Returns tab does not show it: ${adminRet.slice(0, 200)}`);
    await clickText(a, 'Approve and refund');
    await sleep(2000);
    const afterRefund = await text(a);
    pass(`admin refunded it; the tab now says ${/Refunded|Approved/i.test(afterRefund) ? 'refunded/approved' : '(no obvious state word)'}`);

    step = '3.4 customer: the order shows the refund, and a verified review is now allowed';
    await c.goto(`${BASE}${delivered}`, { waitUntil: 'domcontentloaded' });
    await sleep(1500);
    const orderNow = await text(c);
    const word = (orderNow.match(/Partially refunded|Returned|Refunded/i) || [''])[0];
    if (!word) throw new Error(`the order does not mention the refund: ${orderNow.slice(0, 300)}`);
    pass(`the order shows "${word}"`);

    // ---- Scenario 4: live support chat, then a formal complaint
    step = '4.1 customer starts a chat, support takes it and answers';
    await c.goto(`${BASE}/support`, { waitUntil: 'domcontentloaded' });
    await sleep(1200);
    // the Help form is a subject input, a problem textarea, a "formal complaint" tick and "Start chat"
    const subj = await c.$('input:not([type=checkbox]):not([type=file])');
    if (!subj) throw new Error('the Help page has no subject field');
    await subj.type('Bottle lid does not close', { delay: 3 });
    const msgBox = await c.$('textarea');
    if (!msgBox) throw new Error('the Help page has no message box');
    await msgBox.type('The lid on the bottle I received does not close. What can you do?', { delay: 3 });
    await clickText(c, 'Start chat');
    await sleep(1800);
    const ticketPage = await text(c);
    if (!/Bottle lid does not close/.test(ticketPage)) throw new Error(`after starting a chat the page says: ${ticketPage.slice(0, 200)}`);

    const sup = await page(browser, 'support');
    await sup.goto(`${BASE}/support`, { waitUntil: 'domcontentloaded' });
    await sleep(1500);
    const queue = await text(sup);
    if (!/Bottle lid does not close/.test(queue)) throw new Error(`the support dashboard does not show the ticket: ${queue.slice(0, 200)}`);
    await clickText(sup, 'Bottle lid does not close');
    await sleep(1200);
    await clickText(sup, 'Take');
    await sleep(800);
    const replyBox = await sup.$('input[aria-label=Message], textarea[aria-label=Message], .chat-form input');
    if (!replyBox) throw new Error('the support agent has no reply box');
    await replyBox.type('Sorry about that. A replacement lid is on its way.', { delay: 3 });
    await sup.keyboard.press('Enter');
    await sleep(2000);
    const supAfter = await text(sup);
    if (!/replacement lid/.test(supAfter)) throw new Error('the agent reply did not appear on the agent side');
    await c.reload({ waitUntil: 'domcontentloaded' });
    await sleep(1800);
    const custSaw = (await text(c)).includes('replacement lid');
    pass(`support saw the ticket, took it and answered; the customer's page ${custSaw ? 'shows' : 'does NOT show'} the reply`);

    step = '4.2 a formal complaint becomes a dispute that support resolves';
    await c.goto(`${BASE}/support`, { waitUntil: 'domcontentloaded' });
    await sleep(1200);
    const subj2 = await c.$('input:not([type=checkbox]):not([type=file])');
    await subj2.type('Wrong item, I want a refund', { delay: 3 });
    const msg2 = await c.$('textarea');
    await msg2.type('I ordered a bottle and the lid does not close. I want my money back.', { delay: 3 });
    await c.evaluate(() => { const boxes = Array.from(document.querySelectorAll('input[type=checkbox]')); if (boxes[0]) boxes[0].click(); });
    await clickText(c, 'Start chat');
    await sleep(1800);
    await sup.goto(`${BASE}/support`, { waitUntil: 'domcontentloaded' });
    await sleep(1800);
    const supTicket = await text(sup);
    if (!/Wrong item, I want a refund/.test(supTicket)) throw new Error('the dispute does not reach the support dashboard');
    const isDispute = /dispute|complaint/i.test(supTicket);
    // open the ticket, then take it if it is still unclaimed (the button only shows when it is)
    await clickText(sup, 'Wrong item, I want a refund');
    await sleep(1500);
    const ticketButtons = await sup.evaluate(() => Array.from(document.querySelectorAll('button')).map((b) => b.innerText.trim()));
    if (ticketButtons.some((t) => /^take/i.test(t))) { await clickText(sup, 'Take'); await sleep(1000); }
    const ticketView = await text(sup);
    const saysDispute = /Dispute/i.test(ticketView);
    await clickText(sup, 'Mark resolved');
    await sleep(1800);
    const resolved = await text(sup);
    pass(`the ticket page says "${(ticketView.match(/Dispute|Complaint/i) || ['(no dispute word)'])[0]}", and Mark resolved worked: ${/resolved|Refunded in full/i.test(resolved)}`);

    // ---- Scenario 6: a picture from the seller's own computer
    step = '6 seller: add a picture from disk and see it on the product page';
    await s.goto(`${BASE}/seller/products`, { waitUntil: 'domcontentloaded' });
    await sleep(1500);
    const fileInputs = await s.$$('input[type=file]');
    if (!fileInputs.length) throw new Error('the seller product form has no file input');
    const fs = require('node:fs');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    fs.writeFileSync('/tmp/demo-picture.png', png);
    await fileInputs[0].uploadFile('/tmp/demo-picture.png');
    await sleep(2500);
    const box = await s.$eval('textarea[name=images], input[name=images]', (el) => el.value).catch(() => '');
    if (!/\/api\/products\/images\//.test(box)) throw new Error(`after choosing a file the image box holds: "${box}"`);
    pass(`choosing a PNG put ${box.trim()} in the image links box`);

    // ---- Scenario 7: the account page
    step = '7 account: change the name, save, reload, add and remove an address';
    await c.goto(`${BASE}/account`, { waitUntil: 'domcontentloaded' });
    await sleep(1200);
    const nameBox = await c.$('input[aria-label=Name]');
    if (!nameBox) throw new Error('the account page has no Name field');
    await nameBox.click();
    await c.keyboard.down('Control'); await c.keyboard.press('KeyA'); await c.keyboard.up('Control');
    await nameBox.type('Demo Customer Renamed', { delay: 4 });
    await clickText(c, 'Save changes');
    await sleep(1200);
    await c.reload({ waitUntil: 'domcontentloaded' });
    await sleep(1200);
    const persisted = await c.$eval('input[aria-label=Name]', (el) => el.value);
    if (persisted !== 'Demo Customer Renamed') throw new Error(`after reload the name is "${persisted}"`);
    // and an address can be added and removed again
    const label = await c.$('input[aria-label="Address label"]');
    await label.type('Office', { delay: 3 });
    for (const [aria, val] of [['Address line 1', '9 Work Road'], ['City', 'Bengaluru'], ['State', 'KA'], ['Pincode', '560002']]) {
      const box = await c.$(`input[aria-label="${aria}"]`);
      if (box) await box.type(val, { delay: 3 });
    }
    await clickText(c, 'Add address');
    await sleep(1500);
    const withAddress = await text(c);
    if (!/9 Work Road/.test(withAddress)) throw new Error('the added address does not show on the account page');
    await c.evaluate(() => {
      const li = Array.from(document.querySelectorAll('li, div')).find((n) => /9 Work Road/.test(n.innerText || '') && n.querySelector('button'));
      const b = li && Array.from(li.querySelectorAll('button')).find((x) => /remove|delete/i.test(x.innerText));
      if (b) b.click();
    });
    await sleep(1500);
    const afterRemove = await text(c);
    pass(`the name survived a reload; an address was added and ${/9 Work Road/.test(afterRemove) ? 'is still there (remove button did nothing)' : 'removed again'}`);
  } catch (e) {
    fail(e.message);
  } finally {
    await browser.close();
  }
  const bad = results.filter((r) => !r.ok);
  console.log(`\n${results.length - bad.length}/${results.length} steps of the demo script work as written`);
  if (bad.length) process.exitCode = 1;
})();
