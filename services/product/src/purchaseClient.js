'use strict';
// Asks the Order service "did this customer buy this product?" (internal endpoint, secret key header).
const { HttpError } = require('./errors');
function createPurchaseClient({ baseUrl, internalKey }) {
  return async function purchases(userId, productId) {
    let res;
    try {
      res = await fetch(`${baseUrl}/internal/purchases?userId=${encodeURIComponent(userId)}&productId=${encodeURIComponent(productId)}`, { headers: { 'x-internal-key': internalKey } });
    } catch { throw new HttpError(503, 'ORDER_SERVICE_DOWN', 'Cannot check your purchase right now. Try again soon.'); }
    if (!res.ok) throw new HttpError(502, 'ORDER_SERVICE_ERROR', 'Cannot check your purchase right now. Try again soon.');
    const data = await res.json().catch(() => ({}));
    return data.purchased === true;
  };
}
module.exports = { createPurchaseClient };
