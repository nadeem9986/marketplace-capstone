'use strict';
// Service layer: business rules for the catalog. Knows nothing about HTTP.
const crypto = require('node:crypto');
const { bad, forbidden, notFound, conflict } = require('./errors');

const SORTS = ['newest', 'price_asc', 'price_desc', 'rating'];

function str(v, field, { min = 1, max = 200 } = {}) {
  const s = String(v === undefined || v === null ? '' : v).trim();
  if (s.length < min || s.length > max) throw bad('INVALID_FIELD', `${field} must be ${min} to ${max} characters`);
  return s;
}

function money(v, field) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) throw bad('INVALID_PRICE', `${field} must be a number above 0`);
  return Math.round(n * 100) / 100;
}

function wholeNumber(v, field) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 1_000_000) throw bad('INVALID_STOCK', `${field} must be a whole number, 0 or more`);
  return n;
}

function images(v) {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 8) throw bad('INVALID_IMAGES', 'images must be a list of up to 8 links');
  return v.map((u) => {
    const isLink = /^https?:\/\/\S+$/i.test(String(u));
    const isUpload = /^\/api\/products\/images\/[\w-]+$/.test(String(u));
    if ((!isLink && !isUpload) || String(u).length > 500) throw bad('INVALID_IMAGES', 'each image must be an http(s) link or an uploaded image URL');
    return String(u);
  });
}

function variants(v) {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 50) throw bad('INVALID_VARIANTS', 'variants must be a list of up to 50');
  return v.map((x) => {
    const size = String((x && x.size) || '').trim().slice(0, 30);
    const color = String((x && x.color) || '').trim().slice(0, 30);
    if (!size && !color) throw bad('INVALID_VARIANTS', 'each variant needs a size or a color');
    return { id: (x && x.id) || crypto.randomUUID(), size, color, stock: wholeNumber(x.stock, 'variant stock') };
  });
}

// Product stock is the sum of its variants when it has variants.
function totalStock(p) {
  return p.variants.length ? p.variants.reduce((a, v) => a + v.stock, 0) : p.stock;
}

function createProductService({ store, purchases = null }) {
  const view = (p) => ({ ...p, stock: totalStock(p), inStock: totalStock(p) > 0 });

  async function descendants(categoryId) {
    const all = await store.listCategories();
    const out = new Set([categoryId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const c of all) if (c.parentId && out.has(c.parentId) && !out.has(c.id)) { out.add(c.id); grew = true; }
    }
    return out;
  }

  // ---------- categories ----------
  async function createCategory({ name, parentId }) {
    const n = str(name, 'name', { min: 2, max: 60 });
    if (parentId) {
      const parent = await store.getCategory(parentId);
      if (!parent) throw bad('INVALID_PARENT', 'Parent category does not exist');
    }
    const dup = (await store.listCategories()).find((c) => c.parentId === (parentId || null) && c.name.toLowerCase() === n.toLowerCase());
    if (dup) throw conflict('CATEGORY_EXISTS', 'This category already exists here');
    return store.insertCategory({ name: n, parentId: parentId || null });
  }

  async function updateCategory(cid, { name, parentId }) {
    const c = await store.getCategory(cid);
    if (!c) throw notFound('Category not found');
    const ch = {};
    if (name !== undefined) ch.name = str(name, 'name', { min: 2, max: 60 });
    if (parentId !== undefined) {
      if (parentId !== null) {
        if (!(await store.getCategory(parentId))) throw bad('INVALID_PARENT', 'Parent category does not exist');
        if ((await descendants(cid)).has(parentId)) throw bad('INVALID_PARENT', 'A category cannot sit under itself');
      }
      ch.parentId = parentId;
    }
    return store.updateCategory(cid, ch);
  }

  async function deleteCategory(cid) {
    if (!(await store.getCategory(cid))) throw notFound('Category not found');
    const cats = await store.listCategories();
    if (cats.some((c) => c.parentId === cid)) throw conflict('CATEGORY_NOT_EMPTY', 'Delete or move its subcategories first');
    if ((await store.allProducts()).some((p) => p.categoryId === cid && p.status === 'active')) {
      throw conflict('CATEGORY_NOT_EMPTY', 'Move or remove its products first');
    }
    await store.deleteCategory(cid);
  }

  // ---------- products ----------
  async function createProduct(sellerId, body) {
    const category = await store.getCategory(body.categoryId);
    if (!category) throw bad('INVALID_CATEGORY', 'Category does not exist');
    const vs = variants(body.variants);
    return view(await store.insertProduct({
      sellerId,
      name: str(body.name, 'name', { min: 2, max: 120 }),
      description: str(body.description || '', 'description', { min: 0, max: 5000 }),
      price: money(body.price, 'price'),
      categoryId: body.categoryId,
      images: images(body.images),
      variants: vs,
      stock: vs.length ? 0 : wholeNumber(body.stock === undefined ? 0 : body.stock, 'stock'),
      ratingAvg: 0,
      ratingCount: 0,
      status: 'active',
      createdAt: new Date().toISOString(),
    }));
  }

  async function ownProduct(user, pid) {
    const p = await store.getProduct(pid);
    if (!p || p.status !== 'active') throw notFound('Product not found');
    if (user.role !== 'admin' && p.sellerId !== user.sub) throw forbidden('NOT_YOUR_PRODUCT', 'This product belongs to another seller');
    return p;
  }

  async function updateProduct(user, pid, body) {
    const p = await ownProduct(user, pid);
    const ch = {};
    if (body.name !== undefined) ch.name = str(body.name, 'name', { min: 2, max: 120 });
    if (body.description !== undefined) ch.description = str(body.description, 'description', { min: 0, max: 5000 });
    if (body.price !== undefined) ch.price = money(body.price, 'price');
    if (body.images !== undefined) ch.images = images(body.images);
    if (body.categoryId !== undefined) {
      if (!(await store.getCategory(body.categoryId))) throw bad('INVALID_CATEGORY', 'Category does not exist');
      ch.categoryId = body.categoryId;
    }
    if (body.variants !== undefined) ch.variants = variants(body.variants);
    if (body.stock !== undefined) {
      if ((ch.variants || p.variants).length) throw bad('STOCK_FROM_VARIANTS', 'This product has variants: set stock on each variant');
      ch.stock = wholeNumber(body.stock, 'stock');
    }
    return view(await store.updateProduct(pid, ch));
  }

  // Soft delete: the record stays (orders may refer to it) but it disappears from the shop.
  async function removeProduct(user, pid) {
    await ownProduct(user, pid);
    await store.updateProduct(pid, { status: 'removed', removedBy: user.sub });
  }

  async function getProduct(pid) {
    const p = await store.getProduct(pid);
    if (!p || p.status !== 'active') throw notFound('Product not found');
    return view(p);
  }

  async function search(q = {}) {
    const sort = q.sort || 'newest';
    if (!SORTS.includes(sort)) throw bad('INVALID_SORT', `sort must be one of ${SORTS.join(', ')}`);
    const num = (v, f) => { if (v === undefined || v === '') return undefined; const n = Number(v); if (!Number.isFinite(n)) throw bad('INVALID_FILTER', `${f} must be a number`); return n; };
    const minPrice = num(q.minPrice, 'minPrice');
    const maxPrice = num(q.maxPrice, 'maxPrice');
    const minRating = num(q.minRating, 'minRating');
    const page = Math.max(1, Math.floor(num(q.page, 'page') || 1));
    const limit = Math.min(50, Math.max(1, Math.floor(num(q.limit, 'limit') || 12)));
    const words = String(q.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    const cats = q.category ? await descendants(q.category) : null;

    let list = (await store.allProducts()).filter((p) => p.status === 'active');
    if (cats) list = list.filter((p) => cats.has(p.categoryId));
    if (q.seller) list = list.filter((p) => p.sellerId === q.seller);
    if (minPrice !== undefined) list = list.filter((p) => p.price >= minPrice);
    if (maxPrice !== undefined) list = list.filter((p) => p.price <= maxPrice);
    if (minRating !== undefined) list = list.filter((p) => p.ratingAvg >= minRating);
    if (q.inStock === 'true') list = list.filter((p) => totalStock(p) > 0);
    if (words.length) list = list.filter((p) => words.every((w) => `${p.name} ${p.description}`.toLowerCase().includes(w)));

    const by = {
      newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
      price_asc: (a, b) => a.price - b.price,
      price_desc: (a, b) => b.price - a.price,
      rating: (a, b) => b.ratingAvg - a.ratingAvg || b.ratingCount - a.ratingCount,
    }[sort];
    list.sort(by);
    const total = list.length;
    return { total, page, limit, products: list.slice((page - 1) * limit, page * limit).map(view) };
  }

  async function sellerProducts(sellerId) {
    return (await store.allProducts()).filter((p) => p.sellerId === sellerId && p.status === 'active').map(view);
  }

  async function trending(limit = 8) {
    const list = (await store.allProducts()).filter((p) => p.status === 'active');
    list.sort((a, b) => b.ratingAvg * Math.log2(b.ratingCount + 1) - a.ratingAvg * Math.log2(a.ratingCount + 1) || b.createdAt.localeCompare(a.createdAt));
    return list.slice(0, Math.min(20, limit)).map(view);
  }

  async function related(pid, limit = 6) {
    const p = await getProduct(pid);
    const list = (await store.allProducts()).filter((x) => x.status === 'active' && x.id !== pid && x.categoryId === p.categoryId);
    list.sort((a, b) => b.ratingAvg - a.ratingAvg);
    return list.slice(0, limit).map(view);
  }

  // ---------- reviews ----------
  async function addReview(user, pid, { rating, comment }) {
    await getProduct(pid);
    const r = Number(rating);
    if (!Number.isInteger(r) || r < 1 || r > 5) throw bad('INVALID_RATING', 'rating must be a whole number from 1 to 5');
    if (await store.findReview(pid, user.sub)) throw conflict('ALREADY_REVIEWED', 'You already reviewed this product');
    // With the order service connected, only people who bought (and kept) the product can review it.
    if (purchases && !(await purchases(user.sub, pid))) throw forbidden('NOT_PURCHASED', 'Only customers who bought this product can review it');
    const review = await store.insertReview({
      productId: pid, userId: user.sub, rating: r, comment: str(comment || '', 'comment', { min: 0, max: 1000 }),
      verifiedPurchase: !!purchases, createdAt: new Date().toISOString(),
    });
    const all = await store.listReviews(pid);
    await store.updateProduct(pid, { ratingCount: all.length, ratingAvg: Math.round((all.reduce((a, x) => a + x.rating, 0) / all.length) * 10) / 10 });
    return review;
  }

  async function listReviews(pid) {
    await getProduct(pid);
    return (await store.listReviews(pid)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // ---------- wishlist ----------
  async function wishlist(userId) {
    const out = [];
    for (const pid of await store.getWishlist(userId)) {
      const p = await store.getProduct(pid);
      if (p && p.status === 'active') out.push(view(p));
    }
    return out;
  }
  async function addWish(userId, pid) { await getProduct(pid); await store.addWish(userId, pid); }
  async function removeWish(userId, pid) { if (!(await store.removeWish(userId, pid))) throw notFound('Not in your wishlist'); }

  // ---------- stock (called by the Order service) ----------
  // All-or-nothing: if any line cannot be reserved, nothing changes.
  // Stock changes run one at a time inside this service, so two buyers cannot both take the last item
  // (matters with a real database, where reading and writing are separate steps).
  let lock = Promise.resolve();
  const locked = (fn) => (...args) => { const run = lock.then(() => fn(...args)); lock = run.catch(() => {}); return run; };

  async function reserveStock(items) {
    if (!Array.isArray(items) || items.length === 0 || items.length > 50) throw bad('INVALID_ITEMS', 'items must be a list of 1 to 50 lines');
    const plan = new Map();
    for (const it of items) {
      const qty = Number(it && it.qty);
      if (!Number.isInteger(qty) || qty < 1 || qty > 1000) throw bad('INVALID_ITEMS', 'qty must be a whole number from 1 to 1000');
      const p = await store.getProduct(it.productId);
      if (!p || p.status !== 'active') throw notFound(`Product ${it.productId} not found`);
      const cur = plan.get(p.id) || { p: structuredClone(p) };
      if (cur.p.variants.length) {
        const v = cur.p.variants.find((x) => x.id === it.variantId);
        if (!v) throw bad('VARIANT_REQUIRED', `Product "${p.name}" needs a valid variantId`);
        if (v.stock < qty) throw conflict('OUT_OF_STOCK', `Not enough stock for "${p.name}"`);
        v.stock -= qty;
      } else {
        if (cur.p.stock < qty) throw conflict('OUT_OF_STOCK', `Not enough stock for "${p.name}"`);
        cur.p.stock -= qty;
      }
      plan.set(p.id, cur);
    }
    for (const [pid, { p }] of plan) await store.updateProduct(pid, { stock: p.stock, variants: p.variants });
    return items.map((it) => ({ productId: it.productId, variantId: it.variantId || null, qty: Number(it.qty) }));
  }

  async function releaseStock(items) {
    if (!Array.isArray(items) || items.length === 0) throw bad('INVALID_ITEMS', 'items must be a list');
    for (const it of items) {
      const qty = Number(it && it.qty);
      if (!Number.isInteger(qty) || qty < 1) throw bad('INVALID_ITEMS', 'qty must be a whole number from 1');
      const p = await store.getProduct(it.productId);
      if (!p) continue; // product vanished: nothing to give back
      if (p.variants.length) {
        const variantsNow = p.variants.map((v) => (v.id === it.variantId ? { ...v, stock: v.stock + qty } : v));
        await store.updateProduct(p.id, { variants: variantsNow });
      } else {
        await store.updateProduct(p.id, { stock: p.stock + qty });
      }
    }
  }

  // Uploaded product images. A seller sends the file as base64; the service keeps the bytes and
  // hands back a URL on this service, which is what the product's images list stores. Links still
  // work, so nothing that already had an http(s) image needs to change.
  const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
  const MAX_IMAGE_BYTES = 1_500_000;

  // The first bytes of a real image. A content-type header is only what the browser claimed;
  // these are what the file is, and they are what decides whether we keep it.
  const IMAGE_SIGNATURES = [
    { type: 'image/png', test: (b) => b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
    { type: 'image/jpeg', test: (b) => b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
    { type: 'image/webp', test: (b) => b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
  ];

  async function uploadImage({ filename, contentType, base64 } = {}) {
    let type = String(contentType || '').toLowerCase().split(';')[0].trim();
    if (!IMAGE_TYPES.includes(type)) throw bad('INVALID_IMAGE_TYPE', 'the image must be a PNG, JPEG or WebP');
    if (typeof base64 !== 'string') throw bad('INVALID_IMAGE', 'base64 is required, as a string');
    let data = base64.trim();
    // A browser's FileReader hands back a data URL; take the type from it when it says one,
    // and keep only the payload so the prefix never ends up inside the stored image.
    const dataUrl = /^data:([^;,]+)?(;[^,]*)?,/.exec(data);
    if (dataUrl) {
      const declared = String(dataUrl[1] || '').toLowerCase().trim();
      if (declared && IMAGE_TYPES.includes(declared)) type = declared;
      data = data.slice(dataUrl[0].length);
    }
    if (dataUrl && /;base64/i.test(dataUrl[2] || '') === false) throw bad('INVALID_IMAGE', 'the data URL must be base64 encoded');
    if (!data) throw bad('INVALID_IMAGE', 'base64 is required');
    const clean = data.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean) || clean.length % 4 !== 0) {
      throw bad('INVALID_IMAGE', 'base64 is not valid base64');
    }
    const bytes = Buffer.from(clean, 'base64');
    if (!bytes.length) throw bad('INVALID_IMAGE', 'the image is empty');
    if (bytes.length > MAX_IMAGE_BYTES) throw bad('IMAGE_TOO_LARGE', `the image must be ${MAX_IMAGE_BYTES} bytes or less`);
    const signature = IMAGE_SIGNATURES.find((s) => s.test(bytes));
    if (!signature) throw bad('INVALID_IMAGE_BYTES', 'those bytes are not a PNG, JPEG or WebP image');
    if (signature.type !== type) throw bad('INVALID_IMAGE_BYTES', `the bytes are ${signature.type}, not ${type}`);
    const saved = await store.saveImage({ contentType: type, bytes, filename: String(filename || '').slice(0, 120) });
    return { id: saved.id, url: `/api/products/images/${saved.id}`, contentType: type, bytes: bytes.length };
  }

  async function getImage(id) {
    const img = await store.getImage(id);
    if (!img) throw notFound('Image not found');
    return img;
  }

  return {
    createCategory, updateCategory, deleteCategory, listCategories: () => store.listCategories(),
    createProduct, updateProduct, removeProduct, getProduct, search, sellerProducts, trending, related, uploadImage, getImage,
    addReview, listReviews, wishlist, addWish, removeWish, reserveStock: locked(reserveStock), releaseStock: locked(releaseStock),
  };
}


module.exports = { createProductService };
