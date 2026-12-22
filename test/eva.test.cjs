const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const phrases = require('../lib/eva-phrases.json');
const { promptParts } = require('../lib/eva-prompts');
const { renderEva, wave, pcm } = require('../lib/eva-audio');
const { loadClips, verifyBank } = require('../lib/eva-bank');
const policy = require('../lib/voice-policy');

test('renderer and main agree on the English Eva gate and pronunciation', () => {
  const browser = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../lib/voice-policy'), 'utf8'), browser);
  for (const { isEva, evaPronunciation } of [policy, browser.CortanaVoicePolicy]) {
    const voice = { name: 'Microsoft Eva Mobile - English (United States)', lang: 'en-US' };
    assert.equal(isEva(voice, 'en'), true);
    assert.equal(isEva(voice, 'fr'), false);
    assert.equal(isEva({ ...voice, lang: 'en-GB' }, 'en'), false);
    assert.equal(isEva({ ...voice, name: 'Microsoft Zira' }, 'en'), false);
    assert.equal(evaPronunciation('7:05 AM. 12:00 p.m. 18:21. -1°C, 72°F and 15 mph.'),
      '7 oh 5 A M. 12 P M. 18:21. minus 1 degree Celsius, 72 degrees Fahrenheit and 15 miles per hour.');
    assert.equal(evaPronunciation('Version 1.4, model ABC-123, 12:345 PM.'), 'Version 1.4, model ABC-123, 12:345 PM.');
  }
});

test('every fixed response maps to one unique clip and the connection pair keeps its traced take', () => {
  for (const [id, line] of Object.entries(phrases)) {
    assert.deepEqual(promptParts(line).map(part => part.id), [Number(id)]);
  }
  const expected = [3100000119, 3100000120];
  assert.deepEqual(promptParts('I can’t connect at the moment. Try again in a little bit.').map(p => p.id), expected);
  assert.deepEqual(promptParts('Weather needs an internet connection.', 'offline').map(p => p.id), expected);
  assert.deepEqual(promptParts('Weather needs an internet connection.'), []);
  assert.equal(promptParts("Okay, what's your reminder?")[0].id, 3100000316);
  assert.deepEqual(promptParts('Not OK.'), []);
  assert.deepEqual(promptParts("I can connect at the moment."), []);
  assert.deepEqual(promptParts('The label is OK, 4.12.'), []);
});

test('phone cuts exclude example slots and keep actual names, times and dates intact', () => {
  for (const [text, hint, id, end, value] of [
    ['Opening Notepad...', undefined, 3100000373, 1440, 'Notepad...'],
    ['The local time is 7:09', 'clock', 3100000516, 1190, '7:09'],
    ["Today's date is Friday, May 1", undefined, 3100000519, 1440, 'Friday, May 1'],
    ["OK. I'll remind you to \"call Jo\" on Friday.", undefined, 3100000311, 2040, '"call Jo" on Friday.'],
    ['Your alarm is set for Monday, 9 AM.', undefined, 3100000021, 2640, 'Monday, 9 AM.'],
    ['Volume set to 41 percent.', 'volume', 9300000179, 2110, '41 percent.'],
  ]) {
    const parts = promptParts(text, hint);
    assert.deepEqual(parts.map(p => p.id || p.text), [id, value]);
    assert.equal(parts[0].end, end);
    assert.equal(parts[1].join, true);
  }
  assert.deepEqual(promptParts("It's 8 45 P M right now.").map(p => p.id || p.text), [3100000513, '8 45 P M', 3100000513]);
  assert.deepEqual(promptParts('The local time is 7:09'), []);
  assert.deepEqual(promptParts('Opening ...'), []);
});

function tone(level) {
  const data = Buffer.alloc(16000);
  for (let i = 0; i < data.length; i += 2) data.writeInt16LE(level, i);
  return wave(data);
}

test('recording, native middle and recording are assembled in order without multiple native calls', async () => {
  const calls = [];
  const result = await renderEva('Got it. Tea at 4.15 for Max. Sound good?', null,
    async text => { calls.push(text); return tone(2000); }, new AbortController().signal,
    async parts => parts.map(p => p.id ? tone(p.id === 3100000162 ? 1000 : 3000) : null));
  assert.deepEqual(calls, ['Tea at 4.15 for Max.']);
  const samples = pcm(result.wav);
  assert.deepEqual([200, 1400, 2600].map(ms => samples.readInt16LE(ms * 32)), [1000, 2000, 3000]);
  assert.equal(result.playbackRate, 1);
  const fixed = await renderEva("I'm listening.", null, assert.fail, new AbortController().signal, async () => [tone(1100)]);
  assert.equal(fixed.playbackRate, 1.09);
});

test('unknown text, corrupt data and cancelled slots never produce partial replies', async () => {
  const controller = new AbortController();
  assert.equal(await renderEva('No match', null, assert.fail, controller.signal, assert.fail), null);
  await assert.rejects(renderEva('OK.', null, assert.fail, controller.signal, async () => [Buffer.alloc(44)]), /PCM16/);
  await assert.rejects(renderEva('OK.', null, assert.fail, controller.signal, async () => [tone(0)]), /Empty/);
  await assert.rejects(renderEva('OK. Other words.', null, async () => {
    controller.abort();
    return tone(1200);
  }, controller.signal, async () => [tone(800)]), { name: 'AbortError' });
});

test('the source bank contains every authenticated clip and every mapped ID', async () => {
  assert.equal(await verifyBank(), 870);
  const index = require('../voice/eva/recordings/index.json');
  for (const id of Object.keys(phrases)) assert.ok(index[id], id);
});

test('Windows exposes Eva without installing a voice or duplicating a native entry', () => {
  const voices = [{ name: 'Microsoft Zira', lang: 'en-US' }];
  const list = policy.withEva(voices, 'win32', 'en');
  assert.equal(list.length, 2);
  assert.equal(list[1].bundled, true);
  assert.equal(policy.withEva(list, 'win32', 'en'), list);
  assert.equal(policy.withEva(voices, 'linux', 'en'), voices);
  assert.equal(policy.withEva(voices, 'win32', 'de'), voices);
  assert.equal(policy.defaultVoice(list), voices[0]);
});

test('a fabricated local index cannot authorize WAVs', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eva-fixture-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'index.json'), '{}');
  await assert.rejects(loadClips([{ id: 3100000119 }], undefined, root), /checksum/);
});
