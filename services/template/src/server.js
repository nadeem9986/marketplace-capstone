'use strict';
const { createApp, log } = require('./app');

const serviceName = process.env.SERVICE_NAME || 'template';
const port = Number(process.env.PORT || 3000);

createApp({ serviceName }).listen(port, () => {
  log({ service: serviceName, event: 'started', port });
});
