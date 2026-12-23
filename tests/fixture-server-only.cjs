// Next resolves the server-only marker in its bundler. The standalone Node
// venue test is not a browser bundle; allow only this marker in a disposable
// loopback fixture. Keep the production server-only imports intact.
const assert = require('node:assert/strict');
const Module = require('node:module');
const url = new URL(process.env.DATABASE_URL ?? 'http://invalid');
assert.equal(process.env.HORSEHEAD_DISPOSABLE_TEST, 'true');
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/venue_fixture');
const load = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === 'server-only') return Object.freeze({});
  return load.call(this, request, parent, isMain);
};
