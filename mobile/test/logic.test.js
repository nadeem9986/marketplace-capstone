'use strict';
const test = require('node:test');
const assert = require('node:assert');
const l = require('../src/logic');

test('money formats rupees with two decimals', () => {
  assert.strictEqual(l.money(1299), 'Rs 1,299.00');
  assert.strictEqual(l.money(0.5), 'Rs 0.50');
  assert.strictEqual(l.money(undefined), 'Rs 0.00');
});

test('cart helpers', () => {
  const items = [{ price: 300, qty: 2 }, { price: 99.99, qty: 3, problem: 'LOW_STOCK' }];
  assert.strictEqual(l.cartCount(items), 5);
  assert.strictEqual(l.lineTotal(items[1]), 299.97);
  assert.strictEqual(l.cartHasProblem(items), true);
  assert.strictEqual(l.cartHasProblem([items[0]]), false);
});

test('only delivered items can be returned', () => {
  const o = { items: [{ id: 'a', status: 'delivered' }, { id: 'b', status: 'returned' }, { id: 'c', status: 'shipped' }] };
  assert.deepStrictEqual(l.returnableItems(o).map((i) => i.id), ['a']);
  assert.deepStrictEqual(l.returnableItems(null), []);
});

test('address and register validation', () => {
  assert.deepStrictEqual(Object.keys(l.validateAddress({})).sort(), ['city', 'line1', 'pincode', 'state']);
  assert.deepStrictEqual(l.validateAddress({ line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' }), {});
  assert.ok(l.validateAddress({ line1: 'x', city: 'x', state: 'x', pincode: '5600' }).pincode);
  assert.deepStrictEqual(Object.keys(l.validateRegister({ name: 'A', email: 'nope', password: 'short' })).sort(), ['email', 'name', 'password']);
  assert.deepStrictEqual(l.validateRegister({ name: 'Asha', email: 'a@b.co', password: 'longenough1' }), {});
});

test('chat url uses ws and encodes the token', () => {
  assert.strictEqual(l.chatUrl('http://192.168.1.20:8080/', 'a b'), 'ws://192.168.1.20:8080/api/support/ws?token=a%20b');
  assert.strictEqual(l.chatUrl('https://shop.example', 't'), 'wss://shop.example/api/support/ws?token=t');
});

test('live and fetched messages are not shown twice', () => {
  const a = [{ id: '1' }];
  assert.strictEqual(l.mergeMessage(a, { id: '1' }).length, 1);
  assert.strictEqual(l.mergeMessage(a, { id: '2' }).length, 2);
});
