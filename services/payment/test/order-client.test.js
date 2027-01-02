'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createOrderClient } = require('../src/orderClient');

test('an order service that never answers fails the call instead of holding a refund open', async () => {
  // A server that takes the request and never replies: the shape of a hung upstream.
  const silent = http.createServer(() => {});
  await new Promise((r) => silent.listen(0, r));
  const client = createOrderClient({ baseUrl: `http://127.0.0.1:${silent.address().port}`, internalKey: 'k', timeoutMs: 200 });
  const t0 = Date.now();
  await assert.rejects(() => client.markRefunded('o1', 'rfnd_1', 100), (e) => e.status === 503 && e.code === 'ORDER_SERVICE_DOWN');
  const took = Date.now() - t0;
  assert.ok(took < 5000, `the call took ${took}ms; it should give up at the timeout`);
  silent.closeAllConnections(); silent.close();
});
