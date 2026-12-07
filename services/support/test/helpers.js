'use strict';
const { createApp } = require('../src/app');
const { createSupportService } = require('../src/supportService');
const { signToken } = require('../src/jwt');

const SECRET = 'test-secret-at-least-16-chars';

async function startApp() {
  const supportService = createSupportService();
  const server = createApp({ supportService, jwtSecret: SECRET });
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const t = (sub, role, name) => signToken({ sub, role, name }, SECRET, 3600);
  const tokens = { cust: t('cust-1', 'customer', 'Asha'), cust2: t('cust-2', 'customer', 'Ben'), agent: t('sup-1', 'support', 'Agent One'), agent2: t('sup-2', 'support', 'Agent Two'), admin: t('admin-1', 'admin', 'Admin'), seller: t('seller-1', 'seller', 'Sam') };
  async function call(method, path, { body, token } = {}) {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  // Opens a real WebSocket (built into Node 22) and collects what arrives.
  function listen(token) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);
    const events = []; const waiters = [];
    ws.onmessage = (e) => { const m = JSON.parse(e.data); events.push(m); waiters.splice(0).forEach((w) => w()); };
    const ready = new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('ws failed')); });
    async function next(type, ms = 2000) {
      const end = Date.now() + ms;
      for (;;) {
        const i = events.findIndex((m) => m.type === type);
        if (i >= 0) return events.splice(i, 1)[0];
        const left = end - Date.now();
        if (left <= 0) throw new Error(`timed out waiting for ${type}`);
        await new Promise((r) => { waiters.push(r); setTimeout(r, left); });
      }
    }
    return { ws, ready, events, next, send: (o) => ws.send(JSON.stringify(o)), close: () => ws.close() };
  }
  const open = (token, body = { subject: 'Where is my order?', message: 'It has not arrived', orderId: 'o1' }) => call('POST', '/tickets', { token, body });
  return { call, tokens, listen, open, port, close: () => { server.closeAllConnections(); server.close(); } };
}
module.exports = { startApp };
