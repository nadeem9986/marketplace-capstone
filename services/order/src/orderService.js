'use strict';
const crypto = require('node:crypto');
const { bad, forbidden, notFound, conflict } = require('./errors');

const round2 = (n) => Math.round(n * 100) / 100;
const MAX_QTY = 20;
const ITEM_STEPS = { confirmed: 'shipped', shipped: 'delivered' }; // what a seller can do next

function createOrderService({ store, products, now = () => new Date() }) {
  const uid = () => crypto.randomUUID();

  // Live order updates: a watcher is called with every recorded status change for one order.
  // A watcher that throws must not break the order, so each call is isolated.
  const watchers = new Map(); // orderId -> Set(fn)
  function watch(orderId, fn) {
    if (!watchers.has(orderId)) watchers.set(orderId, new Set());
    watchers.get(orderId).add(fn);
    return () => {
      const set = watchers.get(orderId);
      if (!set) return;
      set.delete(fn);
      if (set.size === 0) watchers.delete(orderId);
    };
  }
  function announce(order, reason) {
    const listeners = watchers.get(order.id);
    if (!listeners || listeners.size === 0) return;
    const event = { orderId: order.id, number: order.number, status: order.status, paymentStatus: order.paymentStatus,
      updatedAt: order.updatedAt, reason, history: order.history[order.history.length - 1] };
    for (const fn of [...listeners]) { try { fn(event); } catch { /* ignore a broken watcher */ } }
  }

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
    // Adding one too many is refused by addToCart, but typing the same number into the
    // quantity box was accepted: the cart then held a quantity that cannot be bought, and
    // the customer found out at Place order, after filling in the address. Same rule here.
    // A product that is no longer sold is left alone - the cart already marks that line.
    let available = null;
    try {
      const p = await products.getProduct(item.productId);
      available = item.variantId
        ? ((p.variants || []).find((v) => v.id === item.variantId)?.stock ?? 0)
        : p.stock;
    } catch (e) { if (e.status !== 404) throw e; }
    if (available !== null && qty > available) throw conflict('OUT_OF_STOCK', `Only ${available} left`);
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
    const active = order.items.filter((i) => i.status !== 'cancelled');
    if (active.length === 0) return 'cancelled';
    if (order.paymentStatus !== 'paid') return 'pending';
    const live = active.filter((i) => i.status !== 'returned');
    if (live.length === 0) return 'returned';
    if (live.every((i) => i.status === 'delivered')) return 'delivered';
    if (live.every((i) => i.status === 'delivered' || i.status === 'shipped')) return 'shipped';
    return 'confirmed';
  }
  function touch(order, note) {
    const before = order.status;
    const recorded = order.history.length;
    order.status = overallStatus(order);
    order.updatedAt = now().toISOString();
    if (order.status !== before || note) order.history.push({ at: order.updatedAt, status: order.status, note: note || '' });
    if (order.history.length !== recorded) announce(order, note || 'status');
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
    announce(order, 'placed');
    return order;
  }

  const sortNew = (list) => list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const myOrders = async (userId) => sortNew([...store.orders.values()].filter((o) => o.customerId === userId));

  // What the seller is paid for a line: only the copies that stayed. The seller report
  // already counts this way, and the same goods showing one number on the order and a
  // smaller one in the report is worse than either number on its own. The lines above
  // still carry what was ordered, so a return reads as a return.
  const keptValue = (i) => (i.status === 'cancelled' ? 0 : i.price * (i.qty - (i.returnedQty || 0)));

  function sellerView(order, sellerId) {
    const mine = order.items.filter((i) => i.sellerId === sellerId);
    // The refund state travels with the seller's copy of the order. Without it the seller's
    // ship button was refused with "this order was refunded in full" and nothing on their
    // screen said why.
    return { id: order.id, number: order.number, status: order.status, paymentStatus: order.paymentStatus, createdAt: order.createdAt,
      refundStatus: order.refundStatus || null, refundedAmount: order.refundedAmount || 0,
      shippingAddress: order.shippingAddress, items: mine, sellerTotal: round2(mine.reduce((t, i) => t + keptValue(i), 0)) };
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
    // The money already went back in full (a cancelled order, or an admin refund). Shipping
    // now would send the goods to a customer who has been refunded, so the seller is stopped
    // here instead of finding out afterwards.
    if (o.refundStatus === 'refunded') throw conflict('REFUNDED', 'This order was refunded in full, so there is nothing to ship.');
    // A cancelled order can still be paid after the fact (the customer was in the payment
    // window). Those items are cancelled and their money is going back, so nothing ships.
    if (o.status === 'cancelled') throw conflict('ORDER_CANCELLED', 'This order was cancelled, so there is nothing to ship.');
    if (!['shipped', 'delivered'].includes(status)) throw bad('INVALID_STATUS', 'Status must be shipped or delivered');
    const movable = mine.filter((i) => ITEM_STEPS[i.status] === status);
    if (movable.length === 0) throw conflict('INVALID_TRANSITION', `Your items cannot move to ${status} now`);
    for (const i of movable) { i.status = status; if (status === 'delivered') i.deliveredAt = now().toISOString(); }
    return sellerView(touch(o, `Seller marked items ${status}`), user.sub);
  }

  // ---- called by the Payment service ----
  async function markPaid(id, paymentId) {
    const o = store.orders.get(id);
    if (!o) throw notFound('Order not found');
    if (o.paymentStatus === 'paid') return o; // safe to call twice (webhooks repeat)
    // An order can be cancelled while the customer is still in the payment window, and the
    // money leaves their account anyway. Refusing the payment here lost it: the payment
    // service could not record a capture, so nothing anywhere showed that this customer had
    // paid for an order that no longer exists. The payment is recorded and the order asks for
    // the money back.
    const cancelled = o.status === 'cancelled';
    o.paymentStatus = 'paid'; o.paymentId = paymentId || null;
    if (cancelled) {
      o.refundStatus = 'requested';
      return touch(o, 'Payment received after the order was cancelled: refund due');
    }
    for (const i of o.items) if (i.status === 'pending') i.status = 'confirmed';
    return touch(o, 'Payment received');
  }
  async function markPaymentFailed(id) {
    const o = store.orders.get(id);
    if (!o) throw notFound('Order not found');
    if (o.paymentStatus !== 'paid') o.paymentStatus = 'failed';
    return touch(o, 'Payment failed');
  }
  async function markRefunded(id, refundId, amount) {
    const o = store.orders.get(id);
    if (!o) throw notFound('Order not found');
    if (o.paymentStatus !== 'paid') throw conflict('NOT_PAID', 'Order was not paid');
    // A refund larger than what is left on the order would record more money going back
    // than the customer ever paid: two refunds of 100 and 5000 on a 404 order recorded
    // 5100 and called it refunded. The amount is capped at the balance actually left.
    const remaining = round2(o.total - (o.refundedAmount || 0));
    const asked = Number.isFinite(amount) ? amount : remaining;
    o.refundedAmount = round2((o.refundedAmount || 0) + Math.max(0, Math.min(asked, remaining)));
    // "Refunded" is about the goods, not about the shipping: once every unit has come back the
    // order is refunded even though the shipping charge stays with the shop. Saying "partially
    // refunded" then reads like a mistake.
    const everyUnitBack = o.items.length > 0 && o.items.every((i) => i.status === 'returned' || (i.returnedQty || 0) >= i.qty);
    o.refundStatus = everyUnitBack || o.refundedAmount >= o.total ? 'refunded' : 'partial'; o.refundId = refundId || null;
    return touch(o, 'Refund processed');
  }
  const getInternal = async (id) => { const o = store.orders.get(id); if (!o) throw notFound('Order not found'); return o; };


  // ---- returns (brief: Use Case 5) ----
  // customer asks -> seller reviews -> admin approves -> Payment service refunds -> items become "returned".
  const returnsList = () => [...store.returns.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const retNumber = () => `RET-${String(store.returns.size + 1).padStart(4, '0')}`;

  function findItems(o, ids) { return ids.map((id) => o.items.find((i) => i.id === id)); }

  async function requestReturn(user, orderId, body) {
    const o = store.orders.get(orderId);
    if (!o || o.customerId !== user.sub) throw notFound('Order not found');
    // Two accepted shapes: itemIds (return the whole line) or items: [{ itemId, qty }] (return part of a line).
    let asked = [];
    if (Array.isArray(body.items) && body.items.length) {
      asked = body.items.map((x) => ({ itemId: String((x && x.itemId) || ''), qty: x && x.qty === undefined ? null : Number(x.qty) }));
    } else if (Array.isArray(body.itemIds)) {
      asked = [...new Set(body.itemIds.map(String))].map((itemId) => ({ itemId, qty: null }));
    }
    if (asked.length === 0) throw bad('ITEMS_REQUIRED', 'Choose at least one item to return');
    const seen = new Set();
    for (const a of asked) {
      if (seen.has(a.itemId)) throw bad('DUPLICATE_ITEM', 'List each item once');
      seen.add(a.itemId);
    }
    const reason = String(body.reason || '').trim().slice(0, 500);
    if (reason.length < 5) throw bad('REASON_REQUIRED', 'Please explain why you are returning this (at least 5 letters)');
    const images = (Array.isArray(body.images) ? body.images : []).map(String).map((u) => u.trim()).filter(Boolean);
    if (images.length > 3 || images.some((u) => !/^https?:\/\/\S{3,500}$/.test(u))) throw bad('INVALID_IMAGES', 'Add up to 3 image links starting with http:// or https://');
    const lines = asked.map((a) => {
      const item = o.items.find((i) => i.id === a.itemId);
      if (!item) throw bad('INVALID_ITEM', 'One of these items is not in this order');
      const left = item.qty - (item.returnedQty || 0);
      const qty = a.qty === null ? left : a.qty;
      if (!Number.isInteger(qty) || qty < 1) throw bad('INVALID_QUANTITY', 'Choose how many you are sending back');
      if (qty > left) throw bad('TOO_MANY', `Only ${left} of ${item.name} can be returned`);
      return { item, qty };
    });
    const windowMs = store.settings.returnWindowDays * 86400000;
    for (const { item } of lines) {
      if (item.status !== 'delivered') throw conflict('NOT_DELIVERED', `${item.name} can be returned only after it is delivered`);
      if (item.returnId) throw conflict('ALREADY_REQUESTED', `A return was already requested for ${item.name}`);
      if (item.qty - (item.returnedQty || 0) < 1) throw conflict('ALREADY_RETURNED', `${item.name} has already been returned`);
      const since = new Date(item.deliveredAt || o.updatedAt).getTime();
      if (now().getTime() - since > windowMs) throw conflict('WINDOW_CLOSED', `The ${store.settings.returnWindowDays}-day return window for ${item.name} has passed`);
    }
    const t = now().toISOString();
    const ret = { id: uid(), number: retNumber(), orderId: o.id, orderNumber: o.number, customerId: o.customerId,
      sellerIds: [...new Set(lines.map((l) => l.item.sellerId))],
      items: lines.map(({ item, qty }) => ({ itemId: item.id, productId: item.productId, variantId: item.variantId, name: item.name, qty, price: item.price })),
      // The tax on those lines comes back with them: a returned sale reverses its own tax, and a
      // customer who sends goods back should not pay tax on goods they no longer have.
      amount: (() => {
        const goods = round2(lines.reduce((x, l) => x + l.item.price * l.qty, 0));
        // The tax that comes back is the tax that was charged on these lines, not the rate the
        // shop is asking today: an order paid at 18% keeps its 18% when the rate later moves to
        // 5%, and the customer is not handed back less than they paid. The order page already
        // shows the figure this way, so the promise and the refund now agree.
        const charged = o.subtotal > 0 ? o.tax / o.subtotal : 0;
        return round2(goods + goods * charged);
      })(),
      goodsAmount: round2(lines.reduce((x, l) => x + l.item.price * l.qty, 0)),
      reason, images, status: 'requested', sellerNote: '', adminNote: '',
      // One return can hold items from more than one seller, and each of them has to agree
      // before any money goes back. This is who has decided so far.
      sellerDecisions: {},
      createdAt: t, updatedAt: t, history: [{ at: t, status: 'requested', note: 'Customer asked to return' }] };
    for (const { item } of lines) item.returnId = ret.id;
    store.returns.set(ret.id, ret);
    return ret;
  }
  function stamp(ret, status, note) {
    ret.status = status; ret.updatedAt = now().toISOString();
    ret.history.push({ at: ret.updatedAt, status, note: note || '' });
    return ret;
  }
  const getReturnFor = (user, id) => {
    const r = store.returns.get(id);
    const ok = r && (r.customerId === user.sub || r.sellerIds.includes(user.sub) || ['admin', 'support'].includes(user.role));
    if (!ok) throw notFound('Return not found');
    return r;
  };
  const myReturns = async (user) => returnsList().filter((r) => (user.role === 'seller' ? r.sellerIds.includes(user.sub) : r.customerId === user.sub));
  const allReturns = async () => returnsList();

  // Returns written before each seller's own decision was kept: whatever the status says is
  // what every seller in it was taken to have said.
  function decisionsOf(r) {
    if (!r.sellerDecisions) {
      r.sellerDecisions = {};
      if (r.status !== 'requested') {
        for (const s of r.sellerIds) r.sellerDecisions[s] = r.status === 'seller_rejected' ? 'reject' : 'approve';
      }
    }
    return r.sellerDecisions;
  }
  async function sellerDecide(user, id, { decision, note }) {
    const r = store.returns.get(id);
    if (!r || !r.sellerIds.includes(user.sub)) throw notFound('Return not found');
    // A return that already went to the admin is closed to sellers, but one that is waiting
    // on another seller is not: each seller in it gets their own say.
    if (!['requested', 'seller_approved', 'seller_rejected'].includes(r.status)) throw conflict('ALREADY_REVIEWED', 'This return was already decided');
    const decisions = decisionsOf(r);
    if (decisions[user.sub]) throw conflict('ALREADY_REVIEWED', 'You already reviewed this return');
    if (!['approve', 'reject'].includes(decision)) throw bad('INVALID_DECISION', 'decision must be approve or reject');
    decisions[user.sub] = decision;
    r.sellerNote = String(note || '').slice(0, 300);
    // Every seller in the return has to agree before it reaches the admin: one seller's yes
    // used to send the whole return on, and the other seller's goods were refunded without
    // them ever seeing it. One refusal holds it, as it did for a single seller.
    const refused = r.sellerIds.some((s) => decisions[s] === 'reject');
    const waiting = r.sellerIds.filter((s) => !decisions[s]).length;
    const status = refused ? 'seller_rejected' : waiting === 0 ? 'seller_approved' : 'requested';
    const said = `Seller ${decision === 'approve' ? 'agreed' : 'refused'}${r.sellerNote ? ': ' + r.sellerNote : ''}`;
    return stamp(r, status, waiting && !refused ? `${said} (waiting for ${waiting} more seller${waiting > 1 ? 's' : ''})` : said);
  }
  async function adminDecide(user, id, { decision, note }) {
    const r = store.returns.get(id);
    if (!r) throw notFound('Return not found');
    if (!['seller_approved', 'seller_rejected'].includes(r.status)) throw conflict('NOT_READY', r.status === 'requested' ? 'The seller has not reviewed this yet' : 'This return was already decided');
    if (!['approve', 'reject'].includes(decision)) throw bad('INVALID_DECISION', 'decision must be approve or reject');
    r.adminNote = String(note || '').slice(0, 300);
    if (decision === 'reject') {
      const o = store.orders.get(r.orderId);
      for (const i of findItems(o, r.items.map((x) => x.itemId))) if (i) i.returnId = null;
      return stamp(r, 'rejected', `Admin rejected${r.adminNote ? ': ' + r.adminNote : ''}`);
    }
    return stamp(r, 'approved', `Admin approved. Refund of ${r.amount} is next${r.adminNote ? ' (' + r.adminNote + ')' : ''}`);
  }
  // Called by the Payment service after the money went back.
  async function returnRefunded(id, refundId, amount) {
    const r = store.returns.get(id);
    if (!r) throw notFound('Return not found');
    if (r.status === 'refunded') return r;
    if (r.status !== 'approved') throw conflict('NOT_APPROVED', 'Return is not approved');
    const o = store.orders.get(r.orderId);
    await products.release(r.items.map((i) => ({ productId: i.productId, variantId: i.variantId, qty: i.qty })));
    for (const ri of r.items) {
      const it = o.items.find((x) => x.id === ri.itemId);
      if (!it) continue;
      it.returnedQty = (it.returnedQty || 0) + ri.qty;
      it.returnId = null;
      if (it.returnedQty >= it.qty) it.status = 'returned';
    }
    r.refundId = refundId || null;
    stamp(r, 'refunded', `Refunded ${r.amount}`);
    await markRefunded(o.id, refundId, Number.isFinite(amount) ? amount : r.amount);
    return r;
  }
  const getReturnInternal = async (id) => { const r = store.returns.get(id); if (!r) throw notFound('Return not found'); return r; };
  // Did this person buy this product and keep it? Used for the verified-review badge.
  // An item with a return in flight still reads "delivered" until the money goes back, so the
  // returnId is checked too: the customer asked to send it back, so calling them a verified
  // owner of it would be a lie for as long as the return takes. A refused return clears the
  // returnId, and the badge comes back.
  const hasPurchased = (userId, productId) => [...store.orders.values()].some((o) => o.customerId === userId && o.paymentStatus === 'paid' && o.items.some((i) => i.productId === productId && !['cancelled', 'returned'].includes(i.status) && !i.returnId));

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
    markPaid, markPaymentFailed, markRefunded, getInternal, watch,
    requestReturn, getReturnFor, myReturns, allReturns, sellerDecide, adminDecide, returnRefunded, getReturnInternal, hasPurchased, getSettings, updateSettings, summarize };
}
module.exports = { createOrderService };
