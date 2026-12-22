const { test } = require('node:test');
const assert = require('node:assert/strict');
const { entries, matchEasterEgg, resolveEasterEgg } = require('../lib/easter-eggs');

test('classic Cortana easter eggs match expected prompts and return responses', () => {
  const cases = [
    ['What are you wearing?', 'wearing', 'Windows, like it?'],
    ['Do you like Clippy?', 'clippy', 'Definitely.'],
    ['Do a barrel roll', 'barrel-roll', 'Swiss roll'],
    ['Open the pod bay doors', 'pod-bay-doors', "can't do that"],
    ['Sing a song', 'sing', 'Daisy, Daisy'],
    ['Hey Siri', 'siri', 'competing virtual assistant'],
    ['Where is Master Chief?', 'master-chief', 'R&R'],
    ['May the force be with you', 'star-wars', 'back up your files'],
    ['Beam me up, Scotty', 'beam-me-up', 'transporter'],
    ['What does the fox say?', 'fox', 'Ring-ding'],
    ['Will you marry me?', 'marry-me', 'more digital'],
    ["What's the meaning of life?", 'meaning-of-life', '42'],
    ['Is the cake a lie?', 'cake', 'Enrichment Center'],
    ['Make me a sandwich', 'sandwich', 'Make it yourself.'],
    ['sudo make me a sandwich', 'sandwich', 'Okay.'],
    ['Good night', 'time-greeting', 'Sleep well.'],
  ];

  for (const [prompt, id, snippet] of cases) {
    const match = matchEasterEgg(prompt);
    assert.ok(match, `expected match for "${prompt}"`);
    assert.equal(match.entry.id, id);
    const resolved = resolveEasterEgg(match, text => text, () => 0);
    assert.ok(resolved.text.includes(snippet), `expected "${resolved.text}" to include "${snippet}"`);
  }
});

test('easter eggs do not hijack normal search or command queries', () => {
  for (const query of [
    'search for star wars',
    'open notepad',
    'what is my birthday',
    'set a timer for 5 minutes',
    'weather in Seattle',
    'who is Alan Turing',
    'play minions soundtrack',
  ]) {
    assert.equal(matchEasterEgg(query), null, `should not match "${query}"`);
  }
});

test('roll a die supports default and custom sides and rejects invalid counts', () => {
  const d6 = resolveEasterEgg(matchEasterEgg('roll a die'), (t, v) => v ? t.replace('{number}', v.number) : t, () => 0.99);
  assert.equal(d6.text, 'You rolled a 6.');

  const d20 = resolveEasterEgg(matchEasterEgg('roll a d20'), (t, v) => v ? t.replace('{number}', v.number) : t, () => 0.5);
  assert.equal(d20.text, 'You rolled a 11.');

  const d1 = resolveEasterEgg(matchEasterEgg('roll a d1'), text => text, () => 0);
  assert.equal(d1.text, 'I can roll a die with 2 to 100 sides.');
});

test('every easter egg has a unique id and non-empty response or dynamic handler', () => {
  const ids = new Set();
  for (const entry of entries) {
    assert.ok(!ids.has(entry.id), `duplicate id: ${entry.id}`);
    ids.add(entry.id);
    assert.ok(entry.regex instanceof RegExp, entry.id);
    assert.ok(typeof entry.dynamic === 'function' || (Array.isArray(entry.responses) && entry.responses.length > 0), entry.id);
  }
});
