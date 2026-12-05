'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

// One JSON log line per event, always with the request id.
function log(fields) {
  console.log(JSON.stringify({ time: new Date().toISOString(), ...fields }));
}

function createApp({ serviceName }) {
  return http.createServer((req, res) => {
    // Reuse the request id from the gateway, or make a new one.
    const requestId = req.headers['x-request-id'] || crypto.randomUUID();
    const started = Date.now();
    res.setHeader('x-request-id', requestId);

    let status = 200;
    let body;
    if (req.method === 'GET' && req.url === '/health') {
      body = { status: 'ok', service: serviceName, time: new Date().toISOString() };
    } else {
      status = 404;
      body = { error: { code: 'NOT_FOUND', message: 'No such route' } };
    }

    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
    log({ service: serviceName, requestId, method: req.method, path: req.url, status, ms: Date.now() - started });
  });
}

module.exports = { createApp, log };
