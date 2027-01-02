'use strict';
// Where the analytics numbers come from: the other services (reads only).
const { HttpError } = require('./errors');

function createSources({ orderUrl, userUrl, productUrl, internalKey, timeoutMs = 8000 }) {
  async function get(base, path, headers) {
    let res;
    try {
      // fetch has no timeout of its own. A service that accepts the connection and then says
      // nothing left the admin's dashboard loading for as long as the socket lived, so a hung
      // upstream looked like a slow report. A timeout makes it the error it is.
      res = await fetch(base + path, { headers, signal: AbortSignal.timeout(timeoutMs) });
    } catch { throw new HttpError(503, 'SERVICE_DOWN', 'A service needed for reports is not reachable'); }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new HttpError(502, 'SOURCE_ERROR', (data && data.error && data.error.message) || 'A service needed for reports failed');
    return data;
  }
  return {
    orders: async () => (await get(orderUrl, '/internal/orders', { 'x-internal-key': internalKey })).orders,
    settings: async () => (await get(orderUrl, '/settings', {})).settings,
    // The user list is admin only, so the admin's own token is passed along.
    users: async (authorization) => (await get(userUrl, '/users', { authorization })).users,
    categories: async () => (await get(productUrl, '/categories', {})).categories,
    products: async () => {
      const all = [];
      for (let page = 1; page <= 20; page++) {
        const r = await get(productUrl, `/?limit=50&page=${page}`, {});
        all.push(...r.products);
        if (all.length >= r.total) break;
      }
      return all;
    },
  };
}
module.exports = { createSources };
