'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

test('websocket needs a valid token', async () => {
  const app = await startApp();
  const bad = app.listen('not-a-token');
  await assert.rejects(bad.ready);
  app.close();
});

test('agent gets a live notification when a customer opens a ticket', async () => {
  const app = await startApp();
  const agent = app.listen(app.tokens.agent); await agent.ready;
  await agent.next('hello');
  const t = (await app.open(app.tokens.cust)).body.ticket;
  const ev = await agent.next('ticket:new');
  assert.strictEqual(ev.ticket.id, t.id);
  assert.strictEqual(ev.message.text, 'It has not arrived');
  agent.close(); app.close();
});

test('messages sent over the socket reach the other side in real time and are saved', async () => {
  const app = await startApp();
  const t = (await app.open(app.tokens.cust)).body.ticket;
  const cust = app.listen(app.tokens.cust); const agent = app.listen(app.tokens.agent);
  await cust.ready; await agent.ready;
  agent.send({ type: 'send', ticketId: t.id, text: 'Hello Asha' });
  const got = await cust.next('message');
  assert.strictEqual(got.message.text, 'Hello Asha');
  assert.strictEqual(got.message.senderRole, 'support');
  cust.send({ type: 'send', ticketId: t.id, text: 'Hi!' });
  let m; do { m = await agent.next('message'); } while (m.message.text !== 'Hi!'); // the agent also gets an echo of its own message first
  assert.strictEqual(m.message.text, 'Hi!');
  const saved = (await app.call('GET', `/tickets/${t.id}`, { token: app.tokens.cust })).body.ticket;
  assert.strictEqual(saved.messages.length, 3);
  cust.close(); agent.close(); app.close();
});

test('another customer hears nothing about a ticket that is not theirs, and cannot post to it', async () => {
  const app = await startApp();
  const t = (await app.open(app.tokens.cust)).body.ticket;
  const other = app.listen(app.tokens.cust2); await other.ready; await other.next('hello');
  other.send({ type: 'send', ticketId: t.id, text: 'sneaky' });
  const err = await other.next('error');
  assert.strictEqual(err.code, 'NOT_FOUND');
  await app.call('POST', `/tickets/${t.id}/messages`, { token: app.tokens.agent, body: { text: 'private' } });
  await new Promise((r) => setTimeout(r, 150));
  assert.strictEqual(other.events.filter((e) => e.type === 'message').length, 0);
  other.close(); app.close();
});

test('resolving pushes a ticket update to the customer', async () => {
  const app = await startApp();
  const t = (await app.open(app.tokens.cust)).body.ticket;
  const cust = app.listen(app.tokens.cust); await cust.ready;
  await app.call('POST', `/tickets/${t.id}/resolve`, { token: app.tokens.agent });
  assert.strictEqual((await cust.next('ticket')).ticket.status, 'resolved');
  cust.close(); app.close();
});

test('bad JSON over the socket gets an error, not a crash', async () => {
  const app = await startApp();
  const c = app.listen(app.tokens.cust); await c.ready;
  c.ws.send('not json');
  assert.strictEqual((await c.next('error')).type, 'error');
  c.close(); app.close();
});
