'use strict';
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');

// routes: { '/api/users': 'http://user-service:3000', ... }
// Request /api/users/health is sent to the user service as /health.
// /api/products?q=x becomes /?q=x (never a path without a leading slash)
function upstreamPath(url, prefix) {
  const rest = url.slice(prefix.length);
  return rest === '' || rest.startsWith('?') ? '/' + rest : rest;
}

// Paths under /internal are for service-to-service calls only. The outside world never reaches them.
function isInternal(url, prefix) {
  let rest = url.slice(prefix.length).split('?')[0];
  try { rest = decodeURIComponent(rest); } catch { return true; }
  const clean = new URL('http://x' + (rest.startsWith('/') ? '' : '/') + rest.replace(/^\/+/, '/')).pathname;
  return /^\/internal(\/|$)/i.test(clean) || /(^|\/)internal(\/|$)/i.test(rest);
}

function createGateway({ routes }) {
  const prefixes = Object.keys(routes).sort((a, b) => b.length - a.length);

  const server = http.createServer((req, res) => {
    const requestId = req.headers['x-request-id'] || crypto.randomUUID();
    const started = Date.now();
    const log = (status, target) =>
      console.log(JSON.stringify({ time: new Date().toISOString(), service: 'gateway', requestId, method: req.method, path: req.url, target, status, ms: Date.now() - started }));

    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json', 'x-request-id': requestId });
      res.end(JSON.stringify({ status: 'ok', service: 'gateway' }));
      return log(200, null);
    }

    const pathOnly = req.url.split('?')[0];
    const prefix = prefixes.find((p) => pathOnly === p || pathOnly.startsWith(p + '/'));
    if (!prefix) {
      res.writeHead(404, { 'content-type': 'application/json', 'x-request-id': requestId });
      res.end(JSON.stringify({ error: { code: 'NO_ROUTE', message: 'No service for this path' } }));
      return log(404, null);
    }

    if (isInternal(req.url, prefix)) {
      res.writeHead(404, { 'content-type': 'application/json', 'x-request-id': requestId });
      res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }));
      return log(404, null);
    }

    const target = new URL(routes[prefix]);
    // The caller's internal-service key never travels upstream. The gateway already refuses
    // /internal paths, but a key that reached a service through an ordinary proxied route
    // would let whoever sent it call the internal endpoints from outside.
    const forwarded = { ...req.headers, host: target.host, 'x-request-id': requestId };
    delete forwarded['x-internal-key'];
    const upstream = http.request(
      { hostname: target.hostname, port: target.port, method: req.method, path: upstreamPath(req.url, prefix), headers: forwarded },
      (up) => {
        res.writeHead(up.statusCode, { ...up.headers, 'x-request-id': requestId });
        up.pipe(res);
        up.on('end', () => log(up.statusCode, routes[prefix]));
      }
    );
    upstream.on('error', () => {
      res.writeHead(502, { 'content-type': 'application/json', 'x-request-id': requestId });
      res.end(JSON.stringify({ error: { code: 'BAD_GATEWAY', message: 'Service is not reachable' } }));
      log(502, routes[prefix]);
    });
    req.pipe(upstream);
  });

  // WebSocket (live chat): the gateway opens a connection to the service and passes the bytes both ways.
  server.on('upgrade', (req, socket, head) => {
    const pathOnly = req.url.split('?')[0];
    const prefix = prefixes.find((p) => pathOnly === p || pathOnly.startsWith(p + '/'));
    if (!prefix || isInternal(req.url, prefix)) { socket.end('HTTP/1.1 404 Not Found\r\n\r\n'); return; }
    const target = new URL(routes[prefix]);
    const upstream = net.connect(Number(target.port) || 80, target.hostname, () => {
      const lines = [`${req.method} ${upstreamPath(req.url, prefix)} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const name = req.rawHeaders[i].toLowerCase();
        // Same rule as the http path above: the caller's internal-service key never travels
        // upstream. The upgrade copies raw headers itself, so it has to drop the key itself.
        if (name === 'host' || name === 'x-internal-key') continue;
        lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      }
      lines.push(`Host: ${target.host}`);
      upstream.write(lines.join('\r\n') + '\r\n\r\n');
      if (head && head.length) upstream.write(head);
      socket.pipe(upstream); upstream.pipe(socket);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
    socket.on('close', () => upstream.destroy());
  });
  return server;
}

module.exports = { createGateway };
