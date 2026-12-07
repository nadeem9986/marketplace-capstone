'use strict';
// Runs the tests of every package. Works on Windows, Mac and Linux.  Run: npm test
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..');
// [folder, test files]. An empty list means "find the tests in that folder".
const suites = [
  ['services/template', []],
  ['services/user', []],
  ['services/product', []],
  ['services/order', []],
  ['services/payment', []],
  ['services/support', []],
  ['gateway', []],
  ['scripts', ['dev-config.test.js']],
];
let failed = false;
const fs = require('node:fs');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

for (const [dir, files] of suites) {
  console.log(`\n=== ${dir} ===`);
  const r = spawnSync(process.execPath, ['--test', ...files], { cwd: path.join(root, dir), stdio: 'inherit' });
  if (r.status !== 0) failed = true;
}
// The web app has its own packages. Install them once with: npm run install:web
console.log('\n=== web ===');
if (!fs.existsSync(path.join(root, 'web', 'node_modules'))) {
  console.log('SKIPPED: run "npm run install:web" first, then npm test again.');
  if (process.env.REQUIRE_WEB) failed = true;
} else {
  const r = spawnSync(npx, ['vitest', 'run'], { cwd: path.join(root, 'web'), stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
