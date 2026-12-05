'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app');

function start() {
  return new Promise((resolve) => {
    const server = createApp({ serviceName: 'test-svc' }).listen(0, () => resolve(server));
  });
}

test('GET /health returns ok with the service name', async () => {
  const server = await start();
  const res = await fetch(`http://127.0.0.1:${server.address().port}/health`);
  const body = await res.json();
  assert.strictEqual(res.status, 200);
  assert.strictEqual(body.status, 'ok');
  assert.strictEqual(body.service, 'test-svc');
  server.close();
});

test('response carries an x-request-id, and reuses the one sent', async () => {
  const server = await start();
  const res = await fetch(`http://127.0.0.1:${server.address().port}/health`, { headers: { 'x-request-id': 'abc-123' } });
  assert.strictEqual(res.headers.get('x-request-id'), 'abc-123');
  server.close();
});

test('unknown route returns 404 in the standard error format', async () => {
  const server = await start();
  const res = await fetch(`http://127.0.0.1:${server.address().port}/nope`);
  const body = await res.json();
  assert.strictEqual(res.status, 404);
  assert.strictEqual(body.error.code, 'NOT_FOUND');
  server.close();
});
