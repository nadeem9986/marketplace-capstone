'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./helpers');

test('anyone can list categories; only admin can create, rename, delete', async () => {
  const { call, tokens, close } = await startApp();
  assert.strictEqual((await call('GET', '/categories')).status, 200);
  assert.strictEqual((await call('POST', '/categories', { body: { name: 'Men' } })).status, 401);
  assert.strictEqual((await call('POST', '/categories', { token: tokens.seller, body: { name: 'Men' } })).status, 403);
  const made = await call('POST', '/categories', { token: tokens.admin, body: { name: 'Fashion' } });
  assert.strictEqual(made.status, 201);
  const id = made.body.category.id;
  const renamed = await call('PUT', `/categories/${id}`, { token: tokens.admin, body: { name: 'Fashion & Style' } });
  assert.strictEqual(renamed.body.category.name, 'Fashion & Style');
  assert.strictEqual((await call('DELETE', `/categories/${id}`, { token: tokens.customer })).status, 403);
  assert.strictEqual((await call('DELETE', `/categories/${id}`, { token: tokens.admin })).status, 204);
  assert.strictEqual((await call('DELETE', `/categories/${id}`, { token: tokens.admin })).status, 404);
  close();
});

test('subcategories: parent must exist, duplicates blocked, no cycles, delete needs empty', async () => {
  const { call, tokens, makeCategory, makeProduct, close } = await startApp();
  const fashion = await makeCategory('Fashion');
  const men = await makeCategory('Men', fashion.id);
  assert.strictEqual((await call('POST', '/categories', { token: tokens.admin, body: { name: 'X1', parentId: 'nope' } })).body.error.code, 'INVALID_PARENT');
  assert.strictEqual((await call('POST', '/categories', { token: tokens.admin, body: { name: 'men', parentId: fashion.id } })).status, 409);
  assert.strictEqual((await call('POST', '/categories', { token: tokens.admin, body: { name: 'A' } })).status, 400);
  assert.strictEqual((await call('PUT', `/categories/${fashion.id}`, { token: tokens.admin, body: { parentId: men.id } })).body.error.code, 'INVALID_PARENT');
  assert.strictEqual((await call('DELETE', `/categories/${fashion.id}`, { token: tokens.admin })).body.error.code, 'CATEGORY_NOT_EMPTY');
  await makeProduct(tokens.seller, men.id);
  assert.strictEqual((await call('DELETE', `/categories/${men.id}`, { token: tokens.admin })).body.error.code, 'CATEGORY_NOT_EMPTY');
  close();
});
