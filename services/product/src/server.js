'use strict';
const { createApp, log } = require('./app');
const { createProductService } = require('./productService');
const { createMemoryStore } = require('./store');

const isProd = process.env.NODE_ENV === 'production';
const jwtSecret = process.env.JWT_SECRET;
if (isProd && (!jwtSecret || jwtSecret.length < 16)) { console.error('JWT_SECRET must be set (at least 16 characters)'); process.exit(1); }
if (isProd && !process.env.INTERNAL_KEY) { console.error('INTERNAL_KEY must be set in production'); process.exit(1); }
const secret = jwtSecret || 'dev-only-secret-change-me';

const { createPurchaseClient } = require('./purchaseClient');
// Reviews need a real purchase when the Order service address is known.
const purchases = process.env.ORDER_SERVICE_URL ? createPurchaseClient({ baseUrl: process.env.ORDER_SERVICE_URL, internalKey: process.env.INTERNAL_KEY }) : null;
const { seedDemo } = require('./seed');
const port = Number(process.env.PORT || 3000);
async function main() {
  let store;
  if (process.env.MONGO_URL) {
    store = await require('./mongoStore').createMongoStore(process.env.MONGO_URL, process.env.MONGO_DB || 'product_db');
  } else store = createMemoryStore();
  const productService = createProductService({ store, purchases });
  // Same rule as the user service: the demo catalogue is created only when the flag is set, and a
  // production environment that sets it gets a warning rather than silence.
  if (process.env.SEED_DEMO === 'true') {
    if (isProd) log({ service: 'product-service', level: 'warn', event: 'demo_data_in_production', message: 'SEED_DEMO is on with NODE_ENV=production: demo catalogue is being created' });
    const n = (await store.listCategories()).length ? 0 : await seedDemo(productService); // never seed twice
    log({ service: 'product-service', event: 'demo_catalogue_seeded', products: n });
  }
  createApp({ productService, jwtSecret: secret, internalKey: process.env.INTERNAL_KEY, serviceName: process.env.SERVICE_NAME || 'product-service' })
    .listen(port, () => log({ service: 'product-service', event: 'started', port, store: process.env.MONGO_URL ? 'mongodb' : 'memory' }));
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { if (store.close) await store.close(); process.exit(0); });
}
main().catch((e) => { console.error(e); process.exit(1); });
