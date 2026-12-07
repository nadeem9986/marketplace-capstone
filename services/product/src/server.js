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
const productService = createProductService({ store: createMemoryStore(), purchases });
const { seedDemo } = require('./seed');
const port = Number(process.env.PORT || 3000);
async function main() {
  if (process.env.SEED_DEMO === 'true' && !isProd) {
    const n = await seedDemo(productService);
    log({ service: 'product-service', event: 'demo_catalogue_seeded', products: n });
  }
  createApp({ productService, jwtSecret: secret, internalKey: process.env.INTERNAL_KEY, serviceName: process.env.SERVICE_NAME || 'product-service' })
    .listen(port, () => log({ service: 'product-service', event: 'started', port, store: 'memory' }));
}
main().catch((e) => { console.error(e); process.exit(1); });
