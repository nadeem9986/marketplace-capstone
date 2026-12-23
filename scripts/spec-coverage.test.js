'use strict';
// Every service that has a route table also has an OpenAPI file. Those two drift: a route gets added
// and the spec is forgotten. This test reads both and fails when they disagree, in either direction,
// so "the API is documented" stays true instead of being true on the day someone wrote the doc.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const services = ['user', 'product', 'order', 'payment', 'support'];

// A route pattern is a regex literal: ['GET', /^\/cart\/items\/([\w-]+)$/, ...] or, for the
// Server-Sent Events route, req.method === 'GET' && /^\/([\w-]+)\/events$/.exec(url.pathname).
const ROUTE = /\['(GET|POST|PUT|PATCH|DELETE)',\s*\/\^(.+?)\$\/,/g;
const GUARDED = /req\.method === '(GET|POST|PUT|PATCH|DELETE)'\s*&&\s*\/\^(.+?)\$\//g;

// Both sides become the same shape: a path with {} where a parameter sits.
function shape(p) {
  return p.replace(/\{[^}]*\}/g, '{}');
}
function routeShape(regexBody) {
  return shape(
    regexBody
      .replace(/\\\//g, '/')
      .replace(/\(\[\\w-\]\+\)/g, '{}')
      .replace(/\(\[\\w-\]\{1,\}\)/g, '{}')
      .replace(/\(\[\^\/\]\+\)/g, '{}')
      .replace(/\(\\d\+\)/g, '{}')
  );
}
function collect(re, src, into) {
  for (const m of src.matchAll(re)) into.push(`${m[1]} ${routeShape(m[2])}`);
  return into;
}

// The path keys of a hand-written YAML file, read as text so the test needs no YAML library.
function specPaths(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const m = /^ {2}(\/\S*):/.exec(line);
    if (m) out.push(m[1]);
  }
  return out;
}

for (const svc of services) {
  const appFile = path.join(root, 'services', svc, 'src', 'app.js');
  const specFile = path.join(root, 'services', svc, 'docs', 'openapi.yaml');
  if (!fs.existsSync(appFile)) continue;

  test(`${svc}: every route is in the spec, and the spec invents nothing`, () => {
    assert.ok(fs.existsSync(specFile), `${svc} has routes but no docs/openapi.yaml`);
    const src = fs.readFileSync(appFile, 'utf8');
    const spec = fs.readFileSync(specFile, 'utf8');

    const routes = collect(GUARDED, src, collect(ROUTE, src, []));
    const paths = specPaths(spec);
    assert.ok(paths.length > 0, `${svc}: the spec has no paths`);

    const documented = new Set(paths.map(shape));
    const undocumented = routes.filter((r) => !documented.has(r.split(' ')[1]));
    assert.deepEqual(undocumented, [], `${svc}: routes missing from docs/openapi.yaml`);

    const routed = new Set(routes.map((r) => r.split(' ')[1]));
    const invented = paths.map(shape).filter((p) => !routed.has(p));
    assert.deepEqual(invented, [], `${svc}: paths in docs/openapi.yaml that no route serves`);
  });

  test(`${svc}: every path in the spec names at least one method`, () => {
    const spec = fs.readFileSync(specFile, 'utf8');
    const lines = spec.split('\n');
    const bad = [];
    lines.forEach((line, i) => {
      if (!/^ {2}\/\S*:/.test(line)) return;
      // Either the methods are inline on the path line, or they are the lines indented under it.
      const inline = /\{ (get|post|put|patch|delete):/.test(line);
      let nested = false;
      for (const next of lines.slice(i + 1)) {
        if (/^ {2}\S/.test(next)) break;
        if (/^ {4}(get|post|put|patch|delete):/.test(next)) nested = true;
      }
      if (!inline && !nested) bad.push(line.trim());
    });
    assert.deepEqual(bad, [], `${svc}: paths with no method`);
  });
}
