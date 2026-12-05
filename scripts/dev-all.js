'use strict';
// Starts the 5 services and the gateway without Docker. Works on Windows, Mac and Linux.
// Run from the project root:  npm run dev
// Then open http://localhost:8080/api/users/health
const { spawn } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..');
// dir: where the code is. Services that do not exist yet use the hello template.
const services = [
  { name: 'user-service', port: 3001, dir: 'services/user', env: { SEED_DEMO: 'true' } },
  { name: 'product-service', port: 3002, dir: 'services/template' },
  { name: 'order-service', port: 3003, dir: 'services/template' },
  { name: 'payment-service', port: 3004, dir: 'services/template' },
  { name: 'analytics-support-service', port: 3005, dir: 'services/template' },
];

const children = [];
function run(cwd, file, env) {
  const child = spawn(process.execPath, [file], { cwd: path.join(root, cwd), env: { ...process.env, ...env }, stdio: 'inherit' });
  children.push(child);
}

for (const s of services) {
  run(s.dir, 'src/server.js', { SERVICE_NAME: s.name, PORT: String(s.port), ...(s.env || {}) });
}
run('gateway', 'src/server.js', { PORT: process.env.PORT || '8080' });

function stop() {
  for (const c of children) c.kill();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
console.log('Started. Open http://localhost:8080/api/users/health . Press Ctrl+C to stop.');
