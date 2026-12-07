'use strict';
const { createApp, log } = require('./app');
const { createOrderService } = require('./orderService');
const { createMemoryStore } = require('./store');
const { createProductClient } = require('./productClient');

const isProd = process.env.NODE_ENV === 'production';
const jwtSecret = process.env.JWT_SECRET;
if (isProd && (!jwtSecret || jwtSecret.length < 16)) { console.error('JWT_SECRET must be set (at least 16 characters)'); process.exit(1); }
if (isProd && !process.env.INTERNAL_KEY) { console.error('INTERNAL_KEY must be set in production'); process.exit(1); }
const secret = jwtSecret || 'dev-only-secret-change-me';

const products = createProductClient({ baseUrl: process.env.PRODUCT_SERVICE_URL || 'http://localhost:3002', internalKey: process.env.INTERNAL_KEY });
const port = Number(process.env.PORT || 3000);
async function main() {
  let store = createMemoryStore(); let persistence = null;
  if (process.env.MONGO_URL) {
    const { openPersistence } = require('./persist');
    persistence = await openPersistence(process.env.MONGO_URL, process.env.MONGO_DB || 'order_db');
    store = await require('./store').createPersistentStore(persistence);
  }
  const orderService = createOrderService({ store, products });
  const server = createApp({ orderService, jwtSecret: secret, internalKey: process.env.INTERNAL_KEY, serviceName: process.env.SERVICE_NAME || 'order-service' });
  server.listen(port, () => log({ service: 'order-service', event: 'started', port, store: persistence ? 'mongodb' : 'memory' }));
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { if (persistence) await persistence.close(); process.exit(0); });
}
main().catch((e) => { console.error(e); process.exit(1); });
