const { test } = require('node:test');
const assert = require('node:assert/strict');
const { route } = require('./helpers/command-route.cjs');
const catalog = require('./fixtures/canonical-commands.json');

test('every canonical command routes to its handler with its arguments', () => {
  assert.equal(new Set(catalog.map(entry => entry.id)).size, catalog.length, 'catalog ids are unique');
  // route() uses the fixed clock of Friday 9 October 2026, 12:00 local time unless an entry sets now.
  for (const entry of catalog) assert.deepEqual(route(entry.english, entry), entry.expect, `${entry.id}: ${entry.english}`);
});
