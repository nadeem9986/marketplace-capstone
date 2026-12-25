'use strict';
const { createApp } = require('../src/app');
const { createUserService } = require('../src/userService');
const { createMemoryStore } = require('../src/store/memory');

const SECRET = 'test-secret-at-least-16-chars';

async function startApp(opts = {}) {
  const userService = createUserService({ store: createMemoryStore(), jwtSecret: SECRET, tokenSeconds: opts.tokenSeconds });
  const server = createApp({ userService, jwtSecret: SECRET, loginLimit: opts.loginLimit });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function call(method, path, { body, token, raw } = {}) {
    // `raw` sends the text exactly as given, for bodies that are valid JSON but not an object.
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: raw !== undefined ? raw : body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  return { server, userService, call, close: () => server.close() };
}

module.exports = { startApp, SECRET };
