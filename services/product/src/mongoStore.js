'use strict';
// Repository layer, MongoDB version. Same methods as store.js (the memory version).
// Used when MONGO_URL is set. The 'mongodb' package is loaded only here.
const crypto = require('node:crypto');

async function createMongoStore(url, dbName = 'product_db') {
  const { MongoClient } = require('mongodb');
  const client = new MongoClient(url);
  await client.connect();
  const db = client.db(dbName);
  const categories = db.collection('categories');
  const products = db.collection('products');
  const reviews = db.collection('reviews');
  const wishlists = db.collection('wishlists');
  const images = db.collection('images');
  await products.createIndex({ id: 1 }, { unique: true });
  await categories.createIndex({ id: 1 }, { unique: true });
  await reviews.createIndex({ productId: 1, userId: 1 }, { unique: true });
  await wishlists.createIndex({ userId: 1, productId: 1 }, { unique: true });
  await images.createIndex({ id: 1 }, { unique: true });

  const clean = (d) => { if (!d) return null; const { _id, ...rest } = d; return rest; };
  const id = () => crypto.randomUUID();
  const insert = async (col, doc) => { const d = { ...doc, id: id() }; await col.insertOne({ ...d }); return d; };
  const update = async (col, key, changes) => clean(await col.findOneAndUpdate({ id: key }, { $set: changes }, { returnDocument: 'after' }));

  return {
    async listCategories() { return (await categories.find({}).toArray()).map(clean); },
    async getCategory(cid) { return clean(await categories.findOne({ id: cid })); },
    insertCategory: (c) => insert(categories, c),
    updateCategory: (cid, ch) => update(categories, cid, ch),
    async deleteCategory(cid) { return (await categories.deleteOne({ id: cid })).deletedCount > 0; },

    async getProduct(pid) { return clean(await products.findOne({ id: pid })); },
    insertProduct: (p) => insert(products, p),
    updateProduct: (pid, ch) => update(products, pid, ch),
    async allProducts() { return (await products.find({}).toArray()).map(clean); },

    async listReviews(pid) { return (await reviews.find({ productId: pid }).toArray()).map(clean); },
    async findReview(pid, userId) { return clean(await reviews.findOne({ productId: pid, userId })); },
    insertReview: (r) => insert(reviews, r),

    async getWishlist(userId) { return (await wishlists.find({ userId }).toArray()).map((w) => w.productId); },
    async addWish(userId, pid) { await wishlists.updateOne({ userId, productId: pid }, { $setOnInsert: { userId, productId: pid } }, { upsert: true }); },
    async removeWish(userId, pid) { return (await wishlists.deleteOne({ userId, productId: pid })).deletedCount > 0; },

    async saveImage(img) { return insert(images, img); },
    async getImage(iid) { return clean(await images.findOne({ id: iid })); },
    async close() { await client.close(); },
  };
}
module.exports = { createMongoStore };
