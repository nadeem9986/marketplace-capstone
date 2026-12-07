'use strict';
const { createApp, log } = require('./app');
const { createSupportService } = require('./supportService');
const { createSources } = require('./sources');

const isProd = process.env.NODE_ENV === 'production';
const jwtSecret = process.env.JWT_SECRET;
if (isProd && (!jwtSecret || jwtSecret.length < 16)) { console.error('JWT_SECRET must be set (at least 16 characters)'); process.exit(1); }
const port = Number(process.env.PORT || 3000);
const sources = createSources({ orderUrl: process.env.ORDER_SERVICE_URL || 'http://localhost:3003', userUrl: process.env.USER_SERVICE_URL || 'http://localhost:3001', productUrl: process.env.PRODUCT_SERVICE_URL || 'http://localhost:3002', internalKey: process.env.INTERNAL_KEY });
createApp({ supportService: createSupportService(), sources, jwtSecret: jwtSecret || 'dev-only-secret-change-me', serviceName: process.env.SERVICE_NAME || 'support-service' })
  .listen(port, () => log({ service: 'support-service', event: 'started', port, store: 'memory' }));
