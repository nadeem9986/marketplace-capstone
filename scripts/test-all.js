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
  ['gateway', []],
  ['scripts', ['dev-config.test.js']],
];
let failed = false;
for (const [dir, files] of suites) {
  console.log(`\n=== ${dir} ===`);
  const r = spawnSync(process.execPath, ['--test', ...files], { cwd: path.join(root, dir), stdio: 'inherit' });
  if (r.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
