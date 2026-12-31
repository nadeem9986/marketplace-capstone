'use strict';
// Service layer: the business rules. It knows nothing about HTTP.
const crypto = require('node:crypto');
const { hashPassword, verifyPassword } = require('./password');
const { signToken } = require('./jwt');
const { bad, unauthorized, forbidden, notFound, conflict } = require('./errors');

const SELF_REGISTER_ROLES = ['customer', 'seller'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// What we send to clients. Never the password hash.
function publicUser(u) {
  const { passwordHash, ...rest } = u;
  return rest;
}

function createUserService({ store, jwtSecret, tokenSeconds = 3600 }) {
  async function register({ name, email, password, role = 'customer' }) {
    const cleanName = String(name === undefined || name === null ? '' : name).trim();
    if (cleanName.length < 2) throw bad('INVALID_NAME', 'Name must have at least 2 characters');
    if (cleanName.length > 80) throw bad('INVALID_NAME', 'Name must be 80 characters or fewer');
    if (!EMAIL_RE.test(String(email || ''))) throw bad('INVALID_EMAIL', 'Email is not valid');
    if (!password || String(password).length < 8) throw bad('WEAK_PASSWORD', 'Password must have at least 8 characters');
    if (!SELF_REGISTER_ROLES.includes(role)) throw bad('INVALID_ROLE', 'Role must be customer or seller');

    const normalized = String(email).trim().toLowerCase();
    if (await store.findByEmail(normalized)) throw conflict('EMAIL_TAKEN', 'This email is already registered');

    const user = await store.insert({
      name: String(name).trim(),
      email: normalized,
      passwordHash: hashPassword(String(password)),
      role,
      // Sellers wait for an admin. Customers can start straight away.
      status: role === 'seller' ? 'pending_approval' : 'active',
      phone: '',
      preferences: {},
      addresses: [],
      createdAt: new Date().toISOString(),
    });
    return publicUser(user);
  }

  async function login({ email, password }) {
    const user = await store.findByEmail(String(email || '').trim().toLowerCase());
    // Same message for "no such user" and "wrong password" so attackers learn nothing.
    if (!user || !verifyPassword(String(password || ''), user.passwordHash)) {
      throw unauthorized('Wrong email or password');
    }
    if (user.status === 'pending_approval') throw forbidden('SELLER_PENDING', 'Your seller account is waiting for admin approval');
    if (user.status === 'deactivated') throw forbidden('ACCOUNT_DEACTIVATED', 'This account is deactivated');
    const token = signToken({ sub: user.id, role: user.role, email: user.email }, jwtSecret, tokenSeconds);
    return { token, expiresIn: tokenSeconds, user: publicUser(user) };
  }

  async function getUser(id) {
    const user = await store.findById(id);
    if (!user) throw notFound('User not found');
    return publicUser(user);
  }

  async function updateProfile(id, { name, phone, preferences }) {
    const changes = {};
    if (name !== undefined) {
      const cleanName = String(name === undefined || name === null ? '' : name).trim();
      if (cleanName.length < 2) throw bad('INVALID_NAME', 'Name must have at least 2 characters');
      if (cleanName.length > 80) throw bad('INVALID_NAME', 'Name must be 80 characters or fewer');
      changes.name = cleanName;
    }
    if (phone !== undefined) changes.phone = String(phone).slice(0, 20);
    if (preferences !== undefined) {
      if (typeof preferences !== 'object' || preferences === null || Array.isArray(preferences)) {
        throw bad('INVALID_PREFERENCES', 'Preferences must be an object');
      }
      changes.preferences = preferences;
    }
    const user = await store.update(id, changes);
    if (!user) throw notFound('User not found');
    return publicUser(user);
  }

  async function addAddress(id, address) {
    const required = ['line1', 'city', 'state', 'pincode'];
    for (const f of required) {
      if (!address || !String(address[f] || '').trim()) throw bad('INVALID_ADDRESS', `Address needs ${f}`);
    }
    if (!/^\d{6}$/.test(String(address.pincode))) throw bad('INVALID_ADDRESS', 'Pincode must be 6 digits');
    const user = await store.findById(id);
    if (!user) throw notFound('User not found');
    // A double tap on Save used to add the same address twice, so checkout offered two
    // identical rows and the customer had to guess which one was real. The address that
    // is already saved is the answer to the second tap.
    const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
    const saved = user.addresses.find((a) =>
      same(a.line1, address.line1) && same(a.line2, address.line2)
      && same(a.city, address.city) && same(a.state, address.state)
      && same(a.pincode, address.pincode));
    if (saved) return saved;
    const entry = {
      id: crypto.randomUUID(),
      label: String(address.label || 'Home').slice(0, 30),
      line1: String(address.line1).trim(),
      line2: String(address.line2 || '').trim(),
      city: String(address.city).trim(),
      state: String(address.state).trim(),
      pincode: String(address.pincode),
    };
    await store.update(id, { addresses: [...user.addresses, entry] });
    return entry;
  }

  async function removeAddress(id, addressId) {
    const user = await store.findById(id);
    if (!user) throw notFound('User not found');
    if (!user.addresses.some((a) => a.id === addressId)) throw notFound('Address not found');
    await store.update(id, { addresses: user.addresses.filter((a) => a.id !== addressId) });
  }

  async function listUsers(filter) {
    return (await store.list(filter)).map(publicUser);
  }

  async function setStatus(adminId, userId, status) {
    if (!['active', 'deactivated'].includes(status)) throw bad('INVALID_STATUS', 'Status must be active or deactivated');
    if (adminId === userId) throw bad('CANNOT_CHANGE_SELF', 'You cannot change your own status');
    const user = await store.findById(userId);
    if (!user) throw notFound('User not found');
    if (user.status === 'pending_approval') throw bad('SELLER_PENDING', 'Approve the seller first');
    return publicUser(await store.update(userId, { status }));
  }

  async function approveSeller(userId) {
    const user = await store.findById(userId);
    if (!user || user.role !== 'seller') throw notFound('Seller not found');
    if (user.status !== 'pending_approval') throw conflict('NOT_PENDING', 'This seller is not waiting for approval');
    return publicUser(await store.update(userId, { status: 'active' }));
  }

  // Used at start-up and by seed scripts. Creates a user with any role.
  async function createInternal({ name, email, password, role, id }) {
    const existing = await store.findByEmail(email.toLowerCase());
    if (existing) return publicUser(existing);
    return publicUser(
      await store.insert({
        ...(id ? { id } : {}), name, email: email.toLowerCase(), passwordHash: hashPassword(password), role, status: 'active',
        phone: '', preferences: {}, addresses: [], createdAt: new Date().toISOString(),
      })
    );
  }

  return { register, login, getUser, updateProfile, addAddress, removeAddress, listUsers, setStatus, approveSeller, createInternal };
}

module.exports = { createUserService };
