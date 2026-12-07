'use strict';
// In-memory data for the Order service (lost on restart; database store comes in the hardening phase).
function createMemoryStore() {
  return {
    carts: new Map(),   // userId -> [item]
    orders: new Map(),  // orderId -> order
    returns: new Map(), // returnId -> return request
    settings: { taxPercent: 18, shippingFlat: 50, freeShippingOver: 999, commissionPercent: 10, returnWindowDays: 7 },
  };
}
module.exports = { createMemoryStore };
