const { test } = require('node:test');
const assert = require('node:assert/strict');
const CortanaI18n = require('../lib/i18n');
const { toEnglish } = require('../lib/command-language');
const { route } = require('./helpers/command-route.cjs');
const catalog = require('./fixtures/canonical-commands.json');

test('English and unknown text pass through every language unchanged', () => {
  for (const code of CortanaI18n.LANGUAGES) {
    assert.equal(toEnglish('add milk to my shopping list', code), 'add milk to my shopping list');
    assert.equal(toEnglish('a'.repeat(3000), code), 'a'.repeat(3000));
  }
  assert.equal(toEnglish('anything', 'xx'), 'anything');
});

test('English commands still route the same way when another language is active', () => {
  for (const code of CortanaI18n.LANGUAGES.filter(code => code !== 'en')) {
    for (const entry of catalog.filter(entry => !entry.id.startsWith('trap.'))) {
      // Spoken conversion answers use the language's decimal separator; compare the route, not the number format.
      const strip = result => result.args?.answer ? { ...result, args: { ...result.args, answer: undefined } } : result;
      assert.deepEqual(strip(route(entry.english, { ...entry, language: code })), strip(entry.expect), `${code}: ${entry.english}`);
    }
  }
});

test('misheard wake words are dropped before a native command', () => {
  const { route } = require('./helpers/command-route.cjs');
  for (const [language, text] of [['pl', 'Hey Cortany, która godzina'], ['pl', 'Hikortany która godzina'], ['pl', 'hej kortano która godzina'],
    ['de', 'Hey Kortana, wie spät ist es'], ['es', 'oye cortana qué hora es'], ['fr', 'Dis Cortana, quelle heure est-il'], ['nl', 'hoi cortana hoe laat is het']]) {
    assert.equal(route(text, { language }).name, 'time', `${language}: ${text}`);
  }
  assert.equal(toEnglish('Cortina d’Ampezzo', 'es'), 'Cortina d’Ampezzo');
  // "cortan" (they cut) is a word, not a misheard Cortana.
  assert.equal(toEnglish('cortan la luz', 'es'), 'cortan la luz');
});
