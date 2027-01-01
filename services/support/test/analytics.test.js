'use strict';
const test = require('node:test');
const assert = require('node:assert');
const a = require('../src/analytics');

const NOW = new Date('2026-12-07T10:00:00Z');
const line = (o) => ({ productId: 'p1', name: 'Pan', price: 300, qty: 1, sellerId: 's1', status: 'delivered', ...o });
const order = (o) => ({ id: 'o', customerId: 'c1', status: 'delivered', paymentStatus: 'paid', createdAt: '2026-12-06T08:00:00Z', total: 300, items: [line()], ...o });
const ORDERS = [
  order({ id: '1', total: 600, items: [line({ qty: 2 })] }),
  order({ id: '2', createdAt: '2026-12-07T01:00:00Z', total: 800, status: 'confirmed', items: [line({ productId: 'p2', name: 'Shirt', price: 500, sellerId: 's2', status: 'confirmed' }), line({ productId: 'p1', status: 'confirmed' })] }),
  order({ id: '3', paymentStatus: 'unpaid', status: 'pending', total: 999, items: [line({ status: 'pending' })] }),
  order({ id: '4', status: 'cancelled', refundStatus: 'refunded', total: 300, items: [line({ status: 'cancelled' })] }),
];

test('sales: revenue counts paid, not refunded orders only; days are filled in', () => {
  const s = a.salesReport(ORDERS, { now: NOW });
  assert.strictEqual(s.totalRevenue, 1400);
  assert.strictEqual(s.paidOrders, 2);
  assert.strictEqual(s.averageOrderValue, 700);
  assert.strictEqual(s.byDay.length, 30);
  assert.deepStrictEqual(s.byDay.at(-1), { date: '2026-12-07', revenue: 800, orders: 1 });
  assert.deepStrictEqual(s.byDay.at(-2), { date: '2026-12-06', revenue: 600, orders: 1 });
});

test('orders: status counts and fulfillment rate', () => {
  const r = a.orderReport(ORDERS);
  assert.strictEqual(r.total, 4);
  assert.strictEqual(r.byStatus.cancelled, 1);
  assert.strictEqual(r.unpaid, 1);
  assert.strictEqual(r.fulfillmentRate, 33.33); // 1 delivered of 3 live paid lines
});

test('empty data gives zeros, not errors', () => {
  assert.strictEqual(a.salesReport([], { now: NOW }).averageOrderValue, 0);
  assert.strictEqual(a.orderReport([]).fulfillmentRate, 0);
  assert.deepStrictEqual(a.sellerReport([]), []);
});

test('sellers are ranked by revenue', () => {
  const s = a.sellerReport(ORDERS);
  assert.deepStrictEqual(s.map((x) => [x.sellerId, x.revenue, x.units]), [['s1', 900, 3], ['s2', 500, 1]]);
});

test('products: top sellers, low stock, category performance', () => {
  const p = a.productReport(ORDERS, [{ id: 'p1', name: 'Pan', categoryId: 'k', stock: 2, sellerId: 's1' }, { id: 'p2', name: 'Shirt', categoryId: 'k', stock: 40, sellerId: 's2' }], [{ id: 'k', name: 'Kitchen' }]);
  assert.strictEqual(p.topProducts[0].productId, 'p1');
  assert.strictEqual(p.topProducts[0].units, 3);
  assert.deepStrictEqual(p.lowStock.map((x) => x.id), ['p1']);
  assert.deepStrictEqual(p.byCategory, [{ category: 'Kitchen', units: 4, revenue: 1400 }]);
});

test('customers: registrations per day and most active buyers', () => {
  const c = a.customerReport(ORDERS, [{ id: 'c1', name: 'Asha', role: 'customer', createdAt: '2026-12-07T05:00:00Z' }, { id: 's1', role: 'seller', status: 'pending_approval', createdAt: '2026-11-01T00:00:00Z' }], { now: NOW });
  assert.strictEqual(c.registrationsByDay.at(-1).registrations, 1);
  assert.strictEqual(c.pendingSellers, 1);
  assert.deepStrictEqual(c.mostActive[0], { customerId: 'c1', name: 'Asha', orders: 2, spent: 1400 });
});

test('seller dashboard shows only that seller, valued by their own lines', () => {
  const d = a.sellerDashboard(ORDERS, 's2', { now: NOW });
  assert.strictEqual(d.summary.revenue, 500);
  assert.strictEqual(d.sales.totalRevenue, 500);
  assert.strictEqual(d.topProducts[0].name, 'Shirt');
});

test('full report adds the platform commission', () => {
  const r = a.fullReport({ orders: ORDERS, users: [], products: [], categories: [], settings: { commissionPercent: 10 }, now: NOW });
  assert.strictEqual(r.sales.platformCommission, 140);
});

test('returns: returned lines drop out and partial refunds reduce revenue', () => {
  const orders = [order({ id: 'r1', total: 900, refundedAmount: 300, refundStatus: 'partial', items: [line({ price: 300, qty: 1, status: 'returned' }), line({ productId: 'p2', price: 600, sellerId: 's2' })] })];
  const s = a.salesReport(orders, { now: NOW });
  assert.strictEqual(s.totalRevenue, 600);
  assert.strictEqual(s.byDay.at(-2).revenue, 600);
  const seller1 = a.sellerDashboard(orders, 's1', { now: NOW });
  assert.strictEqual(seller1.sales.totalRevenue, 0);
  const seller2 = a.sellerDashboard(orders, 's2', { now: NOW });
  assert.strictEqual(seller2.sales.totalRevenue, 600);
});

test('a partly returned line counts only the copies that stayed', () => {
  // One order: two pans at 300, one of them sent back and refunded. The shop's revenue is
  // 300, so the seller's table and the product table have to say 300 and one unit too.
  const partly = [order({ id: 'r1', total: 600, refundStatus: 'partial', refundedAmount: 300, items: [line({ qty: 2, returnedQty: 1 })] })];
  assert.strictEqual(a.salesReport(partly, { now: NOW }).totalRevenue, 300);
  const seller = a.sellerReport(partly)[0];
  assert.strictEqual(seller.revenue, 300);
  assert.strictEqual(seller.units, 1);
  const product = a.productReport(partly, [{ id: 'p1', name: 'Pan', categoryId: 'k', stock: 9, sellerId: 's1' }], [{ id: 'k', name: 'Kitchen' }]);
  assert.strictEqual(product.topProducts[0].revenue, 300);
  assert.strictEqual(product.topProducts[0].units, 1);
});

test('a line whose copies all came back is not sold at all', () => {
  const all = [order({ id: 'r2', total: 300, refundStatus: 'refunded', refundedAmount: 300, items: [line({ qty: 1, returnedQty: 1 })] })];
  assert.deepStrictEqual(a.sellerReport(all), []);
  assert.deepStrictEqual(a.productReport(all, [], []).topProducts, []);
});

test('sales: a late-evening order lands on the shop day it was placed', () => {
  const a = require('../src/analytics');
  // 00:30 on 8 Dec in Bengaluru is 19:00 on 7 Dec in UTC. A UTC bucket put that order in
  // yesterday's column, so the day it was actually placed read short.
  const late = order({ id: 'late', createdAt: '2026-12-07T19:00:00Z', total: 500 });
  const now = new Date('2026-12-08T06:00:00Z'); // 11:30 IST on 8 Dec
  const s = a.salesReport([late], { days: 3, now });
  assert.deepStrictEqual(s.byDay.at(-1), { date: '2026-12-08', revenue: 500, orders: 1 });
  assert.deepStrictEqual(s.byDay.at(-2), { date: '2026-12-07', revenue: 0, orders: 0 });
});

test('a seller dashboard counts the copies that stayed, in the chart as well as the total', () => {
  // Three sold at 100, one came back. The summary and the product table already counted two;
  // the daily chart counted three, so the two figures on the same screen disagreed.
  const part = order({ id: 'p', createdAt: '2026-12-07T04:00:00Z', total: 300, items: [line({ price: 100, qty: 3, returnedQty: 1 })] });
  const d = a.sellerDashboard([part], 's1', { now: NOW });
  assert.strictEqual(d.summary.revenue, 200);
  assert.strictEqual(d.topProducts[0].units, 2);
  const charted = d.sales.byDay.reduce((t, r) => t + r.revenue, 0);
  assert.strictEqual(charted, 200, 'the chart adds up to what the summary says');
});
