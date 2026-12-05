'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { hashPassword, verifyPassword } = require('../src/password');
const { signToken, verifyToken } = require('../src/jwt');

test('password: right one verifies, wrong one does not, hash is salted', () => {
  const a = hashPassword('Secret@123');
  const b = hashPassword('Secret@123');
  assert.notStrictEqual(a, b);
  assert.ok(!a.includes('Secret@123'));
  assert.ok(verifyPassword('Secret@123', a));
  assert.ok(!verifyPassword('secret@123', a));
});

test('jwt: valid token round-trips', () => {
  const t = signToken({ sub: 'u1', role: 'customer' }, 'k'.repeat(20));
  const p = verifyToken(t, 'k'.repeat(20));
  assert.strictEqual(p.sub, 'u1');
  assert.strictEqual(p.role, 'customer');
});

test('jwt: wrong secret, tampered payload, expired and garbage are rejected', () => {
  const secret = 'k'.repeat(20);
  const t = signToken({ sub: 'u1', role: 'customer' }, secret);
  assert.strictEqual(verifyToken(t, 'x'.repeat(20)), null);
  const [h, , s] = t.split('.');
  const evil = Buffer.from(JSON.stringify({ sub: 'u1', role: 'admin', exp: 9999999999 })).toString('base64url');
  assert.strictEqual(verifyToken(`${h}.${evil}.${s}`, secret), null);
  assert.strictEqual(verifyToken(signToken({ sub: 'u1' }, secret, -10), secret), null);
  assert.strictEqual(verifyToken('abc', secret), null);
  assert.strictEqual(verifyToken(undefined, secret), null);
});
