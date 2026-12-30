'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createGateway } = require('../src/gateway');

function listen(server) {
  return new Promise((r) => server.listen(0, () => r(server)));
}

async function setup() {
  const seen = [];
  const backend = await listen(http.createServer((req, res) => {
    seen.push({ url: req.url, id: req.headers['x-request-id'], key: req.headers['x-internal-key'] });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', service: 'fake' }));
  }));
  const gw = await listen(createGateway({
    routes: { '/api/users': `http://127.0.0.1:${backend.address().port}`, '/api/dead': 'http://127.0.0.1:1' },
  }));
  return { seen, backend, gw, base: `http://127.0.0.1:${gw.address().port}` };
}

test('forwards /api/users/health to the service as /health with a request id', async () => {
  const { seen, backend, gw, base } = await setup();
  const res = await fetch(`${base}/api/users/health`);
  assert.strictEqual(res.status, 200);
  assert.strictEqual((await res.json()).service, 'fake');
  assert.strictEqual(seen[0].url, '/health');
  assert.ok(seen[0].id);
  assert.strictEqual(res.headers.get('x-request-id'), seen[0].id);
  backend.close(); gw.close();
});

test('the caller internal-service key is not passed upstream', async () => {
  const { seen, backend, gw, base } = await setup();
  await fetch(`${base}/api/users/health`, { headers: { 'x-internal-key': 'pretend-to-be-a-service' } });
  assert.strictEqual(seen[0].key, undefined, 'the key reached the service');
  backend.close(); gw.close();
});

test('the internal paths stay unreachable when they are spelled around', async () => {
  // /internal is service-to-service only. The plain form is refused by the route check, so
  // the interesting cases are the ones that decode or normalise to it after the check.
  const { seen, backend, gw, base } = await setup();
  const tries = [
    '/api/users/internal/orders',
    '/api/users/%2e%2e/internal/orders',
    '/api/users/%2E%2E/internal/orders',
    '/api/users/..%2finternal%2forders',
    '/api/users/x/../internal/orders',
    '/api/users/INTERNAL/orders',
    '/api/users/internal%2Forders',
  ];
  for (const path of tries) {
    const res = await fetch(base + path);
    assert.strictEqual(res.status, 404, `${path} should be refused`);
  }
  assert.deepStrictEqual(seen, [], 'nothing reached the service');
  backend.close(); gw.close();
});

test('unknown path gives 404 NO_ROUTE', async () => {
  const { backend, gw, base } = await setup();
  const res = await fetch(`${base}/api/unknown/x`);
  assert.strictEqual(res.status, 404);
  assert.strictEqual((await res.json()).error.code, 'NO_ROUTE');
  backend.close(); gw.close();
});

test('service down gives 502 BAD_GATEWAY', async () => {
  const { backend, gw, base } = await setup();
  const res = await fetch(`${base}/api/dead/health`);
  assert.strictEqual(res.status, 502);
  assert.strictEqual((await res.json()).error.code, 'BAD_GATEWAY');
  backend.close(); gw.close();
});

test('gateway has its own /health', async () => {
  const { backend, gw, base } = await setup();
  const res = await fetch(`${base}/health`);
  assert.strictEqual((await res.json()).service, 'gateway');
  backend.close(); gw.close();
});

test('query string on the bare prefix keeps a leading slash: /api/users?x=1 -> /?x=1', async () => {
  const { seen, backend, gw, base } = await setup();
  const res = await fetch(`${base}/api/users?x=1`);
  assert.strictEqual(res.status, 200);
  assert.strictEqual(seen[0].url, '/?x=1');
  backend.close(); gw.close();
});

test('internal service-to-service paths are blocked at the gateway, even when disguised', async () => {
  const { seen, backend, gw, base } = await setup();
  for (const path of ['/api/users/internal/x', '/api/users/internal', '/api/users//internal/x', '/api/users/%69nternal/x', '/api/users/a/../internal/x', '/api/users/INTERNAL/x', '/api/users/internal%2Fx']) {
    const res = await fetch(base + path);
    assert.strictEqual(res.status, 404, path);
  }
  assert.strictEqual(seen.length, 0);
  assert.strictEqual((await fetch(`${base}/api/users/internals-are-fine`)).status, 200);
  backend.close(); gw.close();
});

test('passes WebSocket connections through to the service (live chat)', async () => {
  const { createApp } = require('../../services/support/src/app');
  const { createSupportService } = require('../../services/support/src/supportService');
  const { signToken } = require('../../services/support/src/jwt');
  const secret = 'test-secret-at-least-16-chars';
  const svc = await listen(createApp({ supportService: createSupportService(), jwtSecret: secret }));
  const gw = await listen(createGateway({ routes: { '/api/support': `http://127.0.0.1:${svc.address().port}` } }));
  const token = signToken({ sub: 'c1', role: 'customer' }, secret, 60);
  const ws = new WebSocket(`ws://127.0.0.1:${gw.address().port}/api/support/ws?token=${token}`);
  const first = await new Promise((resolve, reject) => { ws.onmessage = (e) => resolve(JSON.parse(e.data)); ws.onerror = () => reject(new Error('ws failed')); setTimeout(() => reject(new Error('timeout')), 3000); });
  assert.strictEqual(first.type, 'hello');
  assert.strictEqual(first.user.id, 'c1');
  const bad = new WebSocket(`ws://127.0.0.1:${gw.address().port}/api/support/ws?token=bad`);
  await new Promise((resolve) => { bad.onerror = resolve; bad.onclose = resolve; });
  ws.close();
  gw.closeAllConnections(); svc.closeAllConnections(); gw.close(); svc.close();
});

test('the caller internal-service key is not passed upstream on a websocket upgrade either', async () => {
  // The http path drops the key before it reaches a service. The upgrade path copies the
  // raw headers itself, so it has to drop it too: a key that arrives with a socket upgrade
  // would let whoever sent it call the internal endpoints from outside.
  const net = require('node:net');
  const seen = [];
  const backend = http.createServer();
  backend.on('upgrade', (req, socket) => {
    seen.push({ url: req.url, key: req.headers['x-internal-key'] });
    socket.end('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
  });
  await listen(backend);
  const gw = await listen(createGateway({ routes: { '/api/users': `http://127.0.0.1:${backend.address().port}` } }));

  await new Promise((resolve) => {
    const socket = net.connect(gw.address().port, '127.0.0.1', () => {
      socket.write([
        'GET /api/users/chat HTTP/1.1',
        'Host: 127.0.0.1',
        'Upgrade: websocket',
        'Connection: Upgrade',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
        'Sec-WebSocket-Version: 13',
        'x-internal-key: pretend-to-be-a-service',
        '', '',
      ].join('\r\n'));
    });
    socket.on('data', () => { socket.destroy(); resolve(); });
    socket.on('close', resolve);
    setTimeout(() => { socket.destroy(); resolve(); }, 2000);
  });

  try {
    assert.strictEqual(seen.length, 1, 'the upgrade reached the service');
    assert.strictEqual(seen[0].url, '/chat', 'and it went upstream as the path the service serves');
    assert.strictEqual(seen[0].key, undefined, 'the key reached the service on the upgrade');
  } finally {
    backend.close(); gw.close();
  }
});
