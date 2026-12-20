const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { createLocalSpeechHost, formatTranscript, stripWakePhrase } = require('../lib/local-speech');
const { inputConfig, downmix, recoverableCaptureError, createModelCache, wakeCommandStart } = require('../lib/local-speech-worker');
const { verifyModelFile, MODEL_FILES } = require('../lib/speech-model');
const { ensureSpeechModel, downloadModelFile } = require('../scripts/ensure-speech-model.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));

function fakeWorker() {
  const worker = { children: [], requests: [] };
  worker.fork = () => {
    const child = new EventEmitter();
    child.stdout = child.stderr = { resume() {} };
    child.postMessage = request => { worker.requests.push(request); child.request = request; };
    child.kill = () => {
      child.killed = true;
      setImmediate(() => { child.pid = undefined; child.emit('exit', 1); });
      return true;
    };
    worker.children.push(child);
    worker.child = child;
    setImmediate(() => { child.pid = 123; child.emit('spawn'); });
    return child;
  };
  worker.reply = (message, child = worker.child) => child.emit('message', { id: child.request.id, ...message });
  worker.end = (output, child = worker.child) => worker.reply({ type: 'end', output }, child);
  return worker;
}

const host = (worker, options) => createLocalSpeechHost({ fork: worker.fork, modelDirectory: 'fixture', wakeDirectory: 'wake', ...options });

test('consecutive local sessions reuse one warm process instead of reloading for every activation', async () => {
  const worker = fakeWorker(), speech = host(worker);
  const first = speech.capture().recognize({});
  await tick(); await tick();
  worker.end({ type: 'result', text: 'WHAT TIME IS IT', modelLoadMs: 3000 });
  assert.equal(await first, 'What time is it');
  const wake = speech.capture().listen({ onWake() {} });
  await tick();
  assert.equal(worker.child.request.command, 'wake');
  worker.reply({ type: 'wake' });
  worker.end({ type: 'result', text: "I'M LATE FOR MONDAY", modelLoadMs: 2 });
  assert.equal(await wake, "I'm late for Monday");
  assert.equal(worker.children.length, 1);
  assert.equal(speech.metrics.modelLoadMs, 2);
  const stopping = speech.shutdown();
  assert.deepEqual(worker.child.request, { command: 'shutdown' });
  worker.child.pid = undefined;
  worker.child.emit('exit', 0);
  await stopping;
  assert.equal(speech.running, false);
});

test('closing a session waits for the worker to confirm the microphone is released', async () => {
  const worker = fakeWorker(), speech = host(worker);
  const capture = speech.capture();
  const pending = capture.recognize({});
  await tick(); await tick();
  const sessionId = worker.child.request.id;
  let closed = false;
  const closing = capture.close().then(() => { closed = true; });
  assert.deepEqual(worker.child.request, { command: 'stop', id: sessionId });
  await tick();
  assert.equal(closed, false);
  worker.child.emit('message', { id: sessionId, type: 'end', output: { type: 'error', code: 'LOCAL_SPEECH_CANCELLED', message: 'Cancelled' } });
  await closing;
  await assert.rejects(pending, { code: 'LOCAL_SPEECH_CANCELLED' });
  assert.equal(worker.child.killed, undefined);
});

test('cancelling before a queued session starts never posts it or emits readiness', async () => {
  const worker = fakeWorker(), abort = new AbortController(), speech = host(worker);
  const pending = speech.capture().recognize({ signal: abort.signal, onReady: () => assert.fail('Stale readiness') });
  abort.abort();
  await assert.rejects(pending, { code: 'LOCAL_SPEECH_CANCELLED' });
  await tick(); await tick();
  assert.equal(worker.requests.length, 0);
});

test('cancelling behind a warm-up is immediate and does not bypass the active session', async () => {
  const worker = fakeWorker(), speech = host(worker);
  const warming = speech.warm();
  await tick();
  const capture = speech.capture();
  const cancelled = capture.recognize({});
  await capture.close();
  await assert.rejects(cancelled, { code: 'LOCAL_SPEECH_CANCELLED' });
  const next = speech.warm(true);
  await tick();
  assert.deepEqual(worker.requests.map(request => request.command), ['warm']);
  worker.end({ type: 'warm' });
  await warming;
  await tick();
  assert.equal(worker.requests[1].wake, true);
  worker.end({ type: 'warm' });
  await next;
});

test('a stalled wake startup is stopped, while a ready listener can keep waiting', async () => {
  const worker = fakeWorker(), speech = host(worker);
  const stalled = speech.run('wake', { timeout: 20 });
  await new Promise(resolve => setTimeout(resolve, 50));
  const id = worker.requests[0].id;
  assert.deepEqual(worker.requests.at(-1), { command: 'stop', id });
  worker.child.emit('message', { id, type: 'end', output: { type: 'error', message: 'Cancelled' } });
  await assert.rejects(stalled.result, { code: 'LOCAL_SPEECH_TIMEOUT' });
  const ready = speech.run('wake', { timeout: 20 });
  await tick();
  worker.reply({ type: 'ready', kind: 'wake' });
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(worker.requests.at(-1).command, 'wake');
  worker.reply({ type: 'wake' });
  worker.end({ type: 'result', text: 'HELLO' });
  assert.equal((await ready.result).text, 'Hello');
});

test('a failed microphone close waits for actual process exit before the next capture', async () => {
  const worker = fakeWorker(), speech = host(worker);
  const first = speech.run('recognize');
  await tick(); await tick();
  const child = worker.child;
  child.kill = () => { child.killed = true; return true; };
  const next = speech.run('recognize');
  worker.end({ type: 'error', code: 'LOCAL_INPUT_STOP_FAILED', message: 'Close failed' });
  await tick();
  assert.equal(child.killed, true);
  assert.equal(worker.children.length, 1);
  assert.equal(worker.requests.length, 1);
  child.emit('exit', 1);
  await assert.rejects(first.result, { code: 'LOCAL_INPUT_STOP_FAILED' });
  await tick(); await tick();
  assert.equal(worker.children.length, 2);
  worker.end({ type: 'result', text: 'HELLO' });
  await next.result;
});

test('a microphone press after a killed worker never exits fails within the stop deadline, then recovers on exit', { timeout: 5000 }, async () => {
  const { SpeechController } = require('../lib/speech-controller');
  const worker = fakeWorker(), speech = host(worker, { stopTimeout: 20 }), events = [];
  const controller = new SpeechController({ getEngine: () => 'sherpa-onnx', createLocalCapture: () => speech.capture(),
    send: (channel, data) => events.push({ channel, data }), log() {} });
  const stuck = speech.run('recognize');
  await tick(); await tick();
  const child = worker.child;
  child.kill = () => { child.killed = true; return true; };
  worker.end({ type: 'error', code: 'LOCAL_INPUT_STOP_FAILED', message: 'Close failed' });
  assert.equal(child.killed, true);
  await controller.startManual();
  assert.equal(events.at(-1).channel, 'speech-error');
  assert.equal(events.at(-1).data.code, 'LOCAL_SPEECH_STOP_FAILED');
  assert.doesNotMatch(events.at(-1).data.advice, /Windows speech language/);
  assert.equal(worker.children.length, 1);
  assert.equal(worker.requests.length, 1);
  child.emit('exit', 1);
  await assert.rejects(stuck.result, { code: 'LOCAL_INPUT_STOP_FAILED' });
  const next = controller.startManual();
  await tick(); await tick(); await tick();
  assert.equal(worker.children.length, 2);
  worker.reply({ type: 'ready', sampleRate: 16000, channels: 1, kind: 'recognize' });
  worker.end({ type: 'result', text: 'HELLO' });
  await next;
  assert.deepEqual(events.at(-1), { channel: 'speech-result', data: { final: true, text: 'Hello' } });
});

test('shutting down a local worker discards work queued for that lifetime', async () => {
  const worker = fakeWorker(), speech = host(worker);
  const running = speech.warm();
  await tick(); await tick();
  const queued = speech.warm(true);
  const shutdown = speech.shutdown();
  assert.deepEqual(worker.requests.at(-1), { command: 'shutdown' });
  worker.child.emit('exit', 0);
  await shutdown;
  await assert.rejects(running, { code: 'LOCAL_SPEECH_CANCELLED' });
  await assert.rejects(queued, { code: 'LOCAL_SPEECH_CANCELLED' });
  assert.equal(worker.children.length, 1);
  const fresh = speech.warm();
  await tick(); await tick();
  assert.equal(worker.children.length, 2);
  worker.end({ type: 'warm' });
  await fresh;
});

test('stale messages from an earlier session cannot reach a newer listener', async () => {
  const worker = fakeWorker(), speech = host(worker), partials = [];
  const first = speech.capture();
  const old = first.recognize({ onPartial: text => partials.push(`old:${text}`) });
  await tick(); await tick();
  const oldId = worker.child.request.id;
  const closing = first.close();
  worker.child.emit('message', { id: oldId, type: 'end', output: { type: 'error', code: 'LOCAL_SPEECH_CANCELLED', message: 'Cancelled' } });
  await closing; await old.catch(() => {});
  const current = speech.capture().recognize({ onPartial: text => partials.push(`new:${text}`) });
  await tick();
  worker.child.emit('message', { id: oldId, type: 'partial', text: 'OBSOLETE' });
  worker.reply({ type: 'partial', text: 'HELLO THERE' });
  worker.end({ type: 'result', text: 'HELLO THERE' });
  assert.equal(await current, 'Hello there');
  assert.deepEqual(partials, ['new:Hello there']);
});

test('a wedged stop or worker crash restarts the process for the next session', async () => {
  const worker = fakeWorker(), speech = host(worker, { stopTimeout: 20 });
  const capture = speech.capture();
  const pending = capture.recognize({});
  await tick(); await tick();
  await capture.close();
  await assert.rejects(pending, { code: 'LOCAL_SPEECH_STOP_FAILED' });
  assert.equal(worker.children[0].killed, true);
  const next = speech.capture().recognize({});
  await tick(); await tick();
  assert.equal(worker.children.length, 2);
  worker.child.emit('exit', 3);
  await assert.rejects(next, { code: 'LOCAL_SPEECH_WORKER_FAILED' });
});

test('a malformed native response stops the session and reports a protocol failure', async () => {
  const worker = fakeWorker(), speech = host(worker);
  const pending = speech.capture().recognize({});
  await tick(); await tick();
  const id = worker.child.request.id;
  worker.reply({ type: 'partial', text: { invalid: true } });
  assert.deepEqual(worker.child.request, { command: 'stop', id });
  worker.child.emit('message', { id, type: 'end', output: { type: 'error', code: 'LOCAL_SPEECH_CANCELLED', message: 'Cancelled' } });
  await assert.rejects(pending, { code: 'LOCAL_SPEECH_PROTOCOL' });
});

test('uppercase transducer output is shown as sentence-case dictation with names and acronyms kept', () => {
  assert.equal(formatTranscript('  WHAT TIME IS IT  '), 'What time is it');
  assert.equal(formatTranscript("REMIND ME ON FRIDAY THAT I'M TAKING THE PC TO MICROSOFT"),
    "Remind me on Friday that I'm taking the PC to Microsoft");
  assert.equal(formatTranscript('OPEN WINDOWS SETTINGS'), 'Open Windows settings');
  assert.equal(formatTranscript('I AM HOME AT 9 AM'), 'I am home at 9 am');
  assert.equal(formatTranscript('MAY I SET A TIMER IN MARCH'), 'May I set a timer in march');
  assert.equal(formatTranscript(''), '');
});

test('wake echoes and their partials produce no command while later words are preserved', () => {
  for (const echo of ['A cortana', 'Hay Cortana!', 'Hey', 'HAY COR', 'Cort', 'Tana', 'Hey, cor tana', 'Ay Kortana', 'Hay Ortana', 'Hay Kortaana']) {
    assert.equal(stripWakePhrase(echo), '', echo);
  }
  assert.equal(stripWakePhrase('Hay Cortana, what time is it'), 'what time is it');
  assert.equal(stripWakePhrase('A Cortana stop'), 'stop');
  assert.equal(stripWakePhrase('tell me about Cortana'), 'tell me about Cortana');
  assert.equal(stripWakePhrase('a timer for five minutes'), 'a timer for five minutes');
});

test('wake handoff prefers a brief acoustic pause but keeps a same-breath command', () => {
  const sampleRate = 16000;
  const phrase = new Float32Array(sampleRate).fill(0.2);
  const offset = 2 * sampleRate;
  const keyword = { start_time: 2, timestamps: [0.2, 0.5] };
  const direct = wakeCommandStart(keyword, [{ offset, samples: phrase }], offset + phrase.length, sampleRate);
  assert.equal(direct, offset + sampleRate / 2 - 640);
  const stale = wakeCommandStart({ timestamps: [0.1] }, [{ offset, samples: phrase }], offset + phrase.length, sampleRate);
  assert.equal(stale, offset + phrase.length - Math.round(sampleRate * 0.64));
  phrase.fill(0, 8960); // The audio remains quiet after the last token.
  const frames = [
    { offset, samples: phrase.subarray(0, 9600) },
    { offset: offset + 9600, samples: phrase.subarray(9600) },
  ];
  assert.equal(wakeCommandStart(keyword, frames, offset + phrase.length, sampleRate), offset + 8960);
  assert.equal(wakeCommandStart({ timestamps: [] }, frames, offset + phrase.length, sampleRate), offset + phrase.length);
  const staleTiming = { start_time: 0, timestamps: [0.12] };
  assert.equal(wakeCommandStart(staleTiming, frames, offset + phrase.length, sampleRate), offset + 8960);
});

test('the host asks the worker for its model and language and keeps non-English text as recognized', async () => {
  const worker = fakeWorker(), partials = [];
  const speech = host(worker, { modelId: 'nemotron-3.5-asr-streaming-multilingual', language: 'de' });
  const pending = speech.capture().recognize({ onPartial: text => partials.push(text) });
  await tick(); await tick();
  assert.equal(worker.child.request.modelId, 'nemotron-3.5-asr-streaming-multilingual');
  assert.equal(worker.child.request.language, 'de');
  worker.reply({ type: 'partial', text: 'Wie spät' });
  worker.end({ type: 'result', text: 'Wie spät ist es in New York?' });
  assert.equal(await pending, 'Wie spät ist es in New York?');
  assert.deepEqual(partials, ['Wie spät']);
});

test('a revised empty native hypothesis clears earlier partial text', async () => {
  const worker = fakeWorker(), speech = host(worker), partials = [];
  const wake = speech.capture().listen({ onPartial: text => partials.push(text) });
  await tick(); await tick();
  worker.reply({ type: 'wake' });
  worker.reply({ type: 'partial', text: 'WHAT' });
  worker.reply({ type: 'partial', text: '' });
  worker.end({ type: 'result', text: 'WHAT TIME IS IT' });
  await wake;
  assert.deepEqual(partials, ['What', '']);
});

test('models load once per process and a failed load can be retried', async () => {
  let loads = 0, fail = true;
  const cache = createModelCache(async () => {
    loads++;
    if (fail) { fail = false; throw new Error('missing'); }
    return { model: loads };
  });
  await assert.rejects(cache('recognizer', 'fixture'), /missing/);
  const [first, second] = await Promise.all([cache('recognizer', 'fixture'), cache('recognizer', 'fixture')]);
  assert.equal(first, second);
  assert.equal(loads, 2);
});

test('a recoverable startup discontinuity is reported and does not abort the microphone', async () => {
  const worker = fakeWorker(), warnings = [], speech = host(worker);
  const pending = speech.capture().recognize({ onWarning: warning => warnings.push(warning) });
  await tick(); await tick();
  worker.reply({ type: 'warning', code: 'XRUN', count: 1 });
  worker.end({ type: 'result', text: 'what time is it' });
  assert.equal(await pending, 'What time is it');
  assert.deepEqual(warnings, [{ code: 'XRUN', count: 1 }]);
  assert.equal(worker.child.killed, undefined);
  assert.equal(recoverableCaptureError({ code: 'XRUN' }), true);
  for (const code of ['INPUT_OVERFLOW', 'DEVICE_NOT_AVAILABLE', 'PERMISSION_DENIED', 'STREAM_INVALIDATED']) {
    assert.equal(recoverableCaptureError({ code }), false);
  }
});
test('capture uses a supported floating-point rate instead of assuming hardware supplies 16 kHz mono', () => {
  const config = inputConfig({
    getDefaultInputConfig: () => ({ sampleRate: 44100, channels: 2, sampleFormat: 'i16' }),
    getSupportedInputConfigs: () => [{ sampleFormat: 'f32', channels: 1, minSampleRate: 16000, maxSampleRate: 48000 }],
  }, 'fixture');
  assert.equal(config.sampleRate, 44100);
  assert.equal(config.channels, 1);
  const mono = downmix(new Float32Array([0.8, -0.2, 0.5, 0.1]), 2);
  assert.ok(mono.every(sample => Math.abs(sample - 0.3) < 1e-6));
  assert.throws(() => downmix(new Float32Array([NaN]), 1), { code: 'LOCAL_INPUT_FORMAT' });
  assert.throws(() => downmix(new Float32Array([1, 2, 3]), 2), { code: 'LOCAL_INPUT_FORMAT' });
});

async function directory(t) {
  const root = path.resolve(__dirname, '..', '.verification');
  await fs.mkdir(root, { recursive: true });
  const result = await fs.mkdtemp(path.join(root, 'local-speech-unit-'));
  t.after(() => fs.rm(result, { recursive: true, force: true }));
  return result;
}

test('model verification rejects truncation and same-size content corruption', async t => {
  const root = await directory(t);
  const file = path.join(root, 'fixture');
  const expected = { name: 'fixture', size: 3, sha256: crypto.createHash('sha256').update('abc').digest('hex') };
  await fs.writeFile(file, 'ab');
  await assert.rejects(verifyModelFile(file, expected), { code: 'LOCAL_MODEL_INVALID' });
  await fs.writeFile(file, 'abd');
  await assert.rejects(verifyModelFile(file, expected), { code: 'LOCAL_MODEL_INVALID' });
  await fs.writeFile(file, 'abc');
  await verifyModelFile(file, expected);
});

test('a failed model download retains existing bytes and removes only its temporary download', async t => {
  const root = await directory(t);
  const filename = path.join(root, MODEL_FILES[0].name);
  await fs.writeFile(filename, 'Keep the previous file');
  await assert.rejects(ensureSpeechModel({ directory: root, report() {},
    fetchFile: async () => new Response('', { status: 503 }) }), /HTTP 503/);
  assert.equal(await fs.readFile(filename, 'utf8'), 'Keep the previous file');
  assert.deepEqual(await fs.readdir(root), [MODEL_FILES[0].name]);
});

test('a slow model download may take longer than the response timeout while a stalled one is aborted', async t => {
  const root = await directory(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // Model AbortSignal.timeout on the mocked clock as well, so a total-duration limit would show up here.
  t.mock.method(AbortSignal, 'timeout', ms => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('timed out', 'TimeoutError')), ms);
    return controller.signal;
  });
  const file = { name: 'slow', size: 5, sha256: crypto.createHash('sha256').update('abcde').digest('hex'), url: 'https://example.invalid/slow' };
  const serve = (chunks, gap) => async (_url, { signal }) => {
    let sent = 0;
    return new Response(new ReadableStream({
      start(controller) { signal.addEventListener('abort', () => controller.error(signal.reason), { once: true }); },
      async pull(controller) {
        await new Promise(resolve => setTimeout(resolve, sent ? gap : 0));
        if (sent < chunks.length) controller.enqueue(new TextEncoder().encode(chunks[sent++]));
        else controller.close();
      },
    }));
  };
  const drive = async download => {
    let settled = false;
    const result = download.then(() => ({ ok: true }), error => ({ error })).finally(() => { settled = true; });
    for (let i = 0; i < 200 && !settled; i++) { await tick(); t.mock.timers.tick(10000); }
    return result;
  };
  // Five chunks 50 seconds apart: 200 seconds in total, well over the 180 second response timeout.
  assert.deepEqual(await drive(downloadModelFile(root, file, serve(['a', 'b', 'c', 'd', 'e'], 50000))), { ok: true });
  assert.equal(await fs.readFile(path.join(root, 'slow'), 'utf8'), 'abcde');
  await fs.rm(path.join(root, 'slow'));
  // A body that stops after its first chunk must still fail and leave no partial download behind.
  const stalled = await drive(downloadModelFile(root, file, serve(['a', 'b'], 1e9)));
  assert.match(stalled.error?.message, /stopped responding/);
  assert.deepEqual(await fs.readdir(root), []);
});
