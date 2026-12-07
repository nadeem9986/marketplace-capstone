'use strict';
// How the Order service talks to the Product service. Tests replace this with a fake.
const { HttpError } = require('./errors');

function createProductClient({ baseUrl, internalKey }) {
  async function call(path, { method = 'GET', body, internal } = {}) {
    let res;
    try {
      res = await fetch(baseUrl + path, {
        method,
        headers: { 'content-type': 'application/json', ...(internal ? { 'x-internal-key': internalKey } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new HttpError(503, 'PRODUCT_SERVICE_DOWN', 'Product service is not reachable');
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const e = (data && data.error) || {};
      throw new HttpError(res.status === 404 ? 404 : res.status === 409 ? 409 : 502, e.code || 'PRODUCT_SERVICE_ERROR', e.message || 'Product service error');
    }
    return data;
  }
  return {
    getProduct: async (id) => (await call(`/${encodeURIComponent(id)}`)).product,
    reserve: (items) => call('/internal/stock/reserve', { method: 'POST', body: { items }, internal: true }),
    release: (items) => call('/internal/stock/release', { method: 'POST', body: { items }, internal: true }),
  };
}
module.exports = { createProductClient };
