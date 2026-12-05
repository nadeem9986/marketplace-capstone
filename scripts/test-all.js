'use strict';
// Runs the tests of every package. Works on Windows, Mac and Linux.  Run: npm test
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..');
let failed = false;
for (const dir of ['services/template', 'services/user', 'gateway']) {
  console.log(`\n=== ${dir} ===`);
  const r = spawnSync(process.execPath, ['--test'], { cwd: path.join(root, dir), stdio: 'inherit' });
  if (r.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
