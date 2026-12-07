'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

const dispute = (app, token, extra = {}) => app.open(token, { type: 'dispute', subject: 'Buyer claims item missing', message: 'I shipped it with tracking', orderId: 'o1', ...extra });

test('a customer can open a formal dispute; normal tickets stay type support', async () => {
  const app = await startApp();
  assert.strictEqual((await dispute(app, app.tokens.cust)).body.ticket.type, 'dispute');
  assert.strictEqual((await app.open(app.tokens.cust)).body.ticket.type, 'support');
  app.close();
});

test('a seller can open a dispute but not a normal ticket; the seller sees only their own', async () => {
  const app = await startApp();
  const d = (await dispute(app, app.tokens.seller)).body.ticket;
  assert.strictEqual(d.openerRole, 'seller');
  assert.strictEqual((await app.open(app.tokens.seller)).status, 403);
  assert.strictEqual((await app.call('GET', '/tickets', { token: app.tokens.seller })).body.tickets.length, 1);
  assert.strictEqual((await app.call('GET', `/tickets/${d.id}`, { token: app.tokens.cust })).status, 404);
  const msg = await app.call('POST', `/tickets/${d.id}/messages`, { token: app.tokens.seller, body: { text: 'Here is the tracking number' } });
  assert.strictEqual(msg.body.message.senderRole, 'seller');
  app.close();
});

test('resolving a dispute needs a resolution note from support or admin; it is saved on the ticket', async () => {
  const app = await startApp();
  const d = (await dispute(app, app.tokens.cust)).body.ticket;
  assert.strictEqual((await app.call('POST', `/tickets/${d.id}/resolve`, { token: app.tokens.seller, body: { note: 'I resolve it myself' } })).status, 403);
  assert.strictEqual((await app.call('POST', `/tickets/${d.id}/resolve`, { token: app.tokens.agent, body: {} })).body.error.code, 'RESOLUTION_REQUIRED');
  const r = await app.call('POST', `/tickets/${d.id}/resolve`, { token: app.tokens.admin, body: { note: 'Refunded the buyer, seller warned' } });
  assert.strictEqual(r.body.ticket.status, 'resolved');
  assert.strictEqual(r.body.ticket.resolution, 'Refunded the buyer, seller warned');
  // a normal ticket still resolves without a note
  const t = (await app.open(app.tokens.cust)).body.ticket;
  assert.strictEqual((await app.call('POST', `/tickets/${t.id}/resolve`, { token: app.tokens.agent, body: {} })).status, 200);
  app.close();
});
