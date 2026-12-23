'use strict';
// Docker cannot be run in every place this project is tested, so these checks read the Docker files
// and fail when they drift from the code: a service with no Dockerfile, a compose service pointing at
// a folder that is gone, a port that no longer matches, or a demo that would start empty.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const compose = fs.readFileSync(path.join(root, 'docker-compose.yml'), 'utf8');

// The compose file is small and hand-written; reading it as text keeps this test dependency-free.
function block(name) {
  const lines = compose.split('\n');
  const start = lines.findIndex((l) => l === `  ${name}:`);
  if (start === -1) return '';
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (/^ {2}[a-z0-9-]+:$/.test(line) || /^[a-z]+:$/.test(line)) break;
    out.push(line);
  }
  return out.join('\n');
}

const SERVICES = ['user-service', 'product-service', 'order-service', 'payment-service', 'support-service'];

test('every backend service and the gateway have a compose block that builds their own folder', () => {
  for (const name of [...SERVICES, 'gateway', 'web']) {
    const b = block(name);
    assert.ok(b, `${name} is missing from docker-compose.yml`);
    const dir = b.match(/build:\s*(\S+)/)[1];
    assert.equal(dir, `./${name === 'web' ? 'web' : name === 'gateway' ? 'gateway' : 'services/' + name.replace('-service', '')}`);
    assert.ok(fs.existsSync(path.join(root, dir, 'Dockerfile')), `${dir}/Dockerfile is missing`);
  }
});

test('no compose service builds the unused template folder', () => {
  assert.ok(!/build:\s*\.\/services\/template/.test(compose), 'compose still builds services/template');
});

test('the web app is containerised and published, not only the API', () => {
  const web = block('web');
  assert.match(web, /"5173:80"/, 'the web app must be reachable on the same port the README uses');
  assert.ok(fs.existsSync(path.join(root, 'web', 'nginx.conf')), 'web/nginx.conf is missing');
  const nginx = fs.readFileSync(path.join(root, 'web', 'nginx.conf'), 'utf8');
  assert.match(nginx, /proxy_pass http:\/\/gateway:8080/, 'nginx must forward /api to the gateway');
  assert.match(nginx, /try_files \$uri \$uri\/ \/index\.html/, 'the single page app needs its fallback route');
});

test('the gateway keeps the port the README and the web proxy expect', () => {
  assert.match(block('gateway'), /"8080:8080"/);
});

test('every Dockerfile installs its own dependencies and starts the service', () => {
  for (const name of SERVICES) {
    const dir = path.join(root, 'services', name.replace('-service', ''));
    const dockerfile = fs.readFileSync(path.join(dir, 'Dockerfile'), 'utf8');
    assert.match(dockerfile, /COPY package\.json/, `${name}: package.json must be copied before installing`);
    assert.match(dockerfile, /npm install/, `${name}: dependencies must be installed`);
    assert.match(dockerfile, /src\/server\.js/, `${name}: the server file must be the entry point`);
    assert.ok(fs.existsSync(path.join(dir, 'src', 'server.js')), `${name}: src/server.js is missing`);
  }
});

test('compose starts with demo data, so the logins in the README work in Docker too', () => {
  for (const name of ['user-service', 'product-service']) {
    assert.match(block(name), /SEED_DEMO:\s*"?true"?/, `${name} must seed the demo data under compose`);
  }
});

test('every service that calls another service points at the compose service name', () => {
  const pairs = [
    ['product-service', 'ORDER_SERVICE_URL', 'http://order-service:3000'],
    ['order-service', 'PRODUCT_SERVICE_URL', 'http://product-service:3000'],
    ['payment-service', 'ORDER_SERVICE_URL', 'http://order-service:3000'],
    ['support-service', 'USER_SERVICE_URL', 'http://user-service:3000'],
    ['support-service', 'PRODUCT_SERVICE_URL', 'http://product-service:3000'],
    ['gateway', 'PAYMENT_SERVICE_URL', 'http://payment-service:3000'],
    ['gateway', 'SUPPORT_SERVICE_URL', 'http://support-service:3000'],
  ];
  for (const [name, key, url] of pairs) {
    const b = block(name);
    assert.match(b, new RegExp(`${key}:\\s*${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), `${name} must set ${key}=${url}`);
  }
});

test('secrets come from the environment, never from the compose file', () => {
  assert.ok(!/JWT_SECRET:\s*(?!\$\{)/.test(compose.replace(/JWT_SECRET:\s*\$\{[^}]*\}/g, '')), 'JWT_SECRET must be read from the environment');
  assert.match(compose, /JWT_SECRET:\s*\$\{JWT_SECRET:\?/, 'compose must refuse to start without JWT_SECRET');
  assert.match(compose, /INTERNAL_KEY:\s*\$\{INTERNAL_KEY:\?/, 'compose must refuse to start without INTERNAL_KEY');
});
