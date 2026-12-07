'use strict';
// Data for the Order service. In memory by default; with a persistence object (MONGO_URL set) it is saved to MongoDB.
const DEFAULT_SETTINGS = { taxPercent: 18, shippingFlat: 50, freeShippingOver: 999, commissionPercent: 10, returnWindowDays: 7 };

function createMemoryStore() {
  return {
    carts: new Map(),   // userId -> [item]
    orders: new Map(),  // orderId -> order
    returns: new Map(), // returnId -> return request
    settings: { ...DEFAULT_SETTINGS },
  };
}

async function createPersistentStore(persistence) {
  return {
    carts: await persistence.map('carts'),
    orders: await persistence.map('orders'),
    returns: await persistence.map('returns'),
    settings: await persistence.object('settings', DEFAULT_SETTINGS),
  };
}
module.exports = { createMemoryStore, createPersistentStore };
