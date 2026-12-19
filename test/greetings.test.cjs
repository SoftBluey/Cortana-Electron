const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const i18n = require('../lib/i18n');

const source = fs.readFileSync(require.resolve('../renderer.js'), 'utf8');
const greetingCode = source.slice(source.indexOf('const morningMessages ='), source.indexOf('function renderHomeGreeting'));

function greetings({ hour = 10, name = '', messages = {}, mode = 'random', specific = "What's on your mind?", custom = '' } = {}) {
  let draws = [];
  i18n.use(messages);
  try {
    const context = vm.createContext({
      localize: i18n.localize,
      english: { localize: text => text },
      notebookData: { profile: { name } },
      idleGreetingMode: mode,
      specificIdleGreeting: specific,
      customIdleGreeting: custom,
      Date: class { getHours() { return hour; } },
      Math: { floor: Math.floor, random() { assert.ok(draws.length, 'unexpected random draw'); return draws.shift(); } },
    });
    const pick = vm.runInContext(`${greetingCode}\ngetIdleMessage`, context);
    return (previous, ...values) => {
      draws = values;
      i18n.use(messages);
      try { return pick(previous); } finally { i18n.use(null); }
    };
  } finally { i18n.use(null); }
}

test('Standard rotates named and unnamed greetings for each local time period', () => {
  const morning = 'Good morning, Cortana Fan.';
  const afternoon = 'Good afternoon, Cortana Fan.';
  const evening = 'Good evening, Cortana Fan.';
  const night = 'Still up, Cortana Fan?';
  for (const [hour, expected] of [[0, night], [4, night], [5, morning], [11, morning],
    [12, afternoon], [16, afternoon], [17, evening], [21, evening], [22, night], [23, night]]) {
    const pick = greetings({ hour, name: '  Cortana Fan  ' });
    assert.equal(pick('', 0.75, 0.99), expected);
    assert.doesNotMatch(pick('', 0.75, 0), /Cortana Fan/);
    assert.equal(pick('', 0, 0.99), 'Hi, Cortana Fan. What can I do for you?');
    assert.equal(pick('', 0, 0), 'Hello there.');
  }
  const anonymous = greetings({ hour: 12, name: '  ' });
  assert.equal(anonymous('', 0.75, 0), 'Good afternoon.');
  assert.doesNotMatch(anonymous('', 0, 0.99), /{name}/);
});

test('Standard avoids immediately repeating text even when greeting keys translate alike', () => {
  const pick = greetings({ messages: {
    'Hello there.': 'Hej!', 'Hello!': 'Hej!', "I'm Cortana! I can help with your day.": 'Hej!',
  } });
  assert.equal(pick('', 0, 0), 'Hej!');
  assert.notEqual(pick('Hej!', 0, 0), 'Hej!');
  assert.notEqual(pick('Hej!', 0, 0.99), 'Hej!');
  assert.notEqual(pick('Good morning!', 0.75, 0), 'Good morning!');
});

test('Specific and Custom keep their saved text without rotating', () => {
  assert.equal(greetings({ mode: 'specific', name: 'Cortana Fan', messages: { "What's on your mind?": '¿En qué piensas?' } })('¿En qué piensas?'),
    '¿En qué piensas?');
  assert.equal(greetings({ mode: 'custom', name: 'Cortana Fan', custom: '  My own greeting.  ' })('My own greeting.'), 'My own greeting.');
  assert.equal(greetings({ mode: 'custom', custom: '  ', messages: { 'Hello!': '¡Hola!' } })(), '¡Hola!');
});

test('all shipped languages translate the Standard label and new greeting variants', () => {
  const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  assert.match(html, /<option value="random">Standard<\/option>/);
  for (const code of ['de', 'es', 'fr', 'nl', 'pl']) {
    const messages = require(`../locales/${code}.json`);
    for (const key of ['Standard', "How's your morning going?", 'Good afternoon.', "How's your day going?", 'How was your day?',
      "It's getting late.", 'Good morning, {name}.', 'Good afternoon, {name}.', 'Good evening, {name}.', 'Still up, {name}?']) {
      assert.ok(messages[key]?.trim(), `${code}: ${key}`);
    }
  }
});
