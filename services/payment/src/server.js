'use strict';
const { createApp, log } = require('./app');
const { createPaymentService } = require('./paymentService');
const { createOrderClient } = require('./orderClient');
const { createRealClient, createMockClient } = require('./razorpay');

const isProd = process.env.NODE_ENV === 'production';
const jwtSecret = process.env.JWT_SECRET;
if (isProd && (!jwtSecret || jwtSecret.length < 16)) { console.error('JWT_SECRET must be set (at least 16 characters)'); process.exit(1); }
if (isProd && !process.env.INTERNAL_KEY) { console.error('INTERNAL_KEY must be set in production'); process.exit(1); }

// With RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET (test keys) we use real Razorpay test mode. Otherwise: practice mode.
const useReal = process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET;
const razorpay = useReal
  ? createRealClient({ keyId: process.env.RAZORPAY_KEY_ID, keySecret: process.env.RAZORPAY_KEY_SECRET, webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET })
  : createMockClient();
const orders = createOrderClient({ baseUrl: process.env.ORDER_SERVICE_URL || 'http://localhost:3003', internalKey: process.env.INTERNAL_KEY });
const paymentService = createPaymentService({ razorpay, orders });
const port = Number(process.env.PORT || 3000);
createApp({ paymentService, razorpay, jwtSecret: jwtSecret || 'dev-only-secret-change-me', serviceName: process.env.SERVICE_NAME || 'payment-service', allowMock: process.env.ALLOW_MOCK_PAY === 'true' })
  .listen(port, () => log({ service: 'payment-service', event: 'started', port, razorpay: razorpay.mode }));
