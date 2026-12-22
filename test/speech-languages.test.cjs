const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { LANGUAGES } = require('../lib/i18n');
const { SPEECH_MODELS, ENGLISH_MODEL, MULTILINGUAL_MODEL, MODEL_ID, MODEL_FILES, speechModelFor, speechModelCache,
  legacySpeechModelCache, modelDirectory, modelSize, recognizerConfig } = require('../lib/speech-model');
const { downloadSpeechModel } = require('../lib/speech-download');
const { requestModel } = require('../lib/local-speech-worker');
const { stripWakePhrase, formatTranscript } = require('../lib/local-speech');
const { requestedModels } = require('../scripts/ensure-speech-model.cjs');
const packageJson = require('../package.json');

test('the speech manifest pins every model file and serves each app language exactly once', () => {
  assert.deepEqual(SPEECH_MODELS.flatMap(model => Object.keys(model.languages)).sort(), [...LANGUAGES].sort());
  assert.equal(ENGLISH_MODEL.id, MODEL_ID);
  assert.equal(ENGLISH_MODEL.files, MODEL_FILES);
  for (const model of SPEECH_MODELS) {
    assert.match(model.revision, /^[\da-f]{40}$/, model.id);
    assert.ok(model.url.endsWith(`/resolve/${model.revision}`), model.id);
    assert.ok(model.license, model.id);
    assert.equal(new Set(model.files.map(file => file.name)).size, model.files.length, model.id);
    for (const file of model.files) {
      assert.ok(Number.isSafeInteger(file.size) && file.size > 0, file.name);
      assert.match(file.sha256, /^[\da-f]{64}$/, file.name);
      // Files from other sources must name an immutable commit too.
      if (file.url) assert.match(file.url, /\/(?:v\d+\.\d+\.\d+|[\da-f]{40})\//, file.name);
    }
    assert.ok(model.files.some(file => file.name === 'LICENSE.txt'), model.id);
    const { transducer } = recognizerConfig('model', model).modelConfig;
    assert.deepEqual([transducer.encoder, transducer.decoder, transducer.joiner].map(file => path.basename(file)),
      model.files.slice(0, 3).map(file => file.name));
  }
  // Only bundled models are packaged; downloaded ones keep installers small.
  const resources = packageJson.build.extraResources.filter(entry => entry.from.startsWith('.speech-models/'));
  for (const model of SPEECH_MODELS) {
    const entry = resources.find(resource => resource.from === `.speech-models/${model.id}`);
    if (model.bundled) assert.deepEqual(entry?.filter, model.files.map(file => file.name), model.id);
    else assert.equal(entry, undefined, model.id);
  }
  assert.equal(Math.round(modelSize(MULTILINGUAL_MODEL) / 1e6), 682);
});

test('each app language selects its recognizer and stream language', () => {
  assert.equal(speechModelFor('en'), ENGLISH_MODEL);
  for (const [language, tag] of [['es', 'es-ES'], ['de', 'de-DE'], ['fr', 'fr-FR'], ['nl', 'nl-NL'], ['pl', 'pl-PL']]) {
    assert.equal(speechModelFor(language), MULTILINGUAL_MODEL, language);
    assert.deepEqual(requestModel({ modelId: MULTILINGUAL_MODEL.id, language }), { model: MULTILINGUAL_MODEL, tag });
  }
  assert.equal(speechModelFor('xx'), null);
  assert.equal(speechModelFor('__proto__'), null);
  // Older requests without a model keep the English recognizer and no stream option.
  assert.deepEqual(requestModel({}), { model: ENGLISH_MODEL, tag: '' });
  for (const request of [{ modelId: 'other' }, { modelId: MULTILINGUAL_MODEL.id, language: 'en' },
    { modelId: ENGLISH_MODEL.id, language: 'de' }, { language: { toString: () => 'en' } }]) {
    assert.throws(() => requestModel(request), { code: 'LOCAL_SPEECH_REQUEST' });
  }
  assert.equal(recognizerConfig('model').modelConfig.modelType, 'zipformer2');
  assert.deepEqual(requestedModels([]), []);
  assert.deepEqual(requestedModels(['--language=en']), []);
  assert.deepEqual(requestedModels(['--language=pl']), [MULTILINGUAL_MODEL]);
  assert.deepEqual(requestedModels(['--language=all']), [MULTILINGUAL_MODEL]);
  assert.throws(() => requestedModels(['--language=xx']), /Unknown speech language/);
});

test('downloaded models live in persistent per-user storage, outside the profile, cache and read-only resources', () => {
  assert.equal(speechModelCache({ platform: 'win32', env: { LOCALAPPDATA: 'C:\\Users\\Ana\\AppData\\Local' }, home: 'C:\\Users\\Ana' }),
    'C:\\Users\\Ana\\AppData\\Local\\Cortana Electron\\speech-models');
  assert.equal(speechModelCache({ platform: 'win32', env: {}, home: 'C:\\Users\\Ana' }),
    'C:\\Users\\Ana\\AppData\\Local\\Cortana Electron\\speech-models');
  assert.equal(speechModelCache({ platform: 'linux', env: { XDG_DATA_HOME: '/var/data/ana', XDG_CACHE_HOME: '/var/cache/ana' }, home: '/home/ana' }),
    '/var/data/ana/cortana-electron/speech-models');
  for (const XDG_DATA_HOME of [undefined, '', 'relative/data']) {
    assert.equal(speechModelCache({ platform: 'linux', env: { XDG_DATA_HOME, XDG_CACHE_HOME: '/var/cache/ana' }, home: '/home/ana' }),
      '/home/ana/.local/share/cortana-electron/speech-models');
  }
  assert.equal(legacySpeechModelCache({ platform: 'win32', env: {}, home: 'C:\\Users\\Ana' }), null);
  assert.equal(legacySpeechModelCache({ platform: 'linux', env: { XDG_CACHE_HOME: '/var/cache/ana' }, home: '/home/ana' }),
    '/var/cache/ana/cortana-electron/speech-models');
  for (const XDG_CACHE_HOME of [undefined, '', 'relative/cache']) {
    assert.equal(legacySpeechModelCache({ platform: 'linux', env: { XDG_CACHE_HOME }, home: '/home/ana' }),
      '/home/ana/.cache/cortana-electron/speech-models');
  }
  const cache = path.join(path.sep, 'data');
  assert.equal(modelDirectory(true, path.join(path.sep, 'app', 'resources'), MULTILINGUAL_MODEL, cache), path.join(cache, MULTILINGUAL_MODEL.id));
  assert.equal(modelDirectory(false, undefined, MULTILINGUAL_MODEL, cache), path.join(cache, MULTILINGUAL_MODEL.id));
  assert.equal(modelDirectory(true, path.join(path.sep, 'app', 'resources')), path.join(path.sep, 'app', 'resources', 'speech-models', MODEL_ID));
  assert.equal(modelDirectory(false, undefined, MULTILINGUAL_MODEL), path.resolve(__dirname, '..', '.speech-models', MULTILINGUAL_MODEL.id));
});

async function directory(t) {
  const root = path.resolve(__dirname, '..', '.verification');
  await fs.mkdir(root, { recursive: true });
  const result = await fs.mkdtemp(path.join(root, 'speech-download-unit-'));
  t.after(() => fs.rm(result, { recursive: true, force: true }));
  return result;
}

// A loopback fixture server stands in for Hugging Face; no test touches the network.
async function fixtureServer(t, files) {
  const requests = [];
  const server = http.createServer((request, response) => {
    requests.push(request.url);
    const body = files[request.url];
    if (body === undefined) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'content-length': Buffer.byteLength(body) }).end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { url: `http://127.0.0.1:${server.address().port}/model`, requests };
}

const entry = (name, content) => ({ name, size: Buffer.byteLength(content), sha256: crypto.createHash('sha256').update(content).digest('hex') });

test('a model download verifies every file, reports progress and skips files already in place', async t => {
  const root = await directory(t);
  const server = await fixtureServer(t, { '/model/encoder.onnx': 'encoder weights', '/model/tokens.txt': 'tokens' });
  const model = { id: 'fixture', url: server.url, files: [entry('encoder.onnx', 'encoder weights'), entry('tokens.txt', 'tokens')] };
  const stale = path.join(root, `encoder.onnx.download.${crypto.randomUUID()}`);
  await fs.writeFile(stale, 'half a file from an interrupted run');
  await fs.writeFile(path.join(root, 'tokens.txt'), 'tokens');
  const progress = [];
  await downloadSpeechModel(model, root, { onProgress: value => progress.push(value) });
  assert.deepEqual(server.requests, ['/model/encoder.onnx']);
  assert.deepEqual((await fs.readdir(root)).sort(), ['encoder.onnx', 'tokens.txt']);
  assert.equal(await fs.readFile(path.join(root, 'encoder.onnx'), 'utf8'), 'encoder weights');
  assert.deepEqual(progress.at(0), { received: 0, total: 15 });
  assert.deepEqual(progress.at(-1), { received: 15, total: 15 });
  assert.ok(progress.every((value, index) => !index || value.received >= progress[index - 1].received));
});

test('a corrupt installed file is replaced without leaving a copy in the cache', async t => {
  const root = await directory(t);
  const server = await fixtureServer(t, { '/model/encoder.onnx': 'encoder weights' });
  const model = { id: 'fixture', url: server.url, files: [entry('encoder.onnx', 'encoder weights')] };
  // Same size, wrong bytes: only the checksum can tell.
  await fs.writeFile(path.join(root, 'encoder.onnx'), 'encoder wEights');
  await fs.writeFile(path.join(root, `encoder.onnx.invalid.${crypto.randomUUID()}`), 'left by a crash');
  await downloadSpeechModel(model, root);
  assert.deepEqual(await fs.readdir(root), ['encoder.onnx']);
  assert.equal(await fs.readFile(path.join(root, 'encoder.onnx'), 'utf8'), 'encoder weights');
});

test('a model file with the wrong checksum is never installed', async t => {
  const root = await directory(t);
  const server = await fixtureServer(t, { '/model/encoder.onnx': 'tampered weight' });
  const model = { id: 'fixture', url: server.url, files: [entry('encoder.onnx', 'encoder weights')] };
  await assert.rejects(downloadSpeechModel(model, root), { code: 'LOCAL_MODEL_INVALID' });
  assert.deepEqual(await fs.readdir(root), []);
  const missing = { id: 'fixture', url: server.url, files: [entry('decoder.onnx', 'decoder')] };
  await assert.rejects(downloadSpeechModel(missing, root), /HTTP 404/);
  assert.deepEqual(await fs.readdir(root), []);
});

test('cancelling a model download stops the transfer and removes the partial file', async t => {
  const root = await directory(t);
  const controller = new AbortController();
  const model = { id: 'fixture', url: 'https://example.invalid/model', files: [entry('encoder.onnx', 'abcdef')] };
  const fetchFile = async (_url, { signal }) => new Response(new ReadableStream({
    start(stream) {
      stream.enqueue(new TextEncoder().encode('abc'));
      signal.addEventListener('abort', () => stream.error(signal.reason), { once: true });
    },
  }));
  const download = downloadSpeechModel(model, root, { fetchFile, signal: controller.signal,
    onProgress: ({ received }) => { if (received === 3) controller.abort(); } });
  await assert.rejects(download, { name: 'AbortError' });
  assert.deepEqual(await fs.readdir(root), []);
});

test('native wake greetings and their transcription variants are removed from the command', () => {
  const cases = [
    ['Hey Cortana, what time is it', 'what time is it'],
    ['¡Oye, Cortana! ¿Qué hora es?', '¿Qué hora es?'],
    ['Hola Cortana, pon un temporizador', 'pon un temporizador'],
    ['Hallo Cortana, wie spät ist es?', 'wie spät ist es?'],
    ['Hey Kortana. Wie wird das Wetter?', 'Wie wird das Wetter?'],
    ['Dis Cortana, quelle heure est-il ?', 'quelle heure est-il ?'],
    ['Hé Cortana, ouvre les paramètres', 'ouvre les paramètres'],
    ['Hoi Cortana, hoe laat is het?', 'hoe laat is het?'],
    ['Hé Cortana: zet een timer', 'zet een timer'],
    ['Hej Cortana, która godzina?', 'która godzina?'],
    ['Hej, Kortana. Włącz muzykę', 'Włącz muzykę'],
    ['Hej Cortano, która godzina?', 'która godzina?'],
    ['Hey Cortany, która godzina', 'która godzina'],
    ['Cortana, Ölwechsel notieren', 'Ölwechsel notieren'],
  ];
  for (const [heard, command] of cases) assert.equal(stripWakePhrase(heard), command, heard);
  for (const echo of ['Oye', 'Hola', 'Hallo', 'Dis', 'Hé', 'Hoi', 'Hej', 'Hola Cor', '¡Oye, Cortana!', 'Hej Kortana.', 'Kortána']) {
    assert.equal(stripWakePhrase(echo), '', echo);
  }
  // A word that only starts like the name, and ordinary greetings without it, are commands.
  // A greeting said after the whole wake phrase is the request itself.
  for (const [heard, command] of [['Oye Cortana, hola', 'hola'], ['HEY CORTANA HALO', 'HALO'], ['Cortana. Hoi.', 'Hoi.'], ['Hey Cortana, hallo', 'hallo']]) {
    assert.equal(stripWakePhrase(heard), command, heard);
  }
  for (const command of ['Cortanas Tipps zeigen', 'Hallo, wie geht es dir?', 'Hola, ¿qué tal?', 'cuéntame de Cortana']) {
    assert.equal(stripWakePhrase(command), command, command);
  }
});

test('transcripts in other languages keep the model\'s own casing and punctuation', () => {
  assert.equal(formatTranscript('  Über das Wetter in München?  ', 'de'), 'Über das Wetter in München?');
  assert.equal(formatTranscript('Kot i pies', 'pl'), 'Kot i pies');
  assert.equal(formatTranscript('éteins la lumière', 'fr'), 'éteins la lumière');
  assert.equal(formatTranscript('', 'es'), '');
  assert.equal(formatTranscript('WHAT TIME IS IT', 'en'), 'What time is it');
  assert.equal(formatTranscript('WHAT TIME IS IT'), 'What time is it');
});
