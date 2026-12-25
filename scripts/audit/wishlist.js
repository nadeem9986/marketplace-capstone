'use strict';
// The wishlist and the product filters, against a running gateway. The brief asks for both (F3 search,
// filter by price and rating; F10 wishlist), and they share one screen, so what needs proving is that
// they do not get in each other's way: a saved product stays saved while filters, sorting and paging
// change the grid under it, a wishlist belongs to one account, and a saved product that is removed or
// sold out does not break the page.
const API = process.env.WISH_API || 'http://127.0.0.1:8090/api';
const PW = 'Wish@12345';
const stamp = Date.now();
const rows = [];
function check(name, ok, detail) { rows.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`); }

async function call(method, path, { token, body } = {}) {
  const r = await fetch(`${API}${path}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
}
async function signup(role = 'customer') {
  const email = `${role}.wish.${stamp}.${Math.random().toString(36).slice(2, 6)}@wish.local`;
  const reg = await call('POST', '/users/register', { body: { name: 'Wish Tester', email, password: PW, role } });
  if (reg.status >= 400) throw new Error(`register ${role} failed: ${reg.status} ${JSON.stringify(reg.body)}`);
  const l = await call('POST', '/users/login', { body: { email, password: PW } });
  return l.body.token;
}
const ids = (list) => list.map((p) => p.id).sort();

(async () => {
  const cust = await signup('customer');
  const other = await signup('customer');
  // the demo seller, because a newly registered seller account waits for admin approval before it can list
  const admin = (await call('POST', '/users/login', { body: { email: 'admin@demo.local', password: 'Demo@12345' } })).body.token;
  const seller = (await call('POST', '/users/login', { body: { email: 'seller@demo.local', password: 'Demo@12345' } })).body.token;
  if (!seller) throw new Error('the demo seller could not log in');

  // three of the seller's own products, so this run can delete one without touching demo data
  const catRes = (await call('GET', '/products/categories')).body;
  const cats = catRes.categories || catRes || [];
  const catId = (cats[0] && cats[0].id) || (await call('POST', '/products/categories', { token: admin, body: { name: `Wish Cat ${stamp}` } })).body.category.id;
  const made = [];
  for (let i = 0; i < 3; i++) {
    const p = await call('POST', '/products', { token: seller, body: { name: `Wish Probe ${stamp} ${i}`, description: 'wishlist audit', price: 100 + i * 250, stock: 5, images: [], categoryId: catId } });
    if (p.status >= 400) throw new Error(`product ${i} failed: ${p.status} ${JSON.stringify(p.body)}`);
    made.push(p.body.product);
  }
  const [a, b, c] = made;
  check('the seller can list products to save', made.length === 3, `₹${made.map((p) => p.price).join(', ₹')}`);

  // --- save three, and read them back
  for (const p of made) {
    const r = await call('PUT', `/products/wishlist/${p.id}`, { token: cust });
    if (r.status !== 204) throw new Error(`wishlist add failed: ${r.status} ${JSON.stringify(r.body)}`);
  }
  const saved = (await call('GET', '/products/wishlist', { token: cust })).body.products;
  check('three saved products come back in the wishlist', saved.length === 3 && JSON.stringify(ids(saved)) === JSON.stringify(ids(made)), `${saved.length} saved`);

  // saving the same product twice must not double it
  await call('PUT', `/products/wishlist/${a.id}`, { token: cust });
  const twice = (await call('GET', '/products/wishlist', { token: cust })).body.products;
  check('saving the same product twice does not duplicate it', twice.length === 3, `${twice.length} saved after saving one again`);

  // --- the wishlist is per account
  const otherList = (await call('GET', '/products/wishlist', { token: other })).body.products;
  check('a second customer sees an empty wishlist', otherList.length === 0, `${otherList.length} products`);
  await call('PUT', `/products/wishlist/${b.id}`, { token: other });
  const custStill = (await call('GET', '/products/wishlist', { token: cust })).body.products;
  const otherNow = (await call('GET', '/products/wishlist', { token: other })).body.products;
  check('one customer saving a product does not add it to the other', custStill.length === 3 && otherNow.length === 1 && otherNow[0].id === b.id,
    `customer ${custStill.length}, other ${otherNow.length}`);

  // --- the filters and the sort change the grid, never the wishlist
  const queries = [
    ['price filter', 'minPrice=200&maxPrice=600'],
    ['rating filter', 'minRating=0'],
    ['search text', `q=${encodeURIComponent('Wish Probe')}`],
    ['search that matches nothing', 'q=zzzz-no-such-product'],
    ['sort by price', 'sort=price_asc'],
    ['sort by rating', 'sort=rating'],
    ['page 1', 'page=1'],
    ['page 2', 'page=2'],
    ['everything at once', 'minPrice=100&maxPrice=10000&minRating=0&sort=price_desc&page=1'],
  ];
  let stable = true; const notes = [];
  for (const [label, q] of queries) {
    const grid = (await call('GET', `/products?limit=100&${q}`)).body.products;
    const list = (await call('GET', '/products/wishlist', { token: cust })).body.products;
    if (list.length !== 3) { stable = false; notes.push(`${label}: wishlist became ${list.length}`); }
    notes.push(`${label}: grid ${grid.length}`);
  }
  check('filters, sorting and paging never change the wishlist', stable, notes.slice(0, 4).join(', '));

  // a saved product is still visible in an unfiltered grid, which is how the page draws its heart
  const all = (await call('GET', '/products?limit=200&sort=newest')).body.products;
  const visible = made.filter((p) => all.some((x) => x.id === p.id)).length;
  check('every saved product still appears in the unfiltered grid', visible === 3, `${visible} of 3 on page 1 of the grid`);

  // the filter actually filters: a price window that excludes the cheap product must not return it
  const narrow = (await call('GET', '/products?limit=200&minPrice=200&maxPrice=600')).body.products;
  check('a price window really excludes what is outside it', !narrow.some((p) => p.id === a.id) && narrow.some((p) => p.id === b.id),
    `${narrow.length} products between ₹200 and ₹600`);

  // --- removing
  const del = await call('DELETE', `/products/wishlist/${c.id}`, { token: cust });
  const afterDel = (await call('GET', '/products/wishlist', { token: cust })).body.products;
  check('removing a product takes it out of the wishlist', del.status === 204 && afterDel.length === 2, `${afterDel.length} left`);
  const delAgain = await call('DELETE', `/products/wishlist/${c.id}`, { token: cust });
  check('removing it again is a clean 404, not a crash', delAgain.status === 404, `status ${delAgain.status}`);

  // --- a saved product the seller removes must disappear without breaking the list
  await call('DELETE', `/products/${b.id}`, { token: seller });
  const afterRemoved = await call('GET', '/products/wishlist', { token: cust });
  check('a saved product that is removed leaves the wishlist cleanly', afterRemoved.status === 200 && !afterRemoved.body.products.some((p) => p.id === b.id),
    `status ${afterRemoved.status}, ${afterRemoved.body.products.length} left`);

  // --- a saved product that sells out stays saved, and says it is out of stock
  const soldOut = await call('PUT', `/products/${a.id}`, { token: seller, body: { stock: 0 } });
  const afterSoldOut = (await call('GET', '/products/wishlist', { token: cust })).body.products;
  const line = afterSoldOut.find((p) => p.id === a.id);
  check('a saved product that sells out stays in the wishlist and shows stock 0',
    soldOut.status < 400 && !!line && line.stock === 0, line ? `stock ${line.stock}` : 'missing from the wishlist');

  // --- who may touch a wishlist
  const anon = await call('GET', '/products/wishlist');
  check('the wishlist needs a login', anon.status === 401, `status ${anon.status}`);
  const asSeller = await call('GET', '/products/wishlist', { token: seller });
  check('a seller account has no customer wishlist', asSeller.status === 403 || asSeller.status === 401, `status ${asSeller.status}`);
  const beforeOther = (await call('GET', '/products/wishlist', { token: cust })).body.products;
  const otherWish = await call('PUT', `/products/wishlist/${a.id}`, { token: other });
  const custList = (await call('GET', '/products/wishlist', { token: cust })).body.products;
  check('another account saving the same product leaves this wishlist alone',
    otherWish.status === 204 && custList.length === beforeOther.length, `${beforeOther.length} before, ${custList.length} after`);

  // --- clean up what this run created
  await call('DELETE', `/products/${a.id}`, { token: seller });
  await call('DELETE', `/products/${c.id}`, { token: seller });

  const bad = rows.filter((r) => !r.ok);
  console.log(`\n${rows.length - bad.length}/${rows.length} as expected`);
  if (bad.length) process.exitCode = 1;
})().catch((e) => { console.error('WISHLIST ERROR', e.message); process.exitCode = 2; });
