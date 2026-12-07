'use strict';
// Pure helpers: no screens, no network. These are covered by node tests (npm test in this folder).
const money = (n) => `Rs ${(Math.round(Number(n || 0) * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const statusLabel = { pending: 'Pending', confirmed: 'Confirmed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled', returned: 'Returned' };
const returnLabel = {
  requested: 'Waiting for the seller', seller_approved: 'Seller agreed, waiting for admin', seller_rejected: 'Seller said no, waiting for admin',
  approved: 'Approved, refund pending', rejected: 'Rejected', refunded: 'Refunded',
};

const lineTotal = (i) => Math.round(i.price * i.qty * 100) / 100;
const cartCount = (items) => (items || []).reduce((n, i) => n + i.qty, 0);
const cartHasProblem = (items) => (items || []).some((i) => i.problem);

// Items of an order that can still be returned (delivered, not already returned).
const returnableItems = (order) => (order && order.items ? order.items.filter((i) => i.status === 'delivered') : []);

function validateAddress(a) {
  const errors = {};
  if (!String(a.line1 || '').trim()) errors.line1 = 'Address is required';
  if (!String(a.city || '').trim()) errors.city = 'City is required';
  if (!String(a.state || '').trim()) errors.state = 'State is required';
  if (!/^\d{6}$/.test(String(a.pincode || '').trim())) errors.pincode = 'Pincode must be 6 digits';
  return errors;
}

function validateRegister({ name, email, password }) {
  const errors = {};
  if (String(name || '').trim().length < 2) errors.name = 'Name is too short';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email || '').trim())) errors.email = 'Enter a valid email';
  if (String(password || '').length < 8) errors.password = 'Password needs at least 8 characters';
  return errors;
}

// ws://host:port/api/support/ws?token=...  (same endpoint the web app uses)
function chatUrl(apiBase, token) {
  const u = String(apiBase).replace(/\/+$/, '').replace(/^http/, 'ws');
  return `${u}/api/support/ws?token=${encodeURIComponent(token || '')}`;
}

// Adds a message to a ticket's list unless it is already there (live and fetched copies can overlap).
function mergeMessage(messages, m) {
  return messages.some((x) => x.id === m.id) ? messages : [...messages, m];
}

module.exports = { money, statusLabel, returnLabel, lineTotal, cartCount, cartHasProblem, returnableItems, validateAddress, validateRegister, chatUrl, mergeMessage };
