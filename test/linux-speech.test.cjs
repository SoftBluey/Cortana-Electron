const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBindings, closestPhrase, defaultCapture } = require('../lib/linux-speech');
const { SpeechController } = require('../lib/speech-controller');

const tick = () => new Promise(resolve => setImmediate(resolve));
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };

function modelFolder(files = ['encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt']) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cortana-speech-test-'));
  for (const name of files) fs.writeFileSync(path.join(folder, name), '');
  return folder;
}

// Stands in for the worker process: records what it is told and lets a test reply.
function fixture({ modelDir = modelFolder(), autoReady = true } = {}) {
  const workers = [], events = [], diagnostics = [];
  const fork = (_script, args) => {
    const worker = Object.assign(new EventEmitter(), { args, sent: [], connected: true,
      send(message) { this.sent.push(message); if (autoReady && message.type === 'start') setImmediate(() => this.emit('message', { type: 'ready', id: message.id })); },
      reply(type, details = {}) { this.emit('message', { type, id: this.sent.findLast(message => message.type === 'start').id, ...details }); } });
    workers.push(worker);
    return worker;
  };
  const controller = new SpeechController({ loadBindings: () => createBindings({ modelDir, fork, capture: ['recorder', '--raw'] }),
    onlineConsent: async () => true, send: (channel, data) => events.push({ channel, data }), log: (stage, details) => diagnostics.push({ stage, ...details }) });
  return { controller, workers, events, diagnostics, modelDir };
}

test('transcripts a letter or two off snap to a listed phrase, others are left alone', () => {
  const wake = ['Hey Cortana', 'Cortana'];
  assert.equal(closestPhrase('hay cortana', wake), 'Hey Cortana');
  assert.equal(closestPhrase('Hey, Cortana!', wake), 'Hey Cortana');
  assert.equal(closestPhrase('Cortana.', wake), 'Cortana');
  for (const other of ['katana', 'hey cortana what time is it', 'corona', '']) assert.equal(closestPhrase(other, wake), null);
  const commands = ['mute', 'unmute', 'stop', 'snooze', 'snooze for five minutes', 'what time is it'];
  assert.equal(closestPhrase('Mute.', commands), 'mute');
  assert.equal(closestPhrase('unmute', commands), 'unmute');
  assert.equal(closestPhrase('What time is it?', commands), 'what time is it');
  assert.equal(closestPhrase('snooze for five minute', commands), 'snooze for five minutes');
  assert.equal(closestPhrase('set a timer', commands), null);
});

test('a spoken request starts the worker once, reports the transcript and releases the microphone', async () => {
  const f = fixture();
  const request = f.controller.startManual();
  await settle();
  const [worker] = f.workers;
  assert.deepEqual(worker.args, [f.modelDir, 'recorder', '--raw']);
  assert.deepEqual(worker.sent.map(message => [message.type, message.endless]), [['start', false]]);
  assert.deepEqual(f.events.map(event => event.channel), ['speech-ready']);
  worker.reply('result', { text: "What's the weather in Chicago?" });
  await request;
  assert.deepEqual(f.events.at(-1), { channel: 'speech-result', data: { final: true, text: "What's the weather in Chicago?" } });
  assert.deepEqual(worker.sent.map(message => message.type), ['start', 'stop']);
  assert.equal(JSON.stringify(f.diagnostics).includes('Chicago'), false, 'transcripts stay out of diagnostics');

  const second = f.controller.startManual();
  await settle();
  worker.reply('result', { text: 'tell me a joke' });
  await second;
  assert.equal(f.workers.length, 1, 'the loaded model is reused');
});

test('wake listening has no silence limit and only the wake phrase opens a request', async () => {
  const f = fixture();
  await f.controller.setWake(true);
  await new Promise(resolve => setTimeout(resolve, 1100));
  await settle();
  const [worker] = f.workers;
  assert.equal(worker.sent[0].endless, true);
  worker.reply('result', { text: 'katana is a sword' });
  await settle();
  assert.equal(f.events.some(event => event.channel === 'wake-activate'), false);
  worker.reply('result', { text: 'hay cortana' });
  await settle();
  assert.equal(f.events.some(event => event.channel === 'wake-activate'), true);
  assert.deepEqual(worker.sent.map(message => [message.type, message.endless]).slice(-2), [['stop', undefined], ['start', false]]);
  await f.controller.shutdown();
});

test('the microphone is read with parec, or with arecord where parec is not installed', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cortana-capture-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ['pulse', 'alsa', 'empty']) fs.mkdirSync(path.join(dir, name));
  fs.writeFileSync(path.join(dir, 'pulse', 'parec'), '');
  fs.writeFileSync(path.join(dir, 'alsa', 'arecord'), '');
  const chosen = (...names) => defaultCapture(names.map(name => path.join(dir, name)).join(':'))[0];
  assert.equal(chosen('alsa', 'pulse'), 'parec');
  assert.equal(chosen('empty', 'alsa'), 'arecord');
  assert.equal(chosen('empty'), 'parec');
  assert.deepEqual(defaultCapture(path.join(dir, 'alsa')).slice(1), ['-q', '-t', 'raw', '-f', 'S16_LE', '-r', '16000', '-c', '1']);
});

test('a missing model is reported before any process or microphone is started', async () => {
  const f = fixture({ modelDir: modelFolder(['tokens.txt']) });
  await f.controller.startManual();
  assert.equal(f.workers.length, 0);
  assert.match(f.events.at(-1).data, /offline speech model is missing.*ensure-speech-model/);
});

test('an unavailable microphone and silence are reported without claiming to listen', async () => {
  const f = fixture({ autoReady: false });
  const failed = f.controller.startManual();
  await settle();
  f.workers[0].reply('completed', { status: 10 });
  await failed;
  assert.match(f.events.at(-1).data, /microphone could not be opened.*default input device/);
  assert.equal(f.events.some(event => event.channel === 'speech-ready'), false);

  const quiet = f.controller.startManual();
  await settle();
  f.workers[0].reply('ready');
  await settle();
  f.workers[0].reply('completed', { status: 7 });
  await quiet;
  assert.match(f.events.at(-1).data, /TimeoutExceeded \(7\) without a final utterance/);
});

test('a worker that exits ends the request and the next request starts a new one', async () => {
  const f = fixture();
  const request = f.controller.startManual();
  await settle();
  f.workers[0].connected = false;
  f.workers[0].emit('exit', 1);
  await request;
  assert.equal(f.events.at(-1).channel, 'speech-error');
  const retry = f.controller.startManual();
  await settle();
  assert.equal(f.workers.length, 2);
  f.workers[1].reply('result', { text: 'hello' });
  await retry;
  assert.deepEqual(f.events.at(-1).data, { final: true, text: 'hello' });
});
