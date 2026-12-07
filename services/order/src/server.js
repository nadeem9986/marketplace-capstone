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
const orderService = createOrderService({ store: createMemoryStore(), products });
const port = Number(process.env.PORT || 3000);
createApp({ orderService, jwtSecret: secret, internalKey: process.env.INTERNAL_KEY, serviceName: process.env.SERVICE_NAME || 'order-service' })
  .listen(port, () => log({ service: 'order-service', event: 'started', port, store: 'memory' }));
