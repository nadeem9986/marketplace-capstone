'use strict';
const { createApp, log } = require('./app');
const { createUserService } = require('./userService');
const { createMemoryStore } = require('./store/memory');

async function main() {
  const jwtSecret = process.env.JWT_SECRET;
  const isProd = process.env.NODE_ENV === 'production';
  if (!jwtSecret || jwtSecret.length < 16) {
    if (isProd) throw new Error('JWT_SECRET must be set (at least 16 characters)');
    log({ service: 'user-service', level: 'warn', message: 'Using a dev-only JWT secret. Set JWT_SECRET for real use.' });
  }
  const secret = jwtSecret || 'dev-only-secret-change-me';

  let store;
  if (process.env.MONGO_URL) {
    const { createMongoStore } = require('./store/mongo');
    store = await createMongoStore(process.env.MONGO_URL, process.env.MONGO_DB || 'user_db');
    log({ service: 'user-service', event: 'store', type: 'mongodb' });
  } else {
    store = createMemoryStore();
    log({ service: 'user-service', event: 'store', type: 'memory', note: 'data is lost on restart' });
  }

  const userService = createUserService({ store, jwtSecret: secret });

  // First admin comes from environment variables, never from code.
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    await userService.createInternal({ name: 'Admin', email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD, role: 'admin' });
    log({ service: 'user-service', event: 'admin_ready', email: process.env.ADMIN_EMAIL });
  }
  // Demo users for local testing only. The flag is off unless it is set, and the Docker compose
  // file sets it for the demo; if it is on together with NODE_ENV=production we say so loudly
  // rather than quietly creating demo accounts in something that looks like a deployment.
  if (process.env.SEED_DEMO === 'true') {
    if (isProd) log({ service: 'user-service', level: 'warn', event: 'demo_data_in_production', message: 'SEED_DEMO is on with NODE_ENV=production: demo accounts are being created' });
    const demo = [
      ['Demo Admin', 'admin@demo.local', 'admin'], ['Demo Support', 'support@demo.local', 'support'],
      ['Demo Seller', 'seller@demo.local', 'seller'], ['Demo Customer', 'customer@demo.local', 'customer'],
    ];
    // The demo seller gets the id the demo products belong to, so the seller can manage them.
    for (const [name, email, role] of demo) await userService.createInternal({ name, email, password: 'Demo@12345', role, id: role === 'seller' ? 'demo-seller' : undefined });
    log({ service: 'user-service', event: 'demo_users_seeded', password: 'Demo@12345 (local only)' });
  }

  const port = Number(process.env.PORT || 3000);
  createApp({ userService, jwtSecret: secret, serviceName: process.env.SERVICE_NAME || 'user-service', loginLimit: { max: Number(process.env.LOGIN_RATE_MAX) || 10, windowMs: 60_000 } }).listen(port, () => {
    log({ service: 'user-service', event: 'started', port });
  });
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
