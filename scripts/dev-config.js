'use strict';
// Which program runs where, and exactly what settings each one gets.
// Every child gets its OWN port and name. Nothing is inherited from the terminal for these,
// so a leftover PORT or SERVICE_NAME from an earlier manual run cannot break `npm run dev`.

// Dev-only shared secrets. Real ones are set in .env for Docker and production. Never reuse these.
const DEV_JWT_SECRET = 'dev-only-shared-jwt-secret-1234';
const DEV_INTERNAL_KEY = 'dev-only-internal-key-1234';

const SERVICES = [
  { name: 'user-service', port: 3001, dir: 'services/user', env: { SEED_DEMO: 'true', JWT_SECRET: DEV_JWT_SECRET, LOGIN_RATE_MAX: '1000' } },
  { name: 'product-service', port: 3002, dir: 'services/product', env: { SEED_DEMO: 'true', ORDER_SERVICE_URL: 'http://localhost:3003', JWT_SECRET: DEV_JWT_SECRET, INTERNAL_KEY: DEV_INTERNAL_KEY } },
  { name: 'order-service', port: 3003, dir: 'services/order', env: { JWT_SECRET: DEV_JWT_SECRET, INTERNAL_KEY: DEV_INTERNAL_KEY, PRODUCT_SERVICE_URL: 'http://localhost:3002' } },
  { name: 'payment-service', port: 3004, dir: 'services/payment', env: { JWT_SECRET: DEV_JWT_SECRET, INTERNAL_KEY: DEV_INTERNAL_KEY, ORDER_SERVICE_URL: 'http://localhost:3003', ALLOW_MOCK_PAY: 'true' } },
  { name: 'analytics-support-service', port: 3005, dir: 'services/support', env: { JWT_SECRET: DEV_JWT_SECRET, INTERNAL_KEY: DEV_INTERNAL_KEY, ORDER_SERVICE_URL: 'http://localhost:3003', USER_SERVICE_URL: 'http://localhost:3001', PRODUCT_SERVICE_URL: 'http://localhost:3002' } },
];

// Settings that must never leak from the terminal into a child.
const LEAK_KEYS = [
  'PORT', 'SERVICE_NAME', 'JWT_SECRET', 'INTERNAL_KEY', 'NODE_ENV', 'MONGO_URL', 'MONGO_DB', 'ADMIN_EMAIL', 'ADMIN_PASSWORD', 'SEED_DEMO',
  'ALLOW_MOCK_PAY', 'LOGIN_RATE_MAX', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'USER_SERVICE_URL', 'PRODUCT_SERVICE_URL', 'ORDER_SERVICE_URL', 'PAYMENT_SERVICE_URL', 'SUPPORT_SERVICE_URL',
];

function cleanBase(parentEnv) {
  const env = { ...parentEnv };
  for (const k of LEAK_KEYS) delete env[k];
  return env;
}

// The gateway port can be changed with GATEWAY_PORT (not PORT), default 8080.
function buildChildren(parentEnv = process.env) {
  const base = cleanBase(parentEnv);
  const gatewayPort = String(parentEnv.GATEWAY_PORT || 8080);
  const children = SERVICES.map((s) => ({
    label: s.name,
    dir: s.dir,
    env: { ...base, SERVICE_NAME: s.name, PORT: String(s.port), ...(parentEnv.DEV_MONGO_URL ? { MONGO_URL: parentEnv.DEV_MONGO_URL } : {}), ...(s.env || {}) },
  }));
  const port = (name) => SERVICES.find((s) => s.name === name).port;
  children.push({
    label: 'gateway',
    dir: 'gateway',
    env: {
      ...base,
      SERVICE_NAME: 'gateway',
      PORT: gatewayPort,
      USER_SERVICE_URL: `http://localhost:${port('user-service')}`,
      PRODUCT_SERVICE_URL: `http://localhost:${port('product-service')}`,
      ORDER_SERVICE_URL: `http://localhost:${port('order-service')}`,
      PAYMENT_SERVICE_URL: `http://localhost:${port('payment-service')}`,
      SUPPORT_SERVICE_URL: `http://localhost:${port('analytics-support-service')}`,
    },
  });
  return children;
}

module.exports = { buildChildren, SERVICES, DEV_INTERNAL_KEY };
