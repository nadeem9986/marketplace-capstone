'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

test('customer opens a ticket; it has the first message and an order link', async () => {
  const app = await startApp();
  const r = await app.open(app.tokens.cust);
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.body.ticket.status, 'open');
  assert.strictEqual(r.body.ticket.orderId, 'o1');
  assert.strictEqual(r.body.ticket.messages.length, 1);
  assert.match(r.body.ticket.number, /^TKT-/);
  app.close();
});

test('subject and message are required; staff and sellers cannot open tickets', async () => {
  const app = await startApp();
  assert.strictEqual((await app.call('POST', '/tickets', { token: app.tokens.cust, body: { message: 'x' } })).status, 400);
  assert.strictEqual((await app.call('POST', '/tickets', { token: app.tokens.cust, body: { subject: 'x' } })).status, 400);
  assert.strictEqual((await app.open(app.tokens.agent)).status, 403);
  assert.strictEqual((await app.open(app.tokens.seller)).status, 403);
  assert.strictEqual((await app.open(null)).status, 401);
  app.close();
});

test('customers see only their own tickets; staff see all', async () => {
  const app = await startApp();
  const t = (await app.open(app.tokens.cust)).body.ticket;
  assert.strictEqual((await app.call('GET', '/tickets', { token: app.tokens.cust })).body.tickets.length, 1);
  assert.strictEqual((await app.call('GET', '/tickets', { token: app.tokens.cust2 })).body.tickets.length, 0);
  assert.strictEqual((await app.call('GET', `/tickets/${t.id}`, { token: app.tokens.cust2 })).status, 404);
  assert.strictEqual((await app.call('GET', '/tickets', { token: app.tokens.agent })).body.tickets.length, 1);
  assert.strictEqual((await app.call('GET', '/tickets', { token: app.tokens.seller })).body.tickets.length, 0); // sellers see only disputes they opened
  app.close();
});

test('agent reply claims the ticket; history keeps every message', async () => {
  const app = await startApp();
  const t = (await app.open(app.tokens.cust)).body.ticket;
  await app.call('POST', `/tickets/${t.id}/messages`, { token: app.tokens.agent, body: { text: 'Looking into it' } });
  await app.call('POST', `/tickets/${t.id}/messages`, { token: app.tokens.cust, body: { text: 'Thanks' } });
  const got = (await app.call('GET', `/tickets/${t.id}`, { token: app.tokens.cust })).body.ticket;
  assert.strictEqual(got.status, 'in_progress');
  assert.strictEqual(got.assignedName, 'Agent One');
  assert.deepStrictEqual(got.messages.map((m) => m.senderRole), ['customer', 'support', 'customer']);
  app.close();
});

test('resolve closes the ticket; customer writing again reopens it; empty text refused', async () => {
  const app = await startApp();
  const t = (await app.open(app.tokens.cust)).body.ticket;
  assert.strictEqual((await app.call('POST', `/tickets/${t.id}/resolve`, { token: app.tokens.cust })).status, 403);
  assert.strictEqual((await app.call('POST', `/tickets/${t.id}/resolve`, { token: app.tokens.agent })).body.ticket.status, 'resolved');
  assert.strictEqual((await app.call('POST', `/tickets/${t.id}/messages`, { token: app.tokens.agent2, body: { text: 'hi' } })).status, 409);
  assert.strictEqual((await app.call('POST', `/tickets/${t.id}/messages`, { token: app.tokens.cust, body: { text: '   ' } })).status, 400);
  await app.call('POST', `/tickets/${t.id}/messages`, { token: app.tokens.cust, body: { text: 'Still broken' } });
  assert.strictEqual((await app.call('GET', `/tickets/${t.id}`, { token: app.tokens.cust })).body.ticket.status, 'in_progress');
  app.close();
});

test('stats count tickets by status for staff only', async () => {
  const app = await startApp();
  await app.open(app.tokens.cust);
  assert.strictEqual((await app.call('GET', '/stats', { token: app.tokens.agent })).body.counts.open, 1);
  assert.strictEqual((await app.call('GET', '/stats', { token: app.tokens.cust })).status, 403);
  app.close();
});

test('a ticket the customer reopens does not keep the note it was closed with', async () => {
  const app = await startApp();
  const t = (await app.open(app.tokens.cust)).body.ticket;
  await app.call('POST', `/tickets/${t.id}/resolve`, { token: app.tokens.agent, body: { note: 'Sent a replacement' } });
  // The customer writes again, which reopens it. The old resolution stayed on the ticket, so
  // the page showed a green "Resolution: Sent a replacement" above a ticket that was open.
  await app.call('POST', `/tickets/${t.id}/messages`, { token: app.tokens.cust, body: { text: 'It never arrived' } });
  const got = (await app.call('GET', `/tickets/${t.id}`, { token: app.tokens.cust })).body.ticket;
  assert.strictEqual(got.status, 'in_progress');
  assert.strictEqual(got.resolution, null);
  app.close();
});
