'use strict';
// Business numbers. Pure functions: orders, users and products go in, a report comes out.
// "Revenue" counts only orders that are paid and not fully refunded; cancelled and returned items are left out, and partial refunds are subtracted.
const round2 = (n) => Math.round(n * 100) / 100;
// The shop's day, not UTC's. Timestamps are stored in UTC, so an order placed at 00:30 in
// Bengaluru is 19:00 the previous day in UTC, and a UTC bucket put it in yesterday's revenue
// while today's column was short. IST is +330 minutes.
const SHOP_TZ_MINUTES = 330;
const day = (iso, offsetMinutes = SHOP_TZ_MINUTES) =>
  new Date(new Date(iso).getTime() + offsetMinutes * 60000).toISOString().slice(0, 10);

function liveLines(order) { return order.items.filter((i) => i.status !== 'cancelled' && i.status !== 'returned'); }
// What the shop really kept: the order total minus money already refunded (partial refunds for returns).
const net = (o) => Math.max(0, round2(o.total - (o.refundedAmount || 0)));
function countsAsSale(order) { return order.paymentStatus === 'paid' && order.refundStatus !== 'refunded'; }

function lastDays(n, now, offsetMinutes = SHOP_TZ_MINUTES) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(day(new Date(now.getTime() - i * 86400000).toISOString(), offsetMinutes));
  return out;
}

function salesReport(orders, { days = 30, now = new Date(), tzOffsetMinutes = SHOP_TZ_MINUTES } = {}) {
  const sales = orders.filter(countsAsSale);
  const byDayMap = new Map(lastDays(days, now, tzOffsetMinutes).map((d) => [d, { date: d, revenue: 0, orders: 0 }]));
  for (const o of sales) { const row = byDayMap.get(day(o.createdAt, tzOffsetMinutes)); if (row) { row.revenue = round2(row.revenue + net(o)); row.orders += 1; } }
  const revenue = round2(sales.reduce((t, o) => t + net(o), 0));
  return { totalRevenue: revenue, paidOrders: sales.length, averageOrderValue: sales.length ? round2(revenue / sales.length) : 0, byDay: [...byDayMap.values()] };
}

function orderReport(orders) {
  const statuses = { pending: 0, confirmed: 0, shipped: 0, delivered: 0, cancelled: 0 };
  for (const o of orders) statuses[o.status] = (statuses[o.status] || 0) + 1;
  const items = orders.filter(countsAsSale).flatMap(liveLines);
  const delivered = items.filter((i) => i.status === 'delivered').length;
  const unpaid = orders.filter((o) => o.paymentStatus !== 'paid').length;
  return { total: orders.length, byStatus: statuses, unpaid, fulfillmentRate: items.length ? round2((delivered / items.length) * 100) : 0 };
}

function sellerReport(orders, sellerId) {
  const m = new Map();
  for (const o of orders.filter(countsAsSale)) {
    const seen = new Set();
    for (const i of liveLines(o)) {
      if (sellerId && i.sellerId !== sellerId) continue;
      // A line that came back in part only earned the copies that stayed. Counting the
      // whole line made the seller's revenue larger than the shop's own net revenue for
      // the same order, which is the number the seller is paid on.
      const kept = i.qty - (i.returnedQty || 0);
      if (kept < 1) continue;
      const s = m.get(i.sellerId) || { sellerId: i.sellerId, revenue: 0, units: 0, orders: 0, delivered: 0, items: 0 };
      s.revenue = round2(s.revenue + i.price * kept); s.units += kept; s.items += 1; if (i.status === 'delivered') s.delivered += 1;
      if (!seen.has(i.sellerId)) { s.orders += 1; seen.add(i.sellerId); }
      m.set(i.sellerId, s);
    }
  }
  return [...m.values()].map(({ items, ...s }) => ({ ...s, fulfillmentRate: items ? round2((s.delivered / items) * 100) : 0 })).sort((a, b) => b.revenue - a.revenue);
}

function productReport(orders, products, categories = [], { lowStockAt = 5 } = {}) {
  const sold = new Map();
  for (const o of orders.filter(countsAsSale)) {
    for (const i of liveLines(o)) {
      // Same rule as the seller table: only the copies that stayed were sold.
      const kept = i.qty - (i.returnedQty || 0);
      if (kept < 1) continue;
      const s = sold.get(i.productId) || { productId: i.productId, name: i.name, units: 0, revenue: 0 };
      s.units += kept; s.revenue = round2(s.revenue + i.price * kept); sold.set(i.productId, s);
    }
  }
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const byProduct = new Map(products.map((p) => [p.id, p]));
  const cat = new Map();
  for (const s of sold.values()) {
    const p = byProduct.get(s.productId);
    const name = (p && catName.get(p.categoryId)) || 'Other';
    const c = cat.get(name) || { category: name, units: 0, revenue: 0 };
    c.units += s.units; c.revenue = round2(c.revenue + s.revenue); cat.set(name, c);
  }
  return {
    topProducts: [...sold.values()].sort((a, b) => b.units - a.units || b.revenue - a.revenue).slice(0, 10),
    lowStock: products.filter((p) => typeof p.stock === 'number' && p.stock <= lowStockAt).map((p) => ({ id: p.id, name: p.name, stock: p.stock, sellerId: p.sellerId })).sort((a, b) => a.stock - b.stock),
    byCategory: [...cat.values()].sort((a, b) => b.revenue - a.revenue),
  };
}

function customerReport(orders, users, { days = 30, now = new Date() } = {}) {
  const reg = new Map(lastDays(days, now).map((d) => [d, { date: d, registrations: 0 }]));
  for (const u of users) { const r = reg.get(day(u.createdAt || '')); if (r) r.registrations += 1; }
  const name = new Map(users.map((u) => [u.id, u.name || u.email]));
  const per = new Map();
  for (const o of orders.filter(countsAsSale)) {
    const c = per.get(o.customerId) || { customerId: o.customerId, name: name.get(o.customerId) || 'Unknown', orders: 0, spent: 0 };
    c.orders += 1; c.spent = round2(c.spent + net(o)); per.set(o.customerId, c);
  }
  const roles = { customer: 0, seller: 0, admin: 0, support: 0 };
  for (const u of users) roles[u.role] = (roles[u.role] || 0) + 1;
  return { totalUsers: users.length, byRole: roles, pendingSellers: users.filter((u) => u.role === 'seller' && u.status === 'pending_approval').length, registrationsByDay: [...reg.values()], mostActive: [...per.values()].sort((a, b) => b.orders - a.orders || b.spent - a.spent).slice(0, 5) };
}

// One seller's own view: only their lines count, and revenue is the lines' value (not the whole order).
function sellerDashboard(orders, sellerId, { now = new Date() } = {}) {
  const mine = orders.map((o) => ({ ...o, items: o.items.filter((i) => i.sellerId === sellerId) })).filter((o) => o.items.length)
    // The seller's own figure for the order: the copies that stayed, the same rule the summary
    // and the product table use. Counting a returned copy here made the daily chart disagree
    // with the revenue above it.
    .map((o) => ({ ...o, refundedAmount: 0, total: round2(liveLines(o).reduce((t, i) => t + i.price * (i.qty - (i.returnedQty || 0)), 0)) }));
  return {
    summary: sellerReport(orders, sellerId)[0] || { sellerId, revenue: 0, units: 0, orders: 0, delivered: 0, fulfillmentRate: 0 },
    sales: salesReport(mine, { now }),
    topProducts: productReport(mine, []).topProducts,
  };
}

function fullReport({ orders, users, products, categories, settings, now = new Date() }) {
  const sales = salesReport(orders, { now });
  const rate = settings && Number.isFinite(settings.commissionPercent) ? settings.commissionPercent : 0;
  return {
    generatedAt: now.toISOString(),
    sales: { ...sales, commissionPercent: rate, platformCommission: round2((sales.totalRevenue * rate) / 100) },
    orders: orderReport(orders),
    sellers: sellerReport(orders),
    products: productReport(orders, products, categories),
    customers: customerReport(orders, users, { now }),
  };
}
module.exports = { sellerDashboard, salesReport, orderReport, sellerReport, productReport, customerReport, fullReport };
