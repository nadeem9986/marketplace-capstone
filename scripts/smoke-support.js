'use strict';
// Tries support: ticket, live chat through the gateway (WebSocket), reply, resolve.
// Start the system first: npm run dev      Run:  node scripts/smoke-support.js
// Needs Node 22 or newer (it has WebSocket built in).
const root = process.env.BASE || 'http://localhost:8080/api';
const wsRoot = root.replace(/^http/, 'ws');

async function call(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(root + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : extra}`); if (!ok) failed++; };
const login = async (email) => (await call('/users/login', { method: 'POST', body: { email, password: 'Demo@12345' } })).body.token;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function listen(token) {
  const ws = new WebSocket(`${wsRoot}/support/ws?token=${token}`);
  const events = [];
  ws.onmessage = (e) => events.push(JSON.parse(e.data));
  return { ws, events, ready: new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('websocket failed')); }),
    async next(type, ms = 3000) { const end = Date.now() + ms; while (Date.now() < end) { const i = events.findIndex((m) => m.type === type); if (i >= 0) return events.splice(i, 1)[0]; await wait(30); } return null; } };
}

(async () => {
  const customer = await login('customer@demo.local');
  const agentToken = await login('support@demo.local');
  check('support health through the gateway', (await call('/support/health')).status === 200);
  const agent = listen(agentToken); await agent.ready;
  check('agent connects to live chat', !!(await agent.next('hello')));
  const cust = listen(customer); await cust.ready; await cust.next('hello');

  const t = (await call('/support/tickets', { method: 'POST', token: customer, body: { subject: 'Smoke test', message: 'Hello support' } })).body.ticket;
  check('customer opens a ticket', !!t && t.status === 'open');
  const note = await agent.next('ticket:new');
  check('agent is notified live', !!note && note.ticket.id === t.id);

  agent.ws.send(JSON.stringify({ type: 'send', ticketId: t.id, text: 'Hi, how can I help?' }));
  const got = await cust.next('message');
  check('customer receives the agent reply live', !!got && got.message.text === 'Hi, how can I help?');
  const after = (await call(`/support/tickets/${t.id}`, { token: customer })).body.ticket;
  check('history is saved', after.messages.length === 2 && after.status === 'in_progress');
  check('customer cannot resolve', (await call(`/support/tickets/${t.id}/resolve`, { method: 'POST', token: customer })).status === 403);
  await call(`/support/tickets/${t.id}/resolve`, { method: 'POST', token: agentToken });
  const upd = await cust.next('ticket');
  check('customer sees it resolved live', !!upd && upd.ticket.status === 'resolved');
  agent.ws.close(); cust.ws.close();
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll support checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('Could not reach the system. Is `npm run dev` running?', e.message); process.exit(1); });
