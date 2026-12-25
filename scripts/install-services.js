'use strict';
// Installs the MongoDB driver for every service that can use a database.
// Only needed if you want to run with MONGO_URL (see docs/Phase_10_Hardening.md). Works on Windows, Mac and Linux.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
let failed = 0;
for (const s of ['user', 'product', 'order', 'payment', 'support']) {
  const dir = path.join(__dirname, '..', 'services', s);
  console.log(`Installing ${s}-service ...`);
  // npm ci installs exactly what the committed lockfile says, which is what makes a CI run
  // reproducible; without a lockfile, fall back to a normal install.
  const locked = fs.existsSync(path.join(dir, 'package-lock.json'));
  const args = [locked ? 'ci' : 'install', '--omit=dev', '--no-audit', '--no-fund'];
  const r = spawnSync(npm, args, { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) failed++;
}
console.log(failed ? `${failed} install(s) failed` : 'Done. Now set MONGO_URL and run npm run dev.');
process.exit(failed ? 1 : 0);
