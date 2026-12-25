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

// A server address the app can actually use. The app is installed on a phone, so "localhost" means the
// phone itself: the address has to be a host the phone can reach, with http:// or https:// in front.
function validateApiBase(input) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) return { ok: false, message: 'Enter the server address, for example http://192.168.1.20:8080' };
  if (!/^https?:\/\//i.test(raw)) return { ok: false, message: 'Start the address with http:// or https://' };
  const m = /^(https?):\/\/([^/?#\s]+)(\/[^?#\s]*)?$/i.exec(raw);
  if (!m) return { ok: false, message: 'That does not look like an address. Use something like http://192.168.1.20:8080' };
  const host = m[2];
  if (/^localhost(:|$)/i.test(host) || /^127\.0\.0\.1(:|$)/.test(host)) {
    return { ok: false, message: 'On a phone, localhost means the phone itself. Use the computer\'s address, for example http://192.168.1.20:8080' };
  }
  const okHost = /^[A-Za-z0-9][A-Za-z0-9.\-]*(:\d{1,5})?$/.test(host) || /^\[[0-9a-fA-F:]+\](:\d{1,5})?$/.test(host);
  if (!okHost) return { ok: false, message: 'The host part looks wrong. Use an IP like 192.168.1.20 or a name like api.example.com' };
  return { ok: true, value: raw.replace(/\/+$/, '') };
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

module.exports = { validateApiBase, money, statusLabel, returnLabel, lineTotal, cartCount, cartHasProblem, returnableItems, validateAddress, validateRegister, chatUrl, mergeMessage };
