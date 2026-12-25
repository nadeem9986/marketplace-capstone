'use strict';
// One small client for the backend (same gateway as the web app). Token storage and fetch are passed in,
// so it can run in the app (AsyncStorage + real fetch) and in tests (fakes).
class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

function createApi({ baseUrl, storage, fetchImpl = (...a) => fetch(...a) }) {
  let token = null;
  // The gateway address can change while the app is running (the Server screen), so this is a
  // variable, not a constant baked in at start-up.
  let base = String(baseUrl || '').replace(/\/+$/, '');
  const root = () => `${base}/api`;

  async function call(path, { method = 'GET', body, auth = true } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (auth && token) headers.authorization = `Bearer ${token}`;
    let res;
    try { res = await fetchImpl(root() + path, { method, headers, body: body ? JSON.stringify(body) : undefined }); }
    catch { throw new ApiError(0, 'NETWORK', `Cannot reach the server at ${base}. Open the Server tab, check the address, and make sure the server is running.`); }
    if (res.status === 204) return null;
    let data = null;
    try { data = await res.json(); } catch { /* empty body */ }
    if (!res.ok) {
      if (res.status === 401) { token = null; await storage.removeItem('token'); }
      const e = (data && data.error) || {};
      throw new ApiError(res.status, e.code || 'ERROR', e.message || `Request failed (${res.status})`);
    }
    return data;
  }
  const qs = (p) => { const s = new URLSearchParams(); for (const [k, v] of Object.entries(p)) if (v !== '' && v != null) s.set(k, v); const t = s.toString(); return t ? `?${t}` : ''; };

  return {
    call,
    get token() { return token; },
    get baseUrl() { return base; },
    // Switch server without rebuilding the client: the token belongs to the old one, so it is dropped.
    setBaseUrl(url) { base = String(url || '').replace(/\/+$/, ''); token = null; },
    // Is anything answering at this address? Used before a new address is saved.
    async checkServer(url) {
      const target = `${String(url || '').replace(/\/+$/, '')}/api/users/health`;
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), 6000) : null;
      try { const res = await fetchImpl(target, ctl ? { signal: ctl.signal } : {}); return !!res.ok; }
      catch { return false; }
      finally { if (timer) clearTimeout(timer); }
    },
    async restore() { token = await storage.getItem('token'); if (!token) return null; try { return (await call('/users/me')).user; } catch { return null; } },
    async login(email, password) { const r = await call('/users/login', { method: 'POST', body: { email, password }, auth: false }); token = r.token; await storage.setItem('token', token); return r.user; },
    async register(body) { const r = await call('/users/register', { method: 'POST', body: { ...body, role: 'customer' }, auth: false }); return r; },
    async logout() { token = null; await storage.removeItem('token'); },
    products: (params = {}) => call(`/products${qs(params)}`, { auth: false }),
    product: (id) => call(`/products/${id}`, { auth: false }),
    reviews: (id) => call(`/products/${id}/reviews`, { auth: false }),
    addReview: (id, rating, comment) => call(`/products/${id}/reviews`, { method: 'POST', body: { rating, comment } }),
    cart: () => call('/orders/cart'),
    addToCart: (productId, qty = 1, variantId) => call('/orders/cart/items', { method: 'POST', body: { productId, variantId, qty } }),
    setCartQty: (itemId, qty) => call(`/orders/cart/items/${itemId}`, { method: 'PUT', body: { qty } }),
    removeFromCart: (itemId) => call(`/orders/cart/items/${itemId}`, { method: 'DELETE' }),
    placeOrder: (shippingAddress) => call('/orders', { method: 'POST', body: { shippingAddress } }),
    orders: () => call('/orders'),
    order: (id) => call(`/orders/${id}`),
    cancelOrder: (id) => call(`/orders/${id}/cancel`, { method: 'POST' }),
    requestReturn: (id, itemIds, reason, images = []) => call(`/orders/${id}/returns`, { method: 'POST', body: { itemIds, reason, images } }),
    myReturns: () => call('/orders/returns/mine'),
    // Practice payment (mock mode). Real Razorpay needs a native SDK that Expo Go does not include.
    async payPractice(orderId) { await call('/payments/create', { method: 'POST', body: { orderId } }); return call('/payments/mock-pay', { method: 'POST', body: { orderId } }); },
    tickets: () => call('/support/tickets'),
    ticket: (id) => call(`/support/tickets/${id}`),
    openTicket: (subject, message, orderId, type = 'support') => call('/support/tickets', { method: 'POST', body: { subject, message, orderId, type } }),
    sendMessage: (id, text) => call(`/support/tickets/${id}/messages`, { method: 'POST', body: { text } }),
  };
}
module.exports = { createApi, ApiError };
