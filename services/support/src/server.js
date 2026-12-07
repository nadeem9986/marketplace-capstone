'use strict';
const { createApp, log } = require('./app');
const { createSupportService } = require('./supportService');
const { createSources } = require('./sources');

const isProd = process.env.NODE_ENV === 'production';
const jwtSecret = process.env.JWT_SECRET;
if (isProd && (!jwtSecret || jwtSecret.length < 16)) { console.error('JWT_SECRET must be set (at least 16 characters)'); process.exit(1); }
const port = Number(process.env.PORT || 3000);
const sources = createSources({ orderUrl: process.env.ORDER_SERVICE_URL || 'http://localhost:3003', userUrl: process.env.USER_SERVICE_URL || 'http://localhost:3001', productUrl: process.env.PRODUCT_SERVICE_URL || 'http://localhost:3002', internalKey: process.env.INTERNAL_KEY });
async function main() {
  let tickets; let persistence = null;
  if (process.env.MONGO_URL) {
    const { openPersistence } = require('./persist');
    persistence = await openPersistence(process.env.MONGO_URL, process.env.MONGO_DB || 'support_db');
    tickets = await persistence.map('tickets');
  }
  const server = createApp({ supportService: createSupportService({ tickets }), sources, jwtSecret: jwtSecret || 'dev-only-secret-change-me', serviceName: process.env.SERVICE_NAME || 'support-service' });
  server.listen(port, () => log({ service: 'support-service', event: 'started', port, store: persistence ? 'mongodb' : 'memory' }));
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { if (persistence) await persistence.close(); process.exit(0); });
}
main().catch((e) => { console.error(e); process.exit(1); });
