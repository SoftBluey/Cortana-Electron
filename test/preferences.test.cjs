const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createWriter, validNotebook, migrateInterfaceSettings, migrateRecognitionSettings } = require('../lib/preferences');
const { normalizeEndpoint, isLoopback } = require('../lib/ai-endpoint');

test('legacy Windows dictation defaults to local English while explicit speech choices survive', () => {
  const legacy = { recognitionEngine: 'winrt', recognitionMode: 'dictation', heyCortana: false };
  const migrated = { ...legacy, recognitionEngine: 'sherpa-onnx' };
  assert.deepEqual(migrateRecognitionSettings(legacy, 'sherpa-onnx'), migrated);
  assert.equal(migrateRecognitionSettings(migrated, 'sherpa-onnx'), migrated);
  const explicit = { ...legacy, recognitionEngineSelected: true };
  assert.equal(migrateRecognitionSettings(explicit, 'sherpa-onnx'), explicit);
  assert.equal(migrateRecognitionSettings({ recognitionMode: 'commands' }, 'sherpa-onnx').recognitionEngine, 'winrt');
  assert.equal(migrateRecognitionSettings(legacy, 'winrt'), legacy);
});

test('ordered atomic writes preserve newest settings, including an absent Eva preference', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-test-'));
  try {
    const file = path.join(directory, 'settings.json'); const write = createWriter();
    await Promise.all(Array.from({ length: 30 }, (_, index) => write(file, JSON.stringify({ index, preferredVoice: 'Microsoft Eva Mobile' }))));
    assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), { index: 29, preferredVoice: 'Microsoft Eva Mobile' });
    assert.deepEqual(await fs.readdir(directory), ['settings.json']);
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});
test('a failed write does not poison future writes', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-test-'));
  try {
    const write = createWriter(); await assert.rejects(write(path.join(directory, 'missing', 'file'), 'old'));
    const filename = path.join(directory, 'file'); await write(filename, 'new'); assert.equal(await fs.readFile(filename, 'utf8'), 'new');
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});
test('Notebook rejects oversized data, invalid task shape, and duplicate IDs', () => {
  const task = { id: 'a', text: 'Remember this', done: false };
  assert.equal(validNotebook({ notes: '<script>plain text</script>', todos: [task], introduced: true }), true);
  for (const todos of [[{ ...task, done: 'yes' }], [task, task], [{ ...task, text: '' }]]) assert.equal(validNotebook({ notes: '', todos, introduced: false }), false);
  assert.equal(validNotebook({ notes: 'x'.repeat(20001), todos: [], introduced: false }), false);
});
test('Notebook accepts old profiles and rejects invalid new personal preferences', () => {
  const old = { notes: 'keep me', todos: [], introduced: true };
  assert.equal(validNotebook(old), true);
  const profile = { name: 'Bluey', home: 'Chicago', work: '', weatherCity: 'Chicago' };
  assert.equal(validNotebook({ ...old, profile }), true);
  assert.equal(validNotebook({ ...old, profile: { ...profile, name: 'x'.repeat(81) } }), false);
  assert.equal(validNotebook({ ...old, profile: { ...profile, home: 42 } }), false);
});
test('v8 restores troubleshooting-muted cues once and preserves subsequent mute choices and unrelated settings', () => {
  const old = { listeningSounds: false, preferredVoice: 'Microsoft Eva Mobile', unknownPreference: { kept: true } };
  const upgraded = migrateInterfaceSettings(old);
  assert.equal(upgraded.listeningSounds, true);
  assert.equal(upgraded.preferredVoice, old.preferredVoice);
  assert.deepEqual(upgraded.unknownPreference, old.unknownPreference);
  assert.equal(old.listeningSounds, false);
  upgraded.listeningSounds = false;
  assert.equal(migrateInterfaceSettings(upgraded).listeningSounds, false);
});
test('audio output changes do not invalidate input capture; changing the input does', () => {
  const { inputFingerprint } = require('../lib/audio-device-policy');
  const input = { kind: 'audioinput', deviceId: 'default', groupId: 'nvidia' };
  assert.equal(inputFingerprint([input]), inputFingerprint([input, { kind: 'audiooutput', deviceId: 'hp', groupId: 'hdmi' }]));
  assert.notEqual(inputFingerprint([input]), inputFingerprint([{ ...input, groupId: 'g733' }]));
});
test('Ollama root, v1 and full endpoints normalize identically', () => {
  for (const value of ['http://localhost:11434', 'http://localhost:11434/v1/', 'http://localhost:11434/v1/chat/completions']) {
    assert.equal(normalizeEndpoint(value).href, 'http://localhost:11434/v1/chat/completions');
  }
  assert.equal(normalizeEndpoint('http://127.0.0.1:11434/v1').pathname, '/v1/chat/completions');
});
test('compatible versioned API paths and query strings are preserved', () => {
  assert.equal(normalizeEndpoint('https://host.test/openai/v1?x=1').href, 'https://host.test/openai/v1/chat/completions?x=1');
  assert.equal(normalizeEndpoint('https://host.test/v1beta/openai').pathname, '/v1beta/openai/chat/completions');
  assert.throws(() => normalizeEndpoint('file:///file')); assert.throws(() => normalizeEndpoint('https://key:secret@host.test'));
});
test('offline local AI eligibility uses parsed loopback hosts, not hostname substrings', () => {
  for (const url of ['http://localhost:11434', 'http://127.0.0.1:1234', 'http://[::1]:11434']) assert.equal(isLoopback(url), true);
  for (const url of ['https://localhost.evil.test', 'https://openai.com.evil.test', 'invalid']) assert.equal(isLoopback(url), false);
});

test('selected speaker falls back while disconnected and returns when reconnected', async () => {
  const { createSpeakerOutput, validSpeakerId, speakersFrom } = require('../lib/audio-device-policy');
  const selected = 'a'.repeat(64);
  const speaker = { kind: 'audiooutput', deviceId: selected };
  assert.equal(validSpeakerId('default'), false);
  assert.deepEqual(speakersFrom([speaker, { ...speaker, deviceId: 'communications' }, { ...speaker, kind: 'audioinput' }]), [speaker]);

  const output = createSpeakerOutput();
  const audio = new EventTarget();
  audio.sinkId = '';
  audio.setSinkId = async sink => { audio.sinkId = sink; };
  audio.play = async () => {};
  output.updateDevices([speaker]);
  output.select(selected);
  await output.play(audio);
  assert.equal(audio.sinkId, selected);

  output.updateDevices([]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(audio.sinkId, '');
  assert.equal(output.selected, selected);

  output.updateDevices([speaker]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(audio.sinkId, selected);
});

test('a failed device switch falls back and a cancelled cue cannot play late', async () => {
  const { createSpeakerOutput } = require('../lib/audio-device-policy');
  const output = createSpeakerOutput();
  const unavailable = 'a'.repeat(64), connected = 'b'.repeat(64);
  const audio = new EventTarget();
  const played = [];
  let ready;
  audio.sinkId = connected;
  audio.setSinkId = async sink => {
    if (sink === unavailable) throw Error('Speaker went away');
    if (sink === connected) await new Promise(resolve => { ready = resolve; });
    audio.sinkId = sink;
  };
  audio.play = async () => played.push(audio.sinkId);
  audio.pause = () => {};
  output.select(unavailable);
  await output.play(audio);
  assert.deepEqual(played, ['']);
  output.stop(audio);

  output.select(connected);
  const delayed = output.play(audio);
  await new Promise(resolve => setImmediate(resolve));
  output.stop(audio);
  ready();
  await delayed;
  assert.deepEqual(played, ['']);
});

test('a paused cue retries when Chromium aborts switching its loaded player', async () => {
  const { createSpeakerOutput } = require('../lib/audio-device-policy');
  const output = createSpeakerOutput();
  const speaker = 'a'.repeat(64);
  const audio = new EventTarget();
  audio.sinkId = '';
  audio.paused = true;
  audio.readyState = 4;
  audio.currentTime = 1;
  audio.load = () => { audio.readyState = 0; audio.currentTime = 0; };
  audio.setSinkId = async sink => {
    if (audio.readyState) throw new DOMException('Switch aborted', 'AbortError');
    audio.sinkId = sink;
  };
  audio.play = async () => {
    assert.equal(audio.sinkId, speaker);
    assert.equal(audio.currentTime, 1);
  };
  output.select(speaker);
  assert.equal(await output.play(audio), true);
});

test('AI error statuses keep their specific advice when the body is not JSON', async () => {
  const http = require('node:http'), vm = require('node:vm');
  const source = require('node:fs').readFileSync(require.resolve('../main.js'), 'utf8');
  const handler = source.slice(source.indexOf('ipcMain.handle("ask-openai"'), source.indexOf("  ipcMain.on('set-assistant-shortcut-recording'"));
  let reply;
  const server = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(reply[0], { 'Content-Type': reply[2] }); res.end(reply[1]); }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let ask;
  vm.runInNewContext(handler, {
    ipcMain: { handle: (_name, fn) => { ask = fn; } }, http, https: require('node:https'), Buffer, setTimeout, clearTimeout,
    settings: { aiApiUrl: `http://127.0.0.1:${server.address().port}/api`, aiModel: 'fixture' }, DEFAULT_SETTINGS: { aiSystemPrompt: 'Be brief.' },
    normalizeEndpoint, isLoopback, AI_REQUEST_TIMEOUT_MS: 5000, AI_MAX_RESPONSE_BYTES: 1024,
    CortanaI18n: require('../lib/i18n'), localize: require('../lib/i18n').localize,
  });
  try {
    for (const [status, body, type, advice] of [[404, '404 page not found', 'text/plain', /could not use these settings/],
      [401, '<html>Unauthorized</html>', 'text/html', /did not accept/], [429, '<html>Slow down</html>', 'text/html', /usage limit/],
      [404, '{"error":"model not found"}', 'application/json', /could not use these settings/], [200, 'not json', 'text/plain', /Check your connection/]]) {
      reply = [status, body, type];
      const result = await ask({}, 'why is the sky blue');
      assert.equal(result.success, false, `${status} ${body}`);
      assert.match(result.error, advice, `${status} ${body}`);
    }
    reply = [200, JSON.stringify({ choices: [{ message: { content: ' Rayleigh scattering. ' } }] }), 'application/json'];
    assert.deepEqual({ ...await ask({}, 'why is the sky blue') }, { success: true, text: 'Rayleigh scattering.' });
  } finally { server.close(); }
});
