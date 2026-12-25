'use strict';
// Uploading a picture from disk instead of pasting a link. The seller sends base64, the service
// keeps the bytes and hands back a URL on itself; the product's images list stores that URL.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('./helpers');

// A real 1x1 PNG, so the bytes that come back are the bytes that went in.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('a seller uploads a PNG and the service serves the same bytes back', async () => {
  const app = await startApp();
  try {
    const up = await app.call('POST', '/images', { token: app.tokens.seller, body: { filename: 'shirt.png', contentType: 'image/png', base64: PNG } });
    assert.equal(up.status, 201);
    assert.match(up.body.image.url, /^\/api\/products\/images\/[\w-]+$/);
    assert.equal(up.body.image.contentType, 'image/png');
    assert.equal(up.body.image.bytes, Buffer.from(PNG, 'base64').length);

    const got = await fetch(app.base + up.body.image.url.replace('/api/products', ''));
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.match(got.headers.get('cache-control'), /max-age/);
    assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
    const served = Buffer.from(await got.arrayBuffer());
    assert.deepEqual(served, Buffer.from(PNG, 'base64'));
  } finally { app.close(); }
});

test('the upload takes a data URL too, because that is what a browser file reader gives you', async () => {
  const app = await startApp();
  try {
    const up = await app.call('POST', '/images', { token: app.tokens.seller, body: { filename: 'x.png', contentType: 'image/png', base64: `data:image/png;base64,${PNG}` } });
    assert.equal(up.status, 201);
    assert.equal(up.body.image.bytes, Buffer.from(PNG, 'base64').length);
    // the "data:image/png;base64," prefix must not end up inside the stored image
    const served = Buffer.from(await (await fetch(app.base + up.body.image.url.replace('/api/products', ''))).arrayBuffer());
    assert.deepEqual(served, Buffer.from(PNG, 'base64'));
  } finally { app.close(); }
});

test('only a seller may upload', async () => {
  const app = await startApp();
  try {
    const customer = await app.call('POST', '/images', { token: app.tokens.customer, body: { contentType: 'image/png', base64: PNG } });
    assert.equal(customer.status, 403);
    const anon = await app.call('POST', '/images', { body: { contentType: 'image/png', base64: PNG } });
    assert.equal(anon.status, 401);
  } finally { app.close(); }
});

test('a file that is not an image is refused', async () => {
  const app = await startApp();
  try {
    const r = await app.call('POST', '/images', { token: app.tokens.seller, body: { contentType: 'application/pdf', base64: PNG } });
    assert.equal(r.status, 400);
    assert.equal(r.body.error.code, 'INVALID_IMAGE_TYPE');
    const empty = await app.call('POST', '/images', { token: app.tokens.seller, body: { contentType: 'image/png' } });
    assert.equal(empty.status, 400);
    assert.equal(empty.body.error.code, 'INVALID_IMAGE');
  } finally { app.close(); }
});

test('base64 that is not base64 is refused, and so is base64 that is not a string', async () => {
  const app = await startApp();
  try {
    // 'AAAA AAAA' is deliberately not here: the spaces are stripped, the rest is valid base64,
    // and it is refused one step later for not being image bytes.
    for (const base64 of ['not-base64-at-all!!', 'abc', '', 'AB$%^', { $ne: null }, 42, null]) {
      const r = await app.call('POST', '/images', { token: app.tokens.seller, body: { filename: 'x.png', contentType: 'image/png', base64 } });
      assert.equal(r.status, 400, `${JSON.stringify(base64)} should be refused`);
      assert.equal(r.body.error.code, 'INVALID_IMAGE', `${JSON.stringify(base64)} should say INVALID_IMAGE`);
    }
  } finally { app.close(); }
});

test('bytes that are not the type they claim to be are refused', async () => {
  const app = await startApp();
  try {
    // an HTML page wearing a PNG's content type
    const html = Buffer.from('<html><body><script>alert(1)</script></body></html>').toString('base64');
    const asPng = await app.call('POST', '/images', { token: app.tokens.seller, body: { filename: 'x.png', contentType: 'image/png', base64: html } });
    assert.equal(asPng.status, 400);
    assert.equal(asPng.body.error.code, 'INVALID_IMAGE_BYTES');
    // a real PNG that says it is a JPEG
    const asJpeg = await app.call('POST', '/images', { token: app.tokens.seller, body: { filename: 'x.jpg', contentType: 'image/jpeg', base64: PNG } });
    assert.equal(asJpeg.status, 400);
    assert.equal(asJpeg.body.error.code, 'INVALID_IMAGE_BYTES');
    // and a data URL that claims one type while carrying another
    const mismatched = await app.call('POST', '/images', { token: app.tokens.seller, body: { filename: 'x.jpg', contentType: 'image/png', base64: `data:image/jpeg;base64,${PNG}` } });
    assert.equal(mismatched.status, 400);
    assert.equal(mismatched.body.error.code, 'INVALID_IMAGE_BYTES');
  } finally { app.close(); }
});

test('an image over 1.5 MB is refused with a message that says so', async () => {
  const app = await startApp();
  try {
    const big = Buffer.alloc(1_500_001, 7).toString('base64');
    const r = await app.call('POST', '/images', { token: app.tokens.seller, body: { contentType: 'image/png', base64: big } });
    assert.equal(r.status, 400);
    assert.equal(r.body.error.code, 'IMAGE_TOO_LARGE');
  } finally { app.close(); }
});

test('an unknown image id is a 404, and a product can point at an uploaded image', async () => {
  const app = await startApp();
  try {
    const missing = await fetch(app.base + '/images/does-not-exist');
    assert.equal(missing.status, 404);

    const up = await app.call('POST', '/images', { token: app.tokens.seller, body: { filename: 'shirt.png', contentType: 'image/png', base64: PNG } });
    const cat = await app.makeCategory('Shirts');
    const made = await app.call('POST', '/', { token: app.tokens.seller, body: { name: 'Shirt', price: 499, categoryId: cat.id, stock: 3, images: [up.body.image.url] } });
    assert.equal(made.status, 201);
    assert.deepEqual(made.body.product.images, [up.body.image.url]);

    const nonsense = await app.call('POST', '/', { token: app.tokens.seller, body: { name: 'Shirt', price: 499, categoryId: cat.id, stock: 3, images: ['/api/products/images/../etc/passwd'] } });
    assert.equal(nonsense.status, 400);
    assert.equal(nonsense.body.error.code, 'INVALID_IMAGES');
  } finally { app.close(); }
});
