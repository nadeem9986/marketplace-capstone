'use strict';
// Saves a service's in-memory data to MongoDB so it survives a restart.
// How it works: the service keeps using plain Maps, Sets and objects. Every half second (and when the service
// stops) changed items are written to MongoDB. At start-up everything is loaded back.
// Trade-off: a crash can lose up to about half a second of changes. Fine for this project.
// The 'mongodb' package is loaded only here, and only when MONGO_URL is set.
async function openPersistence(url, dbName) {
  const { MongoClient } = require('mongodb');
  const client = new MongoClient(url);
  await client.connect();
  const db = client.db(dbName);
  const tracked = [];
  const json = (v) => JSON.stringify(v);

  // A Map saved as one document per key: { _id: key, v: value }
  async function map(name) {
    const col = db.collection(name);
    const m = new Map();
    for (const d of await col.find({}).toArray()) m.set(d._id, d.v);
    const saved = new Map([...m].map(([k, v]) => [k, json(v)]));
    tracked.push(async () => {
      const ops = [];
      for (const [k, v] of m) { const j = json(v); if (saved.get(k) !== j) ops.push({ replaceOne: { filter: { _id: k }, replacement: { _id: k, v: JSON.parse(j) }, upsert: true } }); saved.set(k, j); }
      for (const k of [...saved.keys()]) if (!m.has(k)) { ops.push({ deleteOne: { filter: { _id: k } } }); saved.delete(k); }
      if (ops.length) await col.bulkWrite(ops);
    });
    return m;
  }
  // A Set saved as one document.
  async function set(name) {
    const col = db.collection(name);
    const doc = await col.findOne({ _id: 'all' });
    const s = new Set(doc ? doc.v : []);
    let last = json([...s]);
    tracked.push(async () => { const j = json([...s]); if (j !== last) { last = j; await col.replaceOne({ _id: 'all' }, { _id: 'all', v: JSON.parse(j) }, { upsert: true }); } });
    return s;
  }
  // A plain object (settings) saved as one document; saved values are merged over the defaults.
  async function object(name, defaults) {
    const col = db.collection(name);
    const doc = await col.findOne({ _id: 'all' });
    const o = Object.assign({}, defaults, doc ? doc.v : {});
    let last = doc ? json(doc.v) : '';
    tracked.push(async () => { const j = json(o); if (j !== last) { last = j; await col.replaceOne({ _id: 'all' }, { _id: 'all', v: JSON.parse(j) }, { upsert: true }); } });
    return o;
  }
  let busy = null;
  const flush = () => (busy = (busy || Promise.resolve()).then(() => Promise.all(tracked.map((t) => t()))).catch((e) => console.error('save to MongoDB failed:', e.message)));
  const timer = setInterval(flush, 500); timer.unref();
  return { map, set, object, flush, async close() { clearInterval(timer); await flush(); await client.close(); } };
}
module.exports = { openPersistence };
