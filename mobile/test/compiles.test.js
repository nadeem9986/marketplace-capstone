'use strict';
// The mobile app's own tests only ever imported the pure logic. Nothing checked that the screens
// compile or that their imports resolve, so a typo in a screen would only show up on a phone.
// Metro runs this same Babel config before it bundles, so a file that fails here would fail there.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
// The mobile app's dependencies are optional for `npm test`: without them the app cannot bundle
// anyway, so these checks skip instead of failing a machine that only installed the services.
let babel = null;
try { babel = require('@babel/core'); } catch { babel = null; }
const noBabel = babel ? false : 'the mobile app dependencies are not installed (npm install --prefix mobile)';

const mobile = path.join(__dirname, '..');
const files = ['App.js', ...fs.readdirSync(path.join(mobile, 'src')).filter((f) => f.endsWith('.js')).map((f) => path.join('src', f))];

for (const file of files) {
  test(`${file} compiles with the app's own Babel config`, { skip: noBabel }, () => {
    const out = babel.transformFileSync(path.join(mobile, file), { cwd: mobile, filename: path.join(mobile, file) });
    assert.ok(out && out.code && out.code.length > 0, `${file} produced no code`);
    // JSX must be gone after the transform; if it survived, the preset did not run.
    assert.ok(!/<[A-Z][A-Za-z]*[\s/>]/.test(out.code), `${file} still contains JSX after the transform`);
  });
}

test('every relative import in the app points at a file that exists', () => {
  const missing = [];
  for (const file of files) {
    const src = fs.readFileSync(path.join(mobile, file), 'utf8');
    for (const m of src.matchAll(/from '(\.{1,2}\/[^']+)'/g)) {
      const target = path.resolve(path.dirname(path.join(mobile, file)), m[1]);
      const found = [target, `${target}.js`, `${target}.jsx`, path.join(target, 'index.js')].some((p) => fs.existsSync(p) && fs.statSync(p).isFile());
      if (!found) missing.push(`${file}: ${m[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('App.js only imports screens that screens.js exports', () => {
  const app = fs.readFileSync(path.join(mobile, 'App.js'), 'utf8');
  const screens = fs.readFileSync(path.join(mobile, 'src', 'screens.js'), 'utf8');
  const line = /import \{([^}]+)\} from '\.\/src\/screens'/.exec(app);
  assert.ok(line, 'App.js no longer imports from ./src/screens');
  const wanted = line[1].split(',').map((s) => s.trim()).filter(Boolean);
  const exported = new Set([...screens.matchAll(/export (?:function|const) (\w+)/g)].map((m) => m[1]));
  const absent = wanted.filter((name) => !exported.has(name));
  assert.deepEqual(absent, [], 'App.js imports names screens.js does not export');
});
