'use strict';
// Support rules: tickets, chat messages (the history), and live updates to whoever is connected.
const crypto = require('node:crypto');
const { bad, forbidden, notFound, conflict } = require('./errors');

const uid = () => crypto.randomUUID();
const isStaff = (u) => u.role === 'support' || u.role === 'admin';
const clean = (v, max) => String(v === undefined || v === null ? '' : v).trim().slice(0, max);

function createSupportService({ now = () => new Date(), tickets = new Map() } = {}) {
  const live = new Set(); // connected chat connections
  let counter = tickets.size; // continue numbering after a restart

  // Tell connected people. Staff hear about every ticket; a customer hears about their own.
  function emit(type, ticket, message) {
    for (const c of live) {
      if (isStaff(c.user) || c.user.sub === ticket.customerId) c.send({ type, ticket: summary(ticket), message: message || undefined });
    }
  }
  const summary = (t) => ({ id: t.id, number: t.number, subject: t.subject, orderId: t.orderId, type: t.type, resolution: t.resolution, openerRole: t.openerRole, status: t.status, customerId: t.customerId, customerName: t.customerName, assignedTo: t.assignedTo, assignedName: t.assignedName, createdAt: t.createdAt, updatedAt: t.updatedAt, lastMessage: t.messages.length ? t.messages[t.messages.length - 1].text : '' });

  function touch(t) { t.updatedAt = now().toISOString(); return t; }
  function find(user, id) {
    const t = tickets.get(id);
    if (!t || (!isStaff(user) && t.customerId !== user.sub)) throw notFound('Ticket not found');
    return t;
  }
  function pushMessage(t, user, text) {
    const m = { id: uid(), ticketId: t.id, senderId: user.sub, senderName: user.name || user.email || (isStaff(user) ? 'Support' : 'Customer'), senderRole: isStaff(user) ? 'support' : user.role, text, at: now().toISOString() };
    t.messages.push(m);
    return m;
  }

  function createTicket(user, body) {
    // Customers open support tickets or formal disputes; sellers can only open disputes.
    const type = body.type === 'dispute' ? 'dispute' : 'support';
    if (user.role !== 'customer' && !(user.role === 'seller' && type === 'dispute')) throw forbidden('FORBIDDEN', user.role === 'seller' ? 'Sellers can open disputes only' : 'Only customers and sellers open tickets');
    const subject = clean(body.subject, 120); const text = clean(body.message, 2000);
    if (!subject) throw bad('SUBJECT_REQUIRED', 'Please add a short subject');
    if (!text) throw bad('MESSAGE_REQUIRED', 'Please describe the problem');
    const t0 = now().toISOString();
    const t = { id: uid(), number: `TKT-${String(++counter).padStart(4, '0')}`, customerId: user.sub, customerName: user.name || user.email || (user.role === 'seller' ? 'Seller' : 'Customer'), openerRole: user.role, type, resolution: null, subject, orderId: clean(body.orderId, 64) || null, status: 'open', assignedTo: null, assignedName: null, createdAt: t0, updatedAt: t0, messages: [] };
    tickets.set(t.id, t);
    const m = pushMessage(t, user, text);
    emit('ticket:new', t, m);
    return t;
  }

  function list(user, status) {
    let all = [...tickets.values()].filter((t) => isStaff(user) || t.customerId === user.sub);
    if (status) all = all.filter((t) => t.status === status);
    return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(summary);
  }
  const get = (user, id) => find(user, id);

  function addMessage(user, id, rawText) {
    const t = find(user, id);
    const text = clean(rawText, 2000);
    if (!text) throw bad('MESSAGE_REQUIRED', 'Message cannot be empty');
    if (isStaff(user)) {
      if (t.status === 'resolved') throw conflict('TICKET_RESOLVED', 'This ticket is resolved');
      if (!t.assignedTo) { t.assignedTo = user.sub; t.assignedName = user.name || user.email || 'Support'; t.status = 'in_progress'; }
    } else if (t.status === 'resolved') {
      t.status = t.assignedTo ? 'in_progress' : 'open'; // the customer wrote again: reopen
      // The note the ticket was closed with came off the page with the closing: a reopened
      // ticket was still showing a green "Resolution: ..." above its open messages.
      t.resolution = null;
    }
    const m = pushMessage(t, user, text);
    touch(t);
    emit('message', t, m);
    return m;
  }

  function claim(user, id) {
    if (!isStaff(user)) throw forbidden('FORBIDDEN', 'Support staff only');
    const t = find(user, id);
    if (t.status === 'resolved') throw conflict('TICKET_RESOLVED', 'This ticket is resolved');
    t.assignedTo = user.sub; t.assignedName = user.name || user.email || 'Support'; t.status = 'in_progress';
    touch(t); emit('ticket', t); return t;
  }
  function resolve(user, id, rawNote) {
    if (!isStaff(user)) throw forbidden('FORBIDDEN', 'Support staff only');
    const t = find(user, id);
    if (t.status === 'resolved') return t;
    const note = clean(rawNote, 1000);
    if (t.type === 'dispute' && note.length < 5) throw bad('RESOLUTION_REQUIRED', 'Write a short resolution note for the dispute');
    t.resolution = note || null;
    t.status = 'resolved'; if (!t.assignedTo) { t.assignedTo = user.sub; t.assignedName = user.name || user.email || 'Support'; }
    pushMessage(t, user, t.type === 'dispute' ? `Dispute resolved: ${note}` : 'This ticket was marked as resolved.');
    touch(t); emit('ticket', t); return t;
  }

  const counts = () => { const c = { open: 0, in_progress: 0, resolved: 0 }; for (const t of tickets.values()) c[t.status]++; return c; };

  // A WebSocket connection. The browser can send { type: 'send', ticketId, text }.
  function connect(conn) {
    live.add(conn);
    conn.send({ type: 'hello', user: { id: conn.user.sub, role: conn.user.role }, counts: isStaff(conn.user) ? counts() : undefined });
    conn.onMessage((raw) => {
      let msg; try { msg = JSON.parse(raw); } catch { return conn.send({ type: 'error', message: 'Message must be JSON' }); }
      if (msg.type === 'ping') return conn.send({ type: 'pong' });
      if (msg.type === 'send') {
        try { addMessage(conn.user, msg.ticketId, msg.text); } catch (e) { conn.send({ type: 'error', code: e.code, message: e.message }); }
      }
    });
    conn.onClose(() => live.delete(conn));
  }
  return { createTicket, list, get, addMessage, claim, resolve, counts, connect, _live: live };
}
module.exports = { createSupportService };
