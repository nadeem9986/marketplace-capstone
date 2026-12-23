'use strict';
// docker-config.test.js checks the compose file against the code. This file checks the Docker
// files against the repository itself: that every path a build copies exists, that the command a
// container runs is a real file, that the ports line up, and that every value a user has to supply
// is written down somewhere. No Docker daemon is needed, and none of it has ever been built here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, p));
const compose = read('docker-compose.yml');
const envExample = read('.env.example');

// Every Dockerfile in the repository, with the folder Docker builds it from.
const dockerfiles = [
  ...fs.readdirSync(path.join(root, 'services')).map((s) => [`services/${s}`, 'services']).map(([dir]) => dir),
  'gateway',
  'web',
].filter((dir) => exists(`${dir}/Dockerfile`)).map((dir) => ({ dir, file: `${dir}/Dockerfile`, text: read(`${dir}/Dockerfile`) }));

function instructions(text, keyword) {
  return text.split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith(`${keyword} `))
    .map((l) => l.slice(keyword.length + 1).trim());
}

for (const { dir, file, text } of dockerfiles) {
  test(`${file}: every path it copies exists in the repository`, () => {
    const missing = [];
    for (const line of instructions(text, 'COPY')) {
      const parts = line.split(/\s+/);
      // COPY --from=<stage> reads from another stage, not from the repository.
      if (parts[0].startsWith('--from=')) continue;
      const [from, ...to] = parts;
      if (!exists(path.join(dir, from))) missing.push(from);
      assert.ok(to.length > 0, `${file}: COPY ${line} has no destination`);
    }
    assert.deepEqual(missing, [], `${file}: copies files that are not there`);
  });

  test(`${file}: the command it starts is a real file`, () => {
    const cmd = instructions(text, 'CMD')[0] || '';
    const m = /"node",\s*"([^"]+)"/.exec(cmd);
    if (!m) return; // nginx and friends have their own entrypoint
    assert.ok(exists(path.join(dir, m[1])), `${file}: starts ${m[1]}, which does not exist`);
  });

  test(`${file}: the port it exposes matches the one the service listens on`, () => {
    const exposed = /^EXPOSE (\d+)$/m.exec(text);
    if (!exposed) return;
    const port = exposed[1];
    const serverFile = exists(`${dir}/src/server.js`) ? read(`${dir}/src/server.js`) : '';
    const listens = new RegExp(`process\\.env\\.PORT \\|\\| ${port}`).test(serverFile) || new RegExp(`listen\\(${port}`).test(serverFile);
    if (dir === 'web') return; // nginx, checked below
    assert.ok(listens, `${file}: exposes ${port} but src/server.js does not listen on it by default`);
  });
}

test('the web image serves the folder the build actually writes', () => {
  const dockerfile = read('web/Dockerfile');
  const scripts = JSON.parse(read('web/package.json')).scripts;
  assert.ok(scripts.build, 'web/package.json has no build script');
  // Vite writes dist/ unless vite.config.js says otherwise.
  const viteConfig = read('web/vite.config.js');
  const outDir = /build:\s*\{[^}]*outDir:\s*'([^']+)'/.exec(viteConfig);
  const built = outDir ? outDir[1] : 'dist';
  assert.match(dockerfile, new RegExp(`COPY --from=build /app/${built} /usr/share/nginx/html`), `web/Dockerfile does not copy ${built}/ into the nginx root`);

  const nginx = read('web/nginx.conf');
  assert.match(nginx, /root\s+\/usr\/share\/nginx\/html;/, 'nginx serves a different root than the build is copied to');
  assert.match(nginx, /listen 80;/, 'nginx does not listen on 80');
  assert.match(dockerfile, /^EXPOSE 80$/m, 'the web image does not expose the port nginx listens on');
  assert.match(compose, /"5173:80"/, 'compose does not publish the web app on 5173 to port 80');
});

test('every value compose asks the user to supply is written down in .env.example', () => {
  const wanted = new Set();
  for (const m of compose.matchAll(/\$\{([A-Z0-9_]+)/g)) wanted.add(m[1]);
  const missing = [...wanted].filter((name) => !new RegExp(`^${name}=`, 'm').test(envExample));
  assert.deepEqual(missing, [], '.env.example does not mention these variables');
});

test('every environment variable the code reads for configuration is set by compose or has a default', () => {
  const composeEnv = new Set([...compose.matchAll(/^\s{6}([A-Z0-9_]+):/gm)].map((m) => m[1]));
  const known = new Set(['NODE_ENV', 'PORT', 'MONGO_URL', 'JWT_SECRET', 'INTERNAL_KEY', 'SERVICE_NAME', 'SEED_DEMO', 'ADMIN_EMAIL', 'ADMIN_PASSWORD',
    'USER_SERVICE_URL', 'PRODUCT_SERVICE_URL', 'ORDER_SERVICE_URL', 'PAYMENT_SERVICE_URL', 'SUPPORT_SERVICE_URL',
    'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'GATEWAY_PORT', 'GATEWAY_URL']);
  const missing = [];
  for (const { dir } of dockerfiles) {
    const srcDir = path.join(root, dir, 'src');
    if (!fs.existsSync(srcDir)) continue;
    for (const f of fs.readdirSync(srcDir).filter((x) => x.endsWith('.js'))) {
      const code = fs.readFileSync(path.join(srcDir, f), 'utf8');
      for (const m of code.matchAll(/process\.env\.([A-Z0-9_]+)/g)) {
        const name = m[1];
        if (known.has(name)) continue;
        // A variable the code reads with a fallback is fine; one it needs must come from compose.
        const hasDefault = new RegExp(`process\\.env\\.${name}\\)?\\s*\\|\\|`).test(code);
        if (!hasDefault && !composeEnv.has(name)) missing.push(`${dir}/src/${f}: ${name}`);
      }
    }
  }
  assert.deepEqual(missing, [], 'the code reads configuration that nothing sets');
});
