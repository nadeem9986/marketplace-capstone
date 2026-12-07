'use strict';
// Repository layer, MongoDB version. Same methods as memory.js.
// Used when MONGO_URL is set. The 'mongodb' package is loaded only here.
const crypto = require('node:crypto');

async function createMongoStore(url, dbName = 'user_db') {
  const { MongoClient } = require('mongodb');
  const client = new MongoClient(url);
  await client.connect();
  const col = client.db(dbName).collection('users');
  await col.createIndex({ email: 1 }, { unique: true });

  const clean = (doc) => {
    if (!doc) return null;
    const { _id, ...rest } = doc;
    return rest;
  };

  return {
    async findByEmail(email) {
      return clean(await col.findOne({ email }));
    },
    async findById(id) {
      return clean(await col.findOne({ id }));
    },
    async insert(user) {
      const doc = { ...user, id: user.id || crypto.randomUUID() };
      await col.insertOne({ ...doc });
      return doc;
    },
    async update(id, changes) {
      const res = await col.findOneAndUpdate({ id }, { $set: changes }, { returnDocument: 'after' });
      return clean(res);
    },
    async list({ role, status } = {}) {
      const filter = {};
      if (role) filter.role = role;
      if (status) filter.status = status;
      return (await col.find(filter).toArray()).map(clean);
    },
    async close() {
      await client.close();
    },
  };
}

module.exports = { createMongoStore };
