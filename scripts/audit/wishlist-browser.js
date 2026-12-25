'use strict';
// The wishlist and the filters in a real browser, which is where a person meets them. The API side is
// covered by scripts/audit/wishlist.js; this one is about what the page shows: does saving from the
// product page actually save, does the product page say a product is already saved, does the grid keep
// the saved state while filters, sorting and paging move the products under it, and does the wishlist
// page list exactly what was saved.
const { launch } = require('./browser');
const path = require('node:path');
const fs = require('node:fs');

const BASE = process.env.AUDIT_BASE || 'http://127.0.0.1:5173';
const API = process.env.AUDIT_API || 'http://127.0.0.1:8090/api';
const OUT = process.env.AUDIT_OUT || path.join(__dirname, 'shots');
const PW = 'Wish@12345';
const stamp = Date.now();
fs.mkdirSync(OUT, { recursive: true });

const rows = [];
function check(name, ok, detail) { rows.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (page) => page.evaluate(() => document.body.innerText);

async function signup() {
  const email = `browser.wish.${stamp}@wish.local`;
  const reg = await fetch(`${API}/users/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Wish Browser', email, password: PW, role: 'customer' }) });
  if (!reg.ok) throw new Error(`register failed: ${reg.status} ${await reg.text()}`);
  return { email, password: PW };
}

(async () => {
  const user = await signup();
  const browser = await launch();
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 950 });
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e).slice(0, 200)));
  page.on('response', (r) => { if (r.status() >= 500) problems.push(`${r.status()} ${r.url()}`); });

  // --- log in through the form
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
  await page.type('input[type=email]', user.email);
  await page.type('input[type=password]', user.password);
  await page.click('form button');
  await sleep(1200);
  check('a customer can log in', !(await text(page)).includes('Log in'), 'on the page after submit');

  // --- find two products on the grid, open the first
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
  await sleep(800);
  const links = await page.$$eval('a[href^="/product/"]', (as) => as.map((a) => a.getAttribute('href')));
  const first = links[0];
  if (!first) throw new Error('no product links on the home page');
  await page.goto(`${BASE}${first}`, { waitUntil: 'networkidle2' });
  await sleep(600);
  const beforeSave = await text(page);

  // --- save it from the product page
  const saveBtn = await page.$$eval('button', (bs) => bs.map((b) => b.innerText.trim()));
  const hasSave = saveBtn.some((t) => /wishlist/i.test(t));
  check('the product page offers a wishlist button', hasSave, saveBtn.filter((t) => /wishlist/i.test(t)).join(' / ') || 'none found');
  const buttons = await page.$$('button');
  let clicked = false;
  for (const b of buttons) {
    const t = await b.evaluate((el) => el.innerText);
    if (/add to wishlist/i.test(t)) { await b.click(); clicked = true; break; }
  }
  if (!clicked) throw new Error('no "Add to wishlist" button to click');
  await sleep(900);
  const afterSave = await text(page);
  check('saving says so', /(saved|added) to your wishlist/i.test(afterSave), (afterSave.match(/.*wishlist.*/i) || [''])[0].trim().slice(0, 80));

  // --- the page should show that it is saved, not offer to save it again as if it were not
  const stateButtons = await page.$$eval('button', (bs) => bs.map((b) => b.innerText.trim()));
  const stillSaysAdd = stateButtons.some((t) => /add to wishlist/i.test(t));
  check('the product page shows the product is already saved', !stillSaysAdd, stateButtons.filter((t) => /wishlist/i.test(t)).join(' / ') || 'no wishlist button');

  // --- and it survives a reload
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(900);
  const reloaded = await text(page);
  const savedAfterReload = /remove from wishlist|saved to your wishlist/i.test(reloaded);
  check('the saved state is still there after a reload', savedAfterReload, savedAfterReload ? 'shown as saved' : 'page looks unsaved after reload');

  // --- the wishlist page lists it
  await page.goto(`${BASE}/wishlist`, { waitUntil: 'networkidle2' });
  await sleep(900);
  const wishText = await text(page);
  const wishCards = await page.$$eval('a[href^="/product/"]', (as) => as.map((a) => a.getAttribute('href')));
  check('the wishlist page lists the saved product', wishCards.includes(first), `${wishCards.length} product links on the wishlist page`);
  check('the wishlist page does not say it is empty', !/nothing saved yet/i.test(wishText), (wishText.match(/.*saved.*/i) || [''])[0].trim().slice(0, 80));

  // --- filters, sorting and paging on the grid must not disturb the saved state
  const grid = [
    ['price filter', 'minPrice=100&maxPrice=100000'],
    ['rating filter', 'minRating=0'],
    ['sort by price', 'sort=price_asc'],
    ['page 2', 'page=2'],
  ];
  let stable = true; const notes = [];
  for (const [label, q] of grid) {
    await page.goto(`${BASE}/?${q}`, { waitUntil: 'networkidle2' });
    await sleep(700);
    const cards = await page.$$eval('a[href^="/product/"]', (as) => as.map((a) => a.getAttribute('href')));
    const listed = cards.includes(first);
    if (listed) {
      // the card for the saved product must say it is saved
      const marked = await page.evaluate((href) => {
        const a = document.querySelector(`a[href="${href}"]`);
        const card = a && a.closest('div');
        return !!(card && /saved|♥|❤|in wishlist/i.test(card.innerText));
      }, first);
      if (!marked) { stable = false; notes.push(`${label}: on the page but not marked saved`); }
    }
    notes.push(`${label}: ${cards.length} cards${listed ? ', saved one listed' : ', saved one not on this page'}`);
  }
  check('the grid keeps the saved state through filters, sorting and paging', stable, notes.slice(0, 3).join(' | '));

  await page.screenshot({ path: path.join(OUT, 'wishlist-browser.png'), fullPage: false });

  // --- removing from the wishlist page
  await page.goto(`${BASE}/wishlist`, { waitUntil: 'networkidle2' });
  await sleep(800);
  const removeBtns = await page.$$('button');
  let removed = false;
  for (const b of removeBtns) {
    const t = await b.evaluate((el) => el.innerText);
    if (/^remove$/i.test(t.trim())) { await b.click(); removed = true; break; }
  }
  await sleep(1000);
  const afterRemove = await text(page);
  check('removing from the wishlist page takes it off', removed && /nothing saved yet/i.test(afterRemove), removed ? (afterRemove.match(/.*saved.*/i) || ['empty'])[0].trim().slice(0, 60) : 'no Remove button');

  check('no page errors while doing all this', problems.length === 0, problems.slice(0, 2).join(' | ') || 'none');

  await browser.close();
  const bad = rows.filter((r) => !r.ok);
  console.log(`\n${rows.length - bad.length}/${rows.length} as expected`);
  if (bad.length) process.exitCode = 1;
})().catch((e) => { console.error('WISHLIST BROWSER ERROR', e.message); process.exit(2); });
