'use strict';
// Starts the 5 services and the gateway without Docker. Works on Windows, Mac and Linux.
// Run from the project root:  npm run dev
// Then open http://localhost:8080/api/users/health
// To use another gateway port: set GATEWAY_PORT (not PORT).
const { spawn } = require('node:child_process');
const path = require('node:path');
const { buildChildren } = require('./dev-config');

const root = path.join(__dirname, '..');
const children = buildChildren(process.env).map((c) =>
  spawn(process.execPath, ['src/server.js'], { cwd: path.join(root, c.dir), env: c.env, stdio: 'inherit' })
);

function stop() {
  for (const c of children) c.kill();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
const gw = process.env.GATEWAY_PORT || 8080;
console.log(`Started. Open http://localhost:${gw}/api/users/health . Press Ctrl+C to stop.`);
