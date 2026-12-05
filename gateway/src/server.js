'use strict';
const { createGateway } = require('./gateway');

const routes = {
  '/api/users': process.env.USER_SERVICE_URL || 'http://localhost:3001',
  '/api/products': process.env.PRODUCT_SERVICE_URL || 'http://localhost:3002',
  '/api/orders': process.env.ORDER_SERVICE_URL || 'http://localhost:3003',
  '/api/payments': process.env.PAYMENT_SERVICE_URL || 'http://localhost:3004',
  '/api/support': process.env.SUPPORT_SERVICE_URL || 'http://localhost:3005',
};
const port = Number(process.env.PORT || 8080);
createGateway({ routes }).listen(port, () => console.log(JSON.stringify({ service: 'gateway', event: 'started', port })));
