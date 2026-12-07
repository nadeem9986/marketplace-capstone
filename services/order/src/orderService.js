'use strict';
const crypto = require('node:crypto');
const { bad, forbidden, notFound, conflict } = require('./errors');

const round2 = (n) => Math.round(n * 100) / 100;
const MAX_QTY = 20;
const ITEM_STEPS = { confirmed: 'shipped', shipped: 'delivered' }; // what a seller can do next

function createOrderService({ store, products, now = () => new Date() }) {
  const uid = () => crypto.randomUUID();

  function summarize(items) {
    const s = store.settings;
    const subtotal = round2(items.reduce((t, i) => t + i.price * i.qty, 0));
    const tax = round2((subtotal * s.taxPercent) / 100);
    const shipping = items.length === 0 || subtotal >= s.freeShippingOver ? 0 : s.shippingFlat;
    return { subtotal, tax, shipping, total: round2(subtotal + tax + shipping) };
  }

  // ---- cart ----
  const cartOf = (userId) => { if (!store.carts.has(userId)) store.carts.set(userId, []); return store.carts.get(userId); };

  function checkQty(qty) {
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) throw bad('INVALID_QTY', `Quantity must be a whole number from 1 to ${MAX_QTY}`);
  }

  // Fresh price and stock for every cart line, so the cart never shows old prices.
  async function viewCart(userId) {
    const lines = [];
    for (const item of cartOf(userId)) {
      let p = null;
      try { p = await products.getProduct(item.productId); } catch (e) { if (e.status !== 404) throw e; }
      const variant = p && item.variantId ? (p.variants || []).find((v) => v.id === item.variantId) : null;
      const available = p ? (item.variantId ? (variant ? variant.stock : 0) : p.stock) : 0;
      lines.push({ ...item, name: p ? p.name : 'Unavailable product', price: p ? p.price : 0, image: p && p.images ? p.images[0] || null : null,
        variantLabel: variant ? [variant.size, variant.color].filter(Boolean).join(' / ') : '', available, problem: !p ? 'REMOVED' : item.qty > available ? 'LOW_STOCK' : null });
    }
    return { items: lines, summary: summarize(lines.filter((l) => !l.problem || l.problem === 'LOW_STOCK')) };
  }

  async function addToCart(userId, { productId, variantId, qty = 1 }) {
    checkQty(qty);
    if (typeof productId !== 'string' || !productId) throw bad('INVALID_PRODUCT', 'productId is required');
    const p = await products.getProduct(productId);
    if (p.variants && p.variants.length) {
      if (!variantId) throw bad('VARIANT_REQUIRED', 'Choose a size or colour');
      if (!p.variants.some((v) => v.id === variantId)) throw bad('INVALID_VARIANT', 'Unknown option');
    } else variantId = undefined;
    const available = variantId ? p.variants.find((v) => v.id === variantId).stock : p.stock;
    const cart = cartOf(userId);
    const existing = cart.find((i) => i.productId === productId && i.variantId === variantId);
    const newQty = (existing ? existing.qty : 0) + qty;
    if (newQty > MAX_QTY) throw bad('INVALID_QTY', `At most ${MAX_QTY} of one item`);
    if (newQty > available) throw conflict('OUT_OF_STOCK', `Only ${available} left`);
    if (existing) existing.qty = newQty; else cart.push({ id: uid(), productId, variantId, qty: newQty });
    return viewCart(userId);
  }

  async function setCartQty(userId, itemId, qty) {
    checkQty(qty);
    const item = cartOf(userId).find((i) => i.id === itemId);
    if (!item) throw notFound('Cart item not found');
    item.qty = qty;
    return viewCart(userId);
  }

  async function removeCartItem(userId, itemId) {
    const cart = cartOf(userId);
    const i = cart.findIndex((x) => x.id === itemId);
    if (i < 0) throw notFound('Cart item not found');
    cart.splice(i, 1);
    return viewCart(userId);
  }
  const clearCart = (userId) => { store.carts.set(userId, []); };

  // ---- orders ----
  function overallStatus(order) {
    const live = order.items.filter((i) => i.status !== 'cancelled');
    if (live.length === 0) return 'cancelled';
    if (order.paymentStatus !== 'paid') return 'pending';
    if (live.every((i) => i.status === 'delivered')) return 'delivered';
    if (live.every((i) => i.status === 'delivered' || i.status === 'shipped')) return 'shipped';
    return 'confirmed';
  }
  function touch(order, note) {
    const before = order.status;
    order.status = overallStatus(order);
    order.updatedAt = now().toISOString();
    if (order.status !== before || note) order.history.push({ at: order.updatedAt, status: order.status, note: note || '' });
    return order;
  }

  function checkAddress(a) {
    if (!a || typeof a !== 'object') throw bad('INVALID_ADDRESS', 'Shipping address is required');
    const out = {};
    for (const k of ['line1', 'city', 'state', 'pincode']) {
      if (typeof a[k] !== 'string' || !a[k].trim()) throw bad('INVALID_ADDRESS', `Address needs ${k}`);
      out[k] = a[k].trim();
    }
    if (!/^\d{6}$/.test(out.pincode)) throw bad('INVALID_ADDRESS', 'Pincode must be 6 digits');
    if (typeof a.line2 === 'string') out.line2 = a.line2.trim();
    if (typeof a.phone === 'string') out.phone = a.phone.trim();
    return out;
  }

  async function placeOrder(user, { shippingAddress }) {
    const address = checkAddress(shippingAddress);
    const cart = cartOf(user.sub);
    if (cart.length === 0) throw bad('EMPTY_CART', 'Your cart is empty');
    const view = await viewCart(user.sub);
    const removed = view.items.find((l) => l.problem === 'REMOVED');
    if (removed) throw conflict('ITEM_UNAVAILABLE', 'An item in your cart is no longer sold. Remove it and try again.');
    const lines = [];
    for (const l of view.items) {
      const p = await products.getProduct(l.productId);
      lines.push({ id: uid(), productId: l.productId, variantId: l.variantId, name: l.name, variantLabel: l.variantLabel, price: l.price, qty: l.qty, sellerId: p.sellerId, status: 'pending' });
    }
    // All-or-nothing: the Product service rejects the whole reservation if anything is short.
    await products.reserve(lines.map((l) => ({ productId: l.productId, variantId: l.variantId, qty: l.qty })));
    const t = now().toISOString();
    const order = {
      id: uid(), number: `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      customerId: user.sub, items: lines, shippingAddress: address, ...summarize(lines),
      paymentStatus: 'unpaid', status: 'pending', createdAt: t, updatedAt: t, history: [{ at: t, status: 'pending', note: 'Order placed' }],
    };
    store.orders.set(order.id, order);
    clearCart(user.sub);
    return order;
  }

  const sortNew = (list) => list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const myOrders = async (userId) => sortNew([...store.orders.values()].filter((o) => o.customerId === userId));

  function sellerView(order, sellerId) {
    const mine = order.items.filter((i) => i.sellerId === sellerId);
    return { id: order.id, number: order.number, status: order.status, paymentStatus: order.paymentStatus, createdAt: order.createdAt,
      shippingAddress: order.shippingAddress, items: mine, sellerTotal: round2(mine.reduce((t, i) => t + i.price * i.qty, 0)) };
  }
  async function sellerOrders(sellerId) {
    return sortNew([...store.orders.values()].filter((o) => o.paymentStatus === 'paid' && o.items.some((i) => i.sellerId === sellerId))).map((o) => sellerView(o, sellerId));
  }
  const allOrders = async () => sortNew([...store.orders.values()]);

  async function getOrder(user, id) {
    const o = store.orders.get(id);
    if (!o) throw notFound('Order not found');
    const owner = o.customerId === user.sub;
    const seller = user.role === 'seller' && o.items.some((i) => i.sellerId === user.sub);
    if (!owner && !seller && !['admin', 'support'].includes(user.role)) throw notFound('Order not found');
    return seller && !owner ? sellerView(o, user.sub) : o;
  }

  async function cancelOrder(user, id) {
    const o = store.orders.get(id);
    if (!o || (o.customerId !== user.sub && user.role !== 'admin')) throw notFound('Order not found');
    const open = o.items.filter((i) => i.status === 'pending' || i.status === 'confirmed');
    if (open.length === 0) throw conflict('NOT_CANCELLABLE', 'This order has already shipped or been cancelled');
    if (o.items.some((i) => i.status === 'shipped' || i.status === 'delivered')) throw conflict('NOT_CANCELLABLE', 'Part of this order has shipped. Ask for a return instead.');
    await products.release(open.map((i) => ({ productId: i.productId, variantId: i.variantId, qty: i.qty })));
    for (const i of open) i.status = 'cancelled';
    if (o.paymentStatus === 'paid') o.refundStatus = 'requested';
    return touch(o, 'Cancelled by ' + (o.customerId === user.sub ? 'customer' : 'admin'));
  }

  // Seller moves their own items one step forward: confirmed -> shipped -> delivered.
  async function sellerUpdate(user, id, status) {
    const o = store.orders.get(id);
    if (!o) throw notFound('Order not found');
    const mine = o.items.filter((i) => i.sellerId === user.sub);
    if (mine.length === 0) throw notFound('Order not found');
    if (o.paymentStatus !== 'paid') throw conflict('NOT_PAID', 'Wait until the order is paid');
    if (!['shipped', 'delivered'].includes(status)) throw bad('INVALID_STATUS', 'Status must be shipped or delivered');
    const movable = mine.filter((i) => ITEM_STEPS[i.status] === status);
    if (movable.length === 0) throw conflict('INVALID_TRANSITION', `Your items cannot move to ${status} now`);
    for (const i of movable) i.status = status;
    return sellerView(touch(o, `Seller marked items ${status}`), user.sub);
  }

  // ---- called by the Payment service ----
  async function markPaid(id, paymentId) {
    const o = store.orders.get(id);
    if (!o) throw notFound('Order not found');
    if (o.paymentStatus === 'paid') return o; // safe to call twice (webhooks repeat)
    if (o.status === 'cancelled') throw conflict('ORDER_CANCELLED', 'Order was cancelled');
    o.paymentStatus = 'paid'; o.paymentId = paymentId || null;
    for (const i of o.items) if (i.status === 'pending') i.status = 'confirmed';
    return touch(o, 'Payment received');
  }
  async function markPaymentFailed(id) {
    const o = store.orders.get(id);
    if (!o) throw notFound('Order not found');
    if (o.paymentStatus !== 'paid') o.paymentStatus = 'failed';
    return touch(o, 'Payment failed');
  }
  async function markRefunded(id, refundId) {
    const o = store.orders.get(id);
    if (!o) throw notFound('Order not found');
    if (o.paymentStatus !== 'paid') throw conflict('NOT_PAID', 'Order was not paid');
    o.refundStatus = 'refunded'; o.refundId = refundId || null;
    return touch(o, 'Refund processed');
  }
  const getInternal = async (id) => { const o = store.orders.get(id); if (!o) throw notFound('Order not found'); return o; };

  // ---- settings ----
  const getSettings = () => ({ ...store.settings });
  function updateSettings(patch) {
    const rules = { taxPercent: [0, 50], shippingFlat: [0, 5000], freeShippingOver: [0, 1e7], commissionPercent: [0, 60], returnWindowDays: [0, 90] };
    const next = { ...store.settings };
    for (const [k, v] of Object.entries(patch || {})) {
      if (!rules[k]) throw bad('INVALID_SETTING', `Unknown setting ${k}`);
      if (typeof v !== 'number' || !Number.isFinite(v) || v < rules[k][0] || v > rules[k][1]) throw bad('INVALID_SETTING', `${k} must be between ${rules[k][0]} and ${rules[k][1]}`);
      next[k] = v;
    }
    store.settings = next;
    return getSettings();
  }

  return { viewCart, addToCart, setCartQty, removeCartItem, clearCart, placeOrder, myOrders, sellerOrders, allOrders, getOrder, cancelOrder, sellerUpdate,
    markPaid, markPaymentFailed, markRefunded, getInternal, getSettings, updateSettings, summarize };
}
module.exports = { createOrderService };
