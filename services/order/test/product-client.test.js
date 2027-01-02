'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createProductClient } = require('../src/productClient');

test('a product service that never answers fails the call instead of holding the checkout open', async () => {
  // A server that takes the request and never replies: the shape of a hung upstream.
  const silent = http.createServer(() => {});
  await new Promise((r) => silent.listen(0, r));
  const client = createProductClient({ baseUrl: `http://127.0.0.1:${silent.address().port}`, internalKey: 'k', timeoutMs: 200 });
  const t0 = Date.now();
  await assert.rejects(() => client.reserve([{ productId: 'p1', qty: 1 }]), (e) => e.status === 503 && e.code === 'PRODUCT_SERVICE_DOWN');
  const took = Date.now() - t0;
  assert.ok(took < 5000, `the call took ${took}ms; it should give up at the timeout`);
  silent.closeAllConnections(); silent.close();
});
