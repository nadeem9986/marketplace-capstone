'use strict';
// Repository layer, in-memory version. Data is lost when the service stops.
// A MongoDB version with the same methods comes in the persistence phase.
const crypto = require('node:crypto');

function createMemoryStore() {
  const categories = new Map();
  const products = new Map();
  const reviews = [];
  const wishlists = new Map(); // userId -> Set(productId)
  const images = new Map(); // id -> { id, contentType, bytes, filename }
  const id = () => crypto.randomUUID();

  return {
    // categories
    async listCategories() { return [...categories.values()]; },
    async getCategory(cid) { return categories.get(cid) || null; },
    async insertCategory(c) { const d = { ...c, id: id() }; categories.set(d.id, d); return d; },
    async updateCategory(cid, ch) { const c = categories.get(cid); if (!c) return null; const n = { ...c, ...ch }; categories.set(cid, n); return n; },
    async deleteCategory(cid) { return categories.delete(cid); },

    // products
    async getProduct(pid) { return products.get(pid) || null; },
    async insertProduct(p) { const d = { ...p, id: id() }; products.set(d.id, d); return d; },
    async updateProduct(pid, ch) { const p = products.get(pid); if (!p) return null; const n = { ...p, ...ch }; products.set(pid, n); return n; },
    async allProducts() { return [...products.values()]; },

    // reviews
    async listReviews(pid) { return reviews.filter((r) => r.productId === pid); },
    async findReview(pid, userId) { return reviews.find((r) => r.productId === pid && r.userId === userId) || null; },
    async insertReview(r) { const d = { ...r, id: id() }; reviews.push(d); return d; },

    // wishlist
    async getWishlist(userId) { return [...(wishlists.get(userId) || [])]; },
    async addWish(userId, pid) { if (!wishlists.has(userId)) wishlists.set(userId, new Set()); wishlists.get(userId).add(pid); },
    async removeWish(userId, pid) { const s = wishlists.get(userId); return s ? s.delete(pid) : false; },

    // uploaded product images (bytes, kept in memory like everything else here)
    async saveImage(img) { const d = { ...img, id: id() }; images.set(d.id, d); return d; },
    async getImage(iid) { return images.get(iid) || null; },
  };
}

module.exports = { createMemoryStore };
