const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const i18n = require('../lib/i18n');

test('locales/en.json matches the text in index.html and renderer localize calls', () => {
  const { output } = require('../scripts/extract-strings.cjs');
  assert.equal(fs.readFileSync(path.join(__dirname, '..', 'locales', 'en.json'), 'utf8'), output,
    'run node scripts/extract-strings.cjs after changing UI text');
});

test('system languages pick the closest available locale file', () => {
  const available = ['de', 'pt_BR', 'zh_Hans'];
  assert.equal(i18n.pickLocale(['de-AT'], available), 'de');
  assert.equal(i18n.pickLocale(['pt-BR'], available), 'pt_BR');
  assert.equal(i18n.pickLocale(['pt-PT'], available), 'pt_BR');
  assert.equal(i18n.pickLocale(['zh-CN'], available), 'zh_Hans');
  assert.equal(i18n.pickLocale(['fr-FR', 'de-DE'], available), 'de');
  assert.equal(i18n.pickLocale(['en-GB', 'de-DE'], available), 'en');
  assert.equal(i18n.pickLocale([], available), 'en');
});

test('missing or empty translations fall back to English', () => {
  i18n.use({ Home: 'Startseite', Notebook: '  ' });
  assert.equal(i18n.localize('Home'), 'Startseite');
  assert.equal(i18n.localize('  Home\n '), 'Startseite');
  assert.equal(i18n.localize('Notebook'), 'Notebook');
  assert.equal(i18n.localize('toString'), 'toString');
  i18n.use(null);
  assert.equal(i18n.localize('Home'), 'Home');
});

test('bundled translations use supported filenames, plain strings and matching placeholders', () => {
  const folder = path.join(__dirname, '..', 'locales');
  const placeholders = text => (text.match(/\{[a-zA-Z]+\}/g) || []).sort();
  const names = new Set();
  for (const file of fs.readdirSync(folder).filter(name => name.endsWith('.json'))) {
    assert.match(file, /^[a-zA-Z]{2,3}(?:[-_][a-zA-Z\d]+)*\.json$/);
    const locale = file.toLowerCase().replaceAll('_', '-');
    assert.ok(!names.has(locale), 'Duplicate locale ' + file);
    names.add(locale);
    const messages = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
    assert.ok(messages && typeof messages === 'object' && !Array.isArray(messages), file);
    for (const [key, value] of Object.entries(messages)) {
      assert.equal(typeof value, 'string', file + ' / ' + key);
      if (value.trim()) assert.deepEqual(placeholders(value), placeholders(key), file + ' / ' + key);
    }
  }
});
