'use strict';
// One place that finds Chrome and puppeteer-core for the browser audits in this folder.
// puppeteer-core is deliberately not a dependency of this project: the API, the services and the
// web app never need it, and it is only useful to someone re-running the audits by hand.
const fs = require('node:fs');

function loadPuppeteer() {
  try {
    return require('puppeteer-core');
  } catch {
    const hint = [
      'These audits drive a real Chrome and need puppeteer-core, which is not a dependency of this project.',
      'Install it somewhere and point NODE_PATH at it, or install it here as a dev tool:',
      '  npm install --no-save puppeteer-core',
      'Chrome is found at CHROME_PATH, or /usr/bin/google-chrome.',
    ].join('\n');
    console.error(hint);
    process.exit(2);
  }
}

function chromePath() {
  const wanted = process.env.CHROME_PATH || '/usr/bin/google-chrome';
  if (!fs.existsSync(wanted)) {
    console.error(`Chrome is not at ${wanted}. Set CHROME_PATH to your Chrome or Chromium binary.`);
    process.exit(2);
  }
  return wanted;
}

function launch(options = {}) {
  const puppeteer = loadPuppeteer();
  return puppeteer.launch({
    executablePath: chromePath(),
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    ...options,
  });
}

// The API the web app itself talks to. In development Vite forwards /api to the gateway, and in
// the Docker image nginx does the same, so going through the web address always works.
const BASE = process.env.AUDIT_BASE || 'http://127.0.0.1:5173';
const api = (p) => `${BASE}/api${p}`;

module.exports = { launch, BASE, api, chromePath };
