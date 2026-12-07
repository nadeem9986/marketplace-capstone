'use strict';
// Repository layer, in-memory version. Data disappears when the service stops.
// Used for tests and for quick local runs without MongoDB. mongo.js has the same methods.
const crypto = require('node:crypto');

function createMemoryStore() {
  const users = new Map();
  return {
    async findByEmail(email) {
      return [...users.values()].find((u) => u.email === email) || null;
    },
    async findById(id) {
      return users.get(id) || null;
    },
    async insert(user) {
      const doc = { ...user, id: user.id || crypto.randomUUID() };
      users.set(doc.id, doc);
      return doc;
    },
    async update(id, changes) {
      const current = users.get(id);
      if (!current) return null;
      const next = { ...current, ...changes };
      users.set(id, next);
      return next;
    },
    async list({ role, status } = {}) {
      return [...users.values()].filter((u) => (!role || u.role === role) && (!status || u.status === status));
    },
  };
}

module.exports = { createMemoryStore };
