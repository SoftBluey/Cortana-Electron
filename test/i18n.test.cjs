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

test('placeholders fill translated and English text', () => {
  i18n.use({ 'Added {item} to your {list} list.': '{item} zu deiner Liste {list} hinzugefügt.' }, 'de');
  assert.equal(i18n.localize('Added {item} to your {list} list.', { item: 'Milch', list: 'Einkauf' }), 'Milch zu deiner Liste Einkauf hinzugefügt.');
  assert.equal(i18n.localize('Hi, {name}.', { name: '{list}' }), 'Hi, {list}.');
  i18n.use(null);
});

test('plural forms follow each language and fall back to English', () => {
  assert.equal(i18n.plural('{count} minute', '{count} minutes', 1), '1 minute');
  assert.equal(i18n.plural('{count} minute', '{count} minutes', 5), '5 minutes');
  i18n.use({ '{count} minutes#one': '{count} minuta', '{count} minutes#few': '{count} minuty', '{count} minutes#many': '{count} minut' }, 'pl');
  assert.deepEqual([1, 2, 5, 22, 25].map(n => i18n.plural('{count} minute', '{count} minutes', n)),
    ['1 minuta', '2 minuty', '5 minut', '22 minuty', '25 minut']);
  i18n.use({}, 'pl');
  assert.equal(i18n.plural('{count} minute', '{count} minutes', 1), '1 minute');
  i18n.use(null);
});

test('every shipped translation has the English keys and matching placeholders', () => {
  const folder = path.join(__dirname, '..', 'locales');
  const english = JSON.parse(fs.readFileSync(path.join(folder, 'en.json'), 'utf8'));
  const tokens = text => (text.match(/\{\w+\}/g) || []).sort().join();
  for (const name of fs.readdirSync(folder).filter(file => file !== 'en.json' && file.endsWith('.json'))) {
    const messages = JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8'));
    assert.deepEqual(Object.keys(messages).filter(key => !Object.hasOwn(english, key)), [], `${name} has keys en.json lacks`);
    for (const [key, value] of Object.entries(messages)) {
      assert.equal(typeof value, 'string', `${name}: ${key}`);
      if (value) assert.equal(tokens(value), tokens(english[key]), `${name}: placeholders differ in ${key}`);
    }
  }
});

test('English keeps the system date format and regional files get their own tag', () => {
  i18n.use({}, 'en');
  assert.equal(i18n.locale(), undefined);
  i18n.use({ Home: 'Início' }, 'pt_BR');
  assert.equal(i18n.current(), 'pt');
  assert.equal(i18n.locale(), 'pt-BR');
  assert.equal(i18n.localize('Home'), 'Início');
  i18n.use(null);
  assert.equal(i18n.current(), 'en');
});

test('main.js offers every shipped locale file as a language', () => {
  const vm = require('node:vm'), os = require('node:os');
  const source = fs.readFileSync(require.resolve('../main.js'), 'utf8');
  // Only the lines up to the list run, with nothing declared later in main.js in scope.
  const top = source.slice(source.indexOf('const LOCALES_FOLDER'), source.indexOf('let translations ='));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cortana-locales-'));
  try {
    fs.mkdirSync(path.join(dir, 'locales'));
    for (const name of ['en.json', 'de.json', 'pt_BR.json', 'notes.txt']) fs.writeFileSync(path.join(dir, 'locales', name), '{}');
    const context = { require, path, __dirname: dir, console };
    vm.runInNewContext(`${top}; this.result = availableLanguages;`, context);
    assert.deepEqual([...context.result].sort(), ['de', 'en', 'pt_BR']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
