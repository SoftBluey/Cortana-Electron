const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { defaultVoice, resolveVoice, languageVoice, edgeVoice, EDGE_LANGUAGE_VOICES, waitForVoices } = require('../lib/voice-policy');
const CortanaI18n = require('../lib/i18n');
test('regular Zira takes priority over Desktop regardless of enumeration order', () => {
  const voices = [{ name: 'Microsoft Zira Desktop' }, { name: 'Microsoft David' }, { name: 'Microsoft Zira - English (United States)' }];
  assert.equal(defaultVoice(voices), voices[2]);
  assert.equal(resolveVoice(voices, 'Microsoft Zira'), voices[2]);
  assert.equal(resolveVoice(voices, 'Microsoft David'), voices[1]);
});
test('missing Zira still resolves an available voice without discarding custom preferences', () => {
  const voices = [{ name: 'Microsoft David' }];
  assert.equal(resolveVoice(voices, 'custom voice'), voices[0]);
  assert.equal(defaultVoice([]), null);
});

test('voice readiness waits for Windows and removes its event subscription', async () => {
  const synthesis = new EventTarget();
  let voices = [], listeners = 0;
  const add = synthesis.addEventListener.bind(synthesis), remove = synthesis.removeEventListener.bind(synthesis);
  synthesis.addEventListener = (...args) => { listeners++; add(...args); };
  synthesis.removeEventListener = (...args) => { listeners--; remove(...args); };
  synthesis.getVoices = () => voices;
  const ready = waitForVoices(synthesis);
  voices = [{ name: 'Microsoft Zira' }];
  synthesis.dispatchEvent(new Event('voiceschanged'));
  assert.equal(await ready, voices);
  assert.equal(listeners, 0);
});

test('voice readiness is bounded and can be cancelled before Windows responds', async () => {
  const synthesis = new EventTarget();
  synthesis.getVoices = () => [];
  const abort = new AbortController();
  const ready = waitForVoices(synthesis, { signal: abort.signal });
  abort.abort();
  assert.deepEqual(await ready, []);
  assert.deepEqual(await waitForVoices(synthesis, { timeout: 5 }), []);
  synthesis.getVoices = () => assert.fail('cancelled request must not enumerate voices');
  assert.deepEqual(await waitForVoices(synthesis, { signal: abort.signal }), []);
});

test('outside English the shipped default voices follow the app language; chosen voices stay', () => {
  const voices = [{ name: 'Microsoft Zira - English (United States)', lang: 'en-US' }, { name: 'Microsoft David', lang: 'en-US' }, { name: 'Microsoft Katja', lang: 'de-DE' }];
  assert.equal(resolveVoice(voices, 'Microsoft Zira'), voices[0]);
  assert.equal(edgeVoice('en-US-JennyNeural'), 'en-US-JennyNeural');
  CortanaI18n.use({}, 'de');
  try {
    assert.equal(resolveVoice(voices, 'Microsoft Zira'), voices[2]);
    assert.equal(resolveVoice(voices, voices[0].name), voices[2]);
    assert.equal(resolveVoice(voices, 'Microsoft Eva Mobile'), voices[2]);
    assert.equal(resolveVoice(voices, 'Microsoft David'), voices[1]);
    assert.equal(languageVoice(voices.slice(0, 2), 'Microsoft Zira'), null);
    assert.equal(languageVoice(voices.slice(0, 2), 'Microsoft Eva Mobile'), null);
    assert.equal(edgeVoice('en-US-JennyNeural'), 'de-DE-TanjaNeural');
    assert.equal(edgeVoice('en-GB-RyanNeural'), 'en-GB-RyanNeural');
  } finally { CortanaI18n.use({}, 'en'); }
  // main.js only synthesizes allowlisted voices and lists them in Settings.
  const main = fs.readFileSync(require.resolve('../main.js'), 'utf8');
  for (const voice of Object.values(EDGE_LANGUAGE_VOICES)) assert.equal(main.split(`"${voice}"`).length, 3, voice);
});
