'use strict';
// The mobile app's own API client, driven against a live gateway. Everything else about the app was
// tested with fakes (mobile/test uses a fake fetch); this is the layer a person meets the moment they
// install the APK and type a server address, so it is worth proving against the real thing: the same
// client the screens use, the same gateway the web app uses, real tokens, real HTTP.
const path = require('node:path');
const { createApi, ApiError } = require(path.join(__dirname, '..', '..', 'mobile', 'src', 'api.js'));
const { validateApiBase } = require(path.join(__dirname, '..', '..', 'mobile', 'src', 'logic.js'));

const API = process.env.MOB_API || 'http://127.0.0.1:8090/api';
const BASE = API.replace(/\/api$/, '');
const DEMO = { email: 'customer@demo.local', password: 'Demo@12345' };
const rows = [];
function check(name, ok, detail) { rows.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`); }
function memoryStorage() { const m = new Map(); return { getItem: async (k) => m.get(k) || null, setItem: async (k, v) => { m.set(k, v); }, removeItem: async (k) => { m.delete(k); }, m }; }

(async () => {
  const storage = memoryStorage();
  const api = createApi({ baseUrl: BASE, storage });

  // --- the address rules the Server screen uses, against the address we are actually using
  // The rule is about what a phone can reach, so it is checked on a LAN address: this audit runs on the
  // gateway's own machine, where 127.0.0.1 is correct but a phone could never use it.
  const good = validateApiBase('http://192.168.1.20:8080');
  check('a normal LAN address passes the app\'s own check', good.ok === true, good.ok ? good.value : good.message);
  const bad = validateApiBase('http://localhost:8080');
  check('localhost is refused with the reason a phone cannot use it', bad.ok === false && /phone itself/.test(bad.message), bad.message);

  // --- can the app tell a live gateway from a dead address?
  check('checkServer says yes to the live gateway', (await api.checkServer(BASE)) === true, BASE);
  check('checkServer says no to a dead address', (await api.checkServer('http://127.0.0.1:9')) === false, 'http://127.0.0.1:9');

  // --- sign in the way the app does, and keep the token the way the app does
  const user = await api.login(DEMO.email, DEMO.password);
  check('the app can log a customer in', user && user.role === 'customer', `${user && user.email} (${user && user.role})`);
  check('the token is kept in storage, so a restart stays signed in', storage.m.get('token') === api.token && !!api.token, 'token stored');
  const restored = await api.restore();
  check('restore() gets the user back from the stored token', restored && restored.email === DEMO.email, restored && restored.email);

  // --- browsing, exactly the calls the Shop and Product screens make
  const list = await api.products({ limit: 20, sort: 'price_asc' });
  check('the shop screen\'s product list comes back', Array.isArray(list.products) && list.products.length > 0, `${list.products.length} products, total ${list.total}`);
  // audit runs leave sold-out junk products behind, so pick one that can actually be bought
  const first = list.products.find((p) => (p.stock == null || p.stock > 1) && (!p.variants || !p.variants.length || p.variants.some((v) => v.stock > 1))) || list.products[0];
  const one = await api.product(first.id);
  check('the product screen\'s single product comes back', one.product && one.product.id === first.id, one.product.name);
  const revs = await api.reviews(first.id);
  check('the reviews on the product screen come back', Array.isArray(revs.reviews), `${revs.reviews.length} reviews`);

  // --- the cart: add, change the quantity, remove
  const before = await api.cart();
  const added = await api.addToCart(first.id, 1, first.variants && first.variants[0] ? first.variants[0].id : undefined);
  const line = (added.items || []).find((i) => i.productId === first.id);
  check('adding to the cart from the app works', !!line, line ? `${line.qty} x ${line.name}` : 'not in the cart');
  if (line) {
    const bumped = await api.setCartQty(line.id, 2);
    const bumpedLine = (bumped.items || []).find((i) => i.id === line.id);
    check('changing the quantity works', bumpedLine && bumpedLine.qty === 2, bumpedLine ? `qty ${bumpedLine.qty}` : 'line gone');
    const cleaned = await api.removeFromCart(line.id);
    const goneLine = (cleaned.items || []).find((i) => i.id === line.id);
    check('removing it again works', !goneLine, `${(cleaned.items || []).length} lines left (was ${(before.items || []).length})`);
  } else {
    check('changing the quantity works', false, 'no cart line to change');
    check('removing it again works', false, 'no cart line to remove');
  }

  // --- the orders and help screens
  const orders = await api.orders();
  check('the orders screen\'s list comes back', Array.isArray(orders.orders), `${orders.orders.length} orders`);
  const tickets = await api.tickets();
  check('the help screen\'s ticket list comes back', Array.isArray(tickets.tickets), `${tickets.tickets.length} tickets`);

  // --- and a failure the app has to show rather than swallow: a bad token is a 401, not a crash
  const badTokenApi = createApi({ baseUrl: BASE, storage: memoryStorage() });
  await badTokenApi.login(DEMO.email, DEMO.password);
  badTokenApi.setBaseUrl(BASE); // drops the token, the way changing server does
  const noToken = await badTokenApi.orders().then(() => null).catch((e) => e);
  check('a call without a token fails as a 401 the screens can show', noToken instanceof ApiError && noToken.status === 401, noToken ? `${noToken.status} ${noToken.code}` : 'no error');

  // --- a wrong address is the readable message the Server screen promises, not a blank app
  const wrong = createApi({ baseUrl: 'http://127.0.0.1:9', storage: memoryStorage() });
  const network = await wrong.products().then(() => null).catch((e) => e);
  check('a wrong address gives the message that names the address and the Server tab',
    network instanceof ApiError && network.status === 0 && /Cannot reach the server at http:\/\/127\.0\.0\.1:9/.test(network.message) && /Server tab/.test(network.message),
    network ? network.message.slice(0, 90) : 'no error');

  const failed = rows.filter((r) => !r.ok);
  console.log(`\n${rows.length - failed.length}/${rows.length} as expected`);
  if (failed.length) process.exitCode = 1;
})().catch((e) => { console.error('MOBILE API ERROR', e && e.message); process.exit(2); });
