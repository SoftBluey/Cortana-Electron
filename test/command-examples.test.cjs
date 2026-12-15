const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { route } = require('./helpers/command-route.cjs');

// Example commands quoted in the interface must work in each translation: the n-th quoted command in a
// translated message has to reach the same handler as the n-th one in the English message, with the same
// time, period, duration and level. Names, places and other user content may be localized.
const folder = path.join(__dirname, '..', 'locales');
const english = JSON.parse(fs.readFileSync(path.join(folder, 'en.json'), 'utf8'));
const quoted = text => [...text.matchAll(/[“„«‘‚»"]\s?([^“”„«»‘’‚"]+?)\s?[”“»«’‘"]/g)].map(match => match[1].replace(/\{(\w+)\}/g, 'Books'));
const fixed = { now: '2026-10-09T12:00:00' };
const SAME_ARGS = ['when', 'period', 'ms', 'level', 'recurrence', 'unsupportedPeriod'];
const pick = args => Object.fromEntries(SAME_ARGS.filter(name => args && Object.hasOwn(args, name)).map(name => [name, args[name]]));

for (const file of fs.readdirSync(folder).filter(name => name !== 'en.json' && name.endsWith('.json'))) {
  const language = file.slice(0, -5);
  test(`quoted example commands work in ${language}`, () => {
    const messages = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
    for (const [key, value] of Object.entries(messages)) {
      if (!value || !/[“"]/.test(key)) continue;
      const examples = quoted(key), translated = quoted(value);
      examples.forEach((example, index) => {
        const expected = route(example, fixed);
        if (expected.kind === 'none' || /^small-talk|^wrapper/.test(expected.name)) return;
        assert.ok(index < translated.length, `${language}: "${value}" lost the example “${example}”`);
        const actual = route(translated[index], { ...fixed, language });
        assert.equal(actual.name, expected.name, `${language}: “${translated[index]}” should work like “${example}” (${key})`);
        assert.deepEqual(pick(actual.args), pick(expected.args), `${language}: “${translated[index]}” should mean the same as “${example}” (${key})`);
      });
    }
  });
}
