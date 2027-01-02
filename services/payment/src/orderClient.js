'use strict';
// How the Payment service talks to the Order service (internal endpoints, secret key header).
const { HttpError } = require('./errors');
function createOrderClient({ baseUrl, internalKey, timeoutMs = 8000 }) {
  async function call(path, method = 'GET', body) {
    let res;
    try {
      // fetch has no timeout of its own: an order service that accepted the connection and
      // then said nothing held a payment confirmation, or a refund, open for as long as that
      // socket lived. Money in flight is the worst place to wait forever.
      res = await fetch(baseUrl + path, { method, headers: { 'content-type': 'application/json', 'x-internal-key': internalKey }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) });
    } catch { throw new HttpError(503, 'ORDER_SERVICE_DOWN', 'Order service is not reachable'); }
    const data = await res.json().catch(() => null);
    if (!res.ok) { const e = (data && data.error) || {}; throw new HttpError(res.status === 404 ? 404 : res.status === 409 ? 409 : 502, e.code || 'ORDER_SERVICE_ERROR', e.message || 'Order service error'); }
    return data.order || data.return;
  }
  return {
    getOrder: (id) => call(`/internal/orders/${encodeURIComponent(id)}`),
    markPaid: (id, paymentId) => call(`/internal/orders/${encodeURIComponent(id)}/paid`, 'POST', { paymentId }),
    markFailed: (id) => call(`/internal/orders/${encodeURIComponent(id)}/payment-failed`, 'POST', {}),
    markRefunded: (id, refundId, amount) => call(`/internal/orders/${encodeURIComponent(id)}/refunded`, 'POST', { refundId, amount }),
    getReturn: (id) => call(`/internal/returns/${encodeURIComponent(id)}`),
    returnRefunded: (id, refundId, amount) => call(`/internal/returns/${encodeURIComponent(id)}/refunded`, 'POST', { refundId, amount }),
  };
}
module.exports = { createOrderClient };
