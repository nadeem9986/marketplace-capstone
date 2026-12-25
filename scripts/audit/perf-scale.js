'use strict';
// Performance with a catalogue that is not a demo. Everything else in this audit ran against a dozen
// products, which hides the two things that only show up at size: whether paging and sorting stay
// correct across many pages, and whether a page's cost grows with the catalogue. This seeds a few
// hundred products, measures the API and the pages, checks the paging and sorting maths at that size,
// then removes what it created.
const { launch } = require('./browser');
const API = process.env.SCALE_API || 'http://127.0.0.1:8090/api';
const BASE = process.env.SCALE_BASE || 'http://127.0.0.1:5173';
const PASSWORD = 'Demo@12345';
const N = Number(process.env.SCALE_N || 300);
const WISH = 50;
const stamp = Date.now();
const rows = [];
function check(name, ok, detail) { rows.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]); };

async function call(method, path, { token, body } = {}) {
  const t0 = process.hrtime.bigint();
  const r = await fetch(`${API}${path}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { status: r.status, body: text ? JSON.parse(text) : null, ms };
}
async function login(email) { return (await call('POST', '/users/login', { body: { email, password: PASSWORD } })).body.token; }

(async () => {
  const seller = await login('seller@demo.local');
  const customer = await login('customer@demo.local');
  const cats = (await call('GET', '/products/categories')).body.categories || [];
  const catId = cats[0] && cats[0].id;
  if (!catId) throw new Error('no category to put products in');

  // ---------- seed
  const before = (await call('GET', '/products?limit=1')).body.total;
  const made = [];
  const seedStart = Date.now();
  for (let i = 0; i < N; i++) {
    const r = await call('POST', '/products', { token: seller, body: { name: `Scale Item ${stamp} ${String(i).padStart(4, '0')}`, description: 'perf-scale audit', price: 100 + ((i * 37) % 9000), stock: 5, images: [], categoryId: catId } });
    if (r.status >= 400) throw new Error(`seed ${i} failed: ${r.status} ${JSON.stringify(r.body)}`);
    made.push(r.body.product);
  }
  const seedMs = Date.now() - seedStart;
  const total = (await call('GET', '/products?limit=1')).body.total;
  check('the catalogue can hold a few hundred products', total >= N, `${total} products total (${N} added in ${seedMs} ms, ${(seedMs / N).toFixed(1)} ms each)`);

  // ---------- the API at this size
  const time = async (path, runs = 12) => { const t = []; for (let i = 0; i < runs; i++) t.push((await call('GET', path)).ms); return { p50: pct(t, 50), p95: pct(t, 95), max: Math.round(Math.max(...t)) }; };
  const page1 = await time(`/products?limit=12&page=1`);
  const deepPage = await time(`/products?limit=12&page=${Math.max(1, Math.floor(total / 12) - 2)}`);
  const filtered = await time(`/products?minPrice=1000&maxPrice=5000&minRating=0&sort=price_asc&limit=12`);
  const searched = await time(`/products?q=Scale%20Item&limit=12`);
  check('the product list answers quickly at this size', page1.p95 < 500, `page 1 p50 ${page1.p50} ms, p95 ${page1.p95} ms, worst ${page1.max} ms`);
  check('a deep page costs about the same as the first', deepPage.p95 < Math.max(500, page1.p95 * 3), `deep page p50 ${deepPage.p50} ms, p95 ${deepPage.p95} ms`);
  check('a filtered, sorted search answers quickly', filtered.p95 < 800, `p50 ${filtered.p50} ms, p95 ${filtered.p95} ms`);
  check('a text search answers quickly', searched.p95 < 800, `p50 ${searched.p50} ms, p95 ${searched.p95} ms`);

  // ---------- correctness of paging and sorting at size
  const seen = new Set(); let dup = 0; let pagesWalked = 0;
  for (let page = 1; page <= Math.min(8, Math.ceil(total / 12)); page++) {
    const r = (await call('GET', `/products?limit=12&page=${page}&sort=price_asc`)).body;
    pagesWalked++;
    for (const p of r.products) { if (seen.has(p.id)) dup++; seen.add(p.id); }
  }
  check('walking eight pages never repeats a product', dup === 0, `${seen.size} distinct products over ${pagesWalked} pages, ${dup} repeats`);

  const sorted = (await call('GET', '/products?limit=50&sort=price_asc')).body.products;
  const monotonic = sorted.every((p, i) => i === 0 || p.price >= sorted[i - 1].price);
  check('sorting by price is monotonic across a full page', monotonic, `${sorted.length} products, ₹${sorted[0].price} to ₹${sorted[sorted.length - 1].price}`);

  const window = (await call('GET', '/products?limit=100&minPrice=1000&maxPrice=5000')).body.products;
  const inside = window.every((p) => p.price >= 1000 && p.price <= 5000);
  check('a price window returns only what is inside it', inside, `${window.length} products, all between ₹1000 and ₹5000`);

  const expectedPages = Math.ceil(total / 12);
  const lastPage = (await call('GET', `/products?limit=12&page=${expectedPages}`)).body;
  const pastEnd = (await call('GET', `/products?limit=12&page=${expectedPages + 1}`)).body;
  check('the last page holds the remainder, and one past the end is empty rather than an error',
    lastPage.products.length > 0 && lastPage.page === expectedPages && pastEnd.products.length === 0,
    `${lastPage.products.length} on page ${lastPage.page} of ${expectedPages}, ${pastEnd.products.length} on page ${expectedPages + 1} (total ${total})`);

  // ---------- a wishlist with many saved products
  for (const p of made.slice(0, WISH)) await call('PUT', `/products/wishlist/${p.id}`, { token: customer });
  const wishTimes = [];
  for (let i = 0; i < 8; i++) wishTimes.push((await call('GET', '/products/wishlist', { token: customer })).ms);
  const wishList = (await call('GET', '/products/wishlist', { token: customer })).body.products;
  check(`a wishlist with ${WISH} saved products answers quickly`, pct(wishTimes, 95) < 500, `p50 ${pct(wishTimes, 50)} ms, p95 ${pct(wishTimes, 95)} ms, ${wishList.length} saved`);

  // ---------- the pages, in a browser, with the catalogue at this size
  const browser = await launch();
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 950 });
  async function load(path, readySelector) {
    const t0 = Date.now();
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle2' });
    if (readySelector) await page.waitForSelector(readySelector, { timeout: 15000 });
    return Date.now() - t0;
  }
  const firstCard = 'a[href^="/product/"]';
  const homeMs = await load('/', firstCard);
  const cards = (await page.$$(firstCard)).length;
  check('the home grid draws with a big catalogue', cards > 0 && homeMs < 4000, `${cards} cards in ${homeMs} ms`);

  const filteredMs = await load('/?minPrice=1000&maxPrice=5000&sort=price_asc', firstCard);
  const filteredCards = (await page.$$(firstCard)).length;
  check('a filtered, sorted grid draws too', filteredCards > 0 && filteredMs < 4000, `${filteredCards} cards in ${filteredMs} ms`);

  const firstHref = await page.$eval(firstCard, (a) => a.getAttribute('href'));
  const productMs = await load(firstHref, 'h1');
  check('a product page draws', productMs < 4000, `${productMs} ms`);

  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.type('input[type=email], input[name=email]', 'customer@demo.local');
  await page.type('input[type=password]', PASSWORD);
  await page.evaluate(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => /log in|sign in/i.test(x.innerText)); if (b) b.click(); });
  await sleep(1500);
  const wishMs = await load('/wishlist', firstCard);
  const wishCards = (await page.$$(firstCard)).length;
  check('the wishlist page draws with many saved products', wishCards >= WISH && wishMs < 5000, `${wishCards} cards in ${wishMs} ms`);

  await browser.close();

  // ---------- clean up: remove the products this run added, and the saves
  let removed = 0;
  for (const p of made) {
    const r = await call('DELETE', `/products/${p.id}`, { token: seller });
    if (r.status < 400) removed++;
  }
  for (const p of made.slice(0, WISH)) await call('DELETE', `/products/wishlist/${p.id}`, { token: customer });
  const after = (await call('GET', '/products?limit=1')).body.total;
  check('the products this run added are gone again', removed === made.length && after <= before, `${removed}/${made.length} removed, catalogue back to ${after} (was ${before})`);

  const failed = rows.filter((r) => !r.ok);
  console.log(`\n${rows.length - failed.length}/${rows.length} as expected`);
  if (failed.length) process.exitCode = 1;
})().catch((e) => { console.error('PERF SCALE ERROR', e.message); process.exit(2); });
