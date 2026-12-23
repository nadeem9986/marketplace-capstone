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
  ['scripts', ['dev-config.test.js', 'docker-config.test.js', 'docker-files.test.js', 'spec-coverage.test.js']],
  ['mobile', []], // pure logic and API client of the mobile app (the screens need a phone to run)
];
let failed = false;
const fs = require('node:fs');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

for (const [dir, files] of suites) {
  console.log(`\n=== ${dir} ===`);
  const r = spawnSync(process.execPath, ['--test', ...files], { cwd: path.join(root, dir), stdio: 'inherit' });
  if (r.status !== 0) failed = true;
}
// Python report job (optional: skipped when Python is not installed).
console.log('\n=== scripts/reports (Python) ===');
let pyOk = false;
for (const py of process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python']) {
  const probe = spawnSync(py, ['--version'], { stdio: 'ignore' });
  if (probe.status === 0) {
    pyOk = true;
    const r = spawnSync(py, ['-m', 'unittest', 'discover', '-s', 'scripts/reports', '-p', 'test_*.py'], { cwd: root, stdio: 'inherit' });
    if (r.status !== 0) failed = true;
    break;
  }
}
if (!pyOk) console.log('SKIPPED: Python is not installed (only needed for the report job).');
// The web app has its own packages. Install them once with: npm run install:web
console.log('\n=== web ===');
if (!fs.existsSync(path.join(root, 'web', 'node_modules'))) {
  console.error('Web tests require dependencies. Run "npm run install:web", then npm test again.');
  failed = true;
} else {
  const r = spawnSync(npx, ['vitest', 'run'], { cwd: path.join(root, 'web'), stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
