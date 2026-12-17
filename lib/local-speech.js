const path = require('node:path');

function validSpeechInputId(value) {
  return typeof value === 'string' && value.length <= 2048 && !/[\x00-\x1f\x7f]/.test(value);
}

function localSpeechError(code, message, advice) {
  return Object.assign(new Error(message), { code, advice: advice ||
    'Check Voice settings and the selected microphone. Typed commands are still available.' });
}

// English KWS spots "Cortana"; the command recognizer may also hear a native greeting before it:
// hey/hay (en), oye/hola (es), hallo (de), dis/hé (fr), hé/hoi (nl), hej (pl), and their spellings.
// Polish addresses her as "Cortano" (vocative); the recognizer also writes "Cortany".
const WAKE_PREFIX = '(?:a|ay|hay|he|hé|hey|hej|ei|ey|oye|oie|hola|ola|hallo|halo|dis|hoi)';
const WAKE_PHRASE = new RegExp(`^[\\s¡¿"'“„«]*(?:${WAKE_PREFIX}[\\s,]+)?[ck]?or[\\s-]*t?[aá]{1,2}n{1,2}[aáoy](?![\\p{L}\\p{N}])[\\s,.!?;:…-]*`, 'iu');
const NAME_FRAGMENT = '(?:[ck]or(?:[\\s-]*ta?n?)?|tana)?[\\s\\p{P}]*$';
const WAKE_FRAGMENT = new RegExp(`^[\\s¡¿"'“„«]*(?:${WAKE_PREFIX}[\\s,]*)?${NAME_FRAGMENT}`, 'iu');
const NAME_ECHO = new RegExp(`^[\\s\\p{P}]*${NAME_FRAGMENT}`, 'iu');

function stripWakePhrase(text) {
  const heard = String(text || '').trim();
  const command = heard.replace(WAKE_PHRASE, '').trim();
  // Streaming hypotheses can consist of only the first word or syllables of the wake phrase.
  // Once the whole phrase was heard, a greeting after it ("Hey Cortana, hola") is the command.
  return (command === heard ? WAKE_FRAGMENT : NAME_ECHO).test(command) ? '' : command;
}

const PROPER_WORDS = new Map(Object.entries({
  i: 'I', "i'm": "I'm", "i've": "I've", "i'll": "I'll", "i'd": "I'd",
  cortana: 'Cortana', windows: 'Windows', microsoft: 'Microsoft', bing: 'Bing', xbox: 'Xbox',
  monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday',
  friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday', january: 'January',
  february: 'February', april: 'April', june: 'June', july: 'July', august: 'August',
  september: 'September', october: 'October', november: 'November', december: 'December',
  pc: 'PC', tv: 'TV', usb: 'USB', ok: 'OK',
}));

// The English transducer emits uppercase tokens. Present them as dictated text
// rather than shouting, while keeping obvious names and acronyms recognizable.
// Other languages use a model that already writes cased, punctuated text, which is kept.
function formatTranscript(text, language = 'en') {
  if (language !== 'en') return String(text || '').trim();
  const words = String(text || '').trim().replace(/\s+/g, ' ').toLowerCase().split(' ').filter(Boolean)
    .map(word => {
      const match = word.match(/^([^a-z0-9']*)([a-z0-9']+)([^a-z0-9']*)$/);
      if (!match) return word;
      const replacement = PROPER_WORDS.get(match[2]);
      return replacement ? match[1] + replacement + match[3] : word;
    });
  const sentence = words.join(' ');
  return sentence.replace(/^([^A-Za-z0-9]*)([a-z])/, (_match, prefix, letter) => prefix + letter.toUpperCase());
}

const NON_TERMINAL = ['ready', 'wake', 'partial', 'warning'];

function validOutput(command, output) {
  if (!output || typeof output !== 'object') return false;
  if (output.type === 'result') return ['recognize', 'wake', 'wave', 'wake-wave'].includes(command) &&
    typeof output.text === 'string' && !!output.text.trim() && output.text.length <= 4096;
  if (output.type === 'wake-test') return command === 'wake-wave' && output.detected === false;
  if (output.type === 'warm') return command === 'warm';
  if (output.type === 'hold-ended') return command === 'hold';
  if (output.type === 'capture-test') return ['capture-probe', 'wake-probe'].includes(command) &&
    Number.isInteger(output.frames) && output.frames > 0 && Number.isInteger(output.packets) && output.packets > 0;
  if (output.type === 'inputs') return command === 'inputs' && Array.isArray(output.inputs) && output.inputs.length <= 128 &&
    output.inputs.every(input => input && validSpeechInputId(input.id) && input.id &&
      typeof input.label === 'string' && input.label.length <= 256 && typeof input.isDefault === 'boolean');
  return false;
}

const stillClosing = () => localSpeechError('LOCAL_SPEECH_STOP_FAILED', 'The previous local speech process is still closing.',
  'Try again in a moment. If this repeats, restart Cortana.');

// Owns one long-lived utility process with the recognition (and optional wake)
// models loaded. Sessions are serialized, so only one microphone stream exists.
class LocalSpeechHost {
  constructor({ fork, modelDirectory, wakeDirectory, modelId, language = 'en', idleMs = 0, stopTimeout = 3000 }) {
    Object.assign(this, { fork, modelDirectory, wakeDirectory, modelId, language, idleMs, stopTimeout });
    this.child = null;
    this.spawned = null;
    this.exited = Promise.resolve();
    this.terminating = false;
    this.shutdownTask = null;
    this.lifetime = 0;
    this.nextId = 1;
    this.sessions = new Map();
    this.queue = Promise.resolve();
    this.pending = 0;
    this.idleTimer = null;
    this.metrics = null;
  }

  get running() { return !!this.child; }

  ensureChild() {
    if (this.child) return this.spawned;
    const child = this.child = this.fork(path.join(__dirname, 'local-speech-worker.js'), [], {
      serviceName: 'Cortana local speech', stdio: 'pipe',
    });
    let resolveExit;
    this.exited = new Promise(resolve => { resolveExit = resolve; });
    this.spawned = new Promise((resolve, reject) => {
      child.once('spawn', () => {
        child.stdout?.resume();
        child.stderr?.resume();
        resolve();
      });
      child.once('error', () => reject(localSpeechError('LOCAL_SPEECH_WORKER_FAILED', 'The local speech process could not start.')));
      child.once('exit', () => reject(localSpeechError('LOCAL_SPEECH_WORKER_FAILED', 'The local speech process stopped while starting.')));
    });
    this.spawned.catch(() => {});
    child.on('message', message => this.dispatch(child, message));
    child.once('exit', code => {
      if (this.child === child) {
        this.child = null;
        this.spawned = null;
        this.terminating = false;
      }
      for (const session of [...this.sessions.values()]) {
        if (session.child !== child) continue;
        session.failure ||= localSpeechError('LOCAL_SPEECH_WORKER_FAILED',
          `The local speech process stopped unexpectedly (exit ${code}).`,
          'Try again. If this repeats, repair the local speech components or choose Windows recognition in Voice settings.');
        session.settle();
      }
      resolveExit();
    });
    return this.spawned;
  }

  kill() {
    const child = this.child;
    if (!child || this.terminating) return this.exited;
    this.terminating = true;
    const terminate = () => { try { child.kill(); } catch (_) {} };
    if (child.pid === undefined) child.once('spawn', terminate);
    else terminate();
    return this.exited;
  }

  dispatch(child, message) {
    const session = message && typeof message === 'object' ? this.sessions.get(message.id) : null;
    if (!session || session.child !== child || this.terminating) return;
    try {
      if (message.type === 'end') {
        const output = message.output;
        if (output?.type === 'error' && typeof output.message === 'string' && output.message.length <= 2048) {
          const error = localSpeechError(typeof output.code === 'string' ? output.code : 'LOCAL_SPEECH_FAILED',
            output.message, typeof output.advice === 'string' ? output.advice.slice(0, 1024) : undefined);
          if (error.code === 'LOCAL_INPUT_STOP_FAILED') {
            // A failed close cannot acknowledge release. Wait for the process to exit.
            session.failure = error;
            void this.kill();
            return;
          }
          session.failure ||= error;
        } else if (validOutput(session.command, output)) session.output = output;
        else session.failure ||= localSpeechError('LOCAL_SPEECH_PROTOCOL', 'Invalid local speech response.');
        session.settle();
        return;
      }
      if (session.stopping || !NON_TERMINAL.includes(message.type)) {
        if (!session.stopping) throw localSpeechError('LOCAL_SPEECH_PROTOCOL', 'Invalid local speech response.');
        return;
      }
      session.message(message);
    } catch (error) { session.stop(error); }
  }

  scheduleIdle() {
    clearTimeout(this.idleTimer);
    this.idleTimer = null;
    if (this.pending || !this.idleMs || !this.child) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (!this.pending) void this.shutdown().catch(() => {});
    }, this.idleMs);
    this.idleTimer.unref?.();
  }

  run(command, { deviceId = '', waveFile, signal, onReady = () => {}, onPartial = () => {},
    onWarning = () => {}, onWake = () => {}, timeout = 35000, wake } = {}) {
    const host = this;
    const id = this.nextId++;
    const lifetime = this.lifetime;
    let resolveResult, rejectResult, resolveDone, timer, stopTimer, settled = false;
    const result = new Promise((resolve, reject) => { resolveResult = resolve; rejectResult = reject; });
    const done = new Promise(resolve => { resolveDone = resolve; });
    result.catch(() => {});
    const previous = this.queue;
    let releaseQueue;
    const released = new Promise(resolve => { releaseQueue = resolve; });
    this.queue = previous.then(() => released);
    this.pending++;
    clearTimeout(this.idleTimer);
    this.idleTimer = null;
    const abort = () => session.stop();
    const session = {
      command, child: null, posted: false, stopping: false, activated: false, output: null, failure: null,
      settle() {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(stopTimer);
        signal?.removeEventListener('abort', abort);
        host.sessions.delete(id);
        host.pending--;
        if (session.failure) rejectResult(session.failure);
        else if (session.output) {
          if (typeof session.output.text === 'string') session.output.text = formatTranscript(session.output.text, host.language);
          if (Number.isFinite(session.output.modelLoadMs)) host.metrics = { command,
            modelLoadMs: session.output.modelLoadMs, firstPartialMs: session.output.firstPartialMs ?? null,
            decodingMs: session.output.decodingMs ?? null, audioSeconds: session.output.audioSeconds ?? null,
            memoryMiB: Number.isFinite(session.output.memory) ? session.output.memory / 1048576 : null };
          resolveResult(session.output);
        } else rejectResult(localSpeechError('LOCAL_SPEECH_WORKER_FAILED', 'The local speech process stopped without a result.',
          'Repair the local speech components, or choose Windows recognition in Voice settings.'));
        resolveDone();
        releaseQueue();
        host.scheduleIdle();
      },
      stop(error = localSpeechError('LOCAL_SPEECH_CANCELLED', 'Local speech was cancelled.')) {
        if (settled || session.stopping) return;
        session.stopping = true;
        session.failure ||= error;
        if (!session.posted) { session.settle(); return; }
        try { session.child.postMessage({ command: 'stop', id }); } catch (_) {}
        // A wedged native capture is terminated so the device cannot stay open.
        stopTimer = setTimeout(() => {
          session.failure = localSpeechError('LOCAL_SPEECH_STOP_FAILED', 'The local speech process did not stop in time and was restarted.');
          if (host.child === session.child) void host.kill();
        }, host.stopTimeout);
      },
      message(message) {
        if (message.type === 'ready') {
          if (command === 'wake' && !session.activated && message.kind === 'wake') clearTimeout(timer);
          onReady({
            inputLabel: typeof message.inputLabel === 'string' ? message.inputLabel.slice(0, 256) : '',
            inputDeviceId: typeof message.inputDeviceId === 'string' ? message.inputDeviceId.slice(0, 256) : '',
            inputInterfaceType: typeof message.inputInterfaceType === 'string' ? message.inputInterfaceType.slice(0, 32) : '',
            sampleRate: message.sampleRate, channels: message.channels, source: message.source, kind: message.kind,
          });
        } else if (message.type === 'wake') {
          if (session.activated || !['wake', 'wake-wave'].includes(command)) throw localSpeechError('LOCAL_SPEECH_PROTOCOL', 'Invalid local speech response.');
          session.activated = true;
          onWake();
          if (command === 'wake') armTimer(35000);
        } else if (message.type === 'partial') {
          if (typeof message.text !== 'string' || message.text.length > 4096) throw localSpeechError('LOCAL_SPEECH_PROTOCOL', 'Invalid local speech response.');
          onPartial(formatTranscript(message.text, host.language));
        } else if (message.type === 'warning') {
          if (!['XRUN', 'REALTIME_DENIED'].includes(message.code) || !Number.isInteger(message.count) || message.count < 1) {
            throw localSpeechError('LOCAL_SPEECH_PROTOCOL', 'Invalid local speech response.');
          }
          onWarning({ code: message.code, count: message.count });
        }
      },
    };
    function armTimer(ms) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!session.posted && host.child === session.child) void host.kill();
        session.stop(localSpeechError('LOCAL_SPEECH_TIMEOUT', 'Local speech timed out without a complete request.'));
      }, ms);
    }
    if (!validSpeechInputId(deviceId)) session.failure = localSpeechError('LOCAL_INPUT_INVALID', 'The microphone selection is invalid.');
    if (signal?.aborted) session.failure ||= localSpeechError('LOCAL_SPEECH_CANCELLED', 'Local speech was cancelled.');
    signal?.addEventListener('abort', abort, { once: true });
    (async () => {
      // A killed worker that never exits must not hold this request forever.
      if (host.terminating && !await host.waitForExit(host.exited)) throw stillClosing();
      await previous;
      if (settled) return;
      if (host.shutdownTask) await host.shutdownTask;
      if (settled) return;
      if (lifetime !== host.lifetime) { session.stop(); return; }
      if (session.failure) { session.settle(); return; }
      if (host.terminating) throw stillClosing();
      // Wake startup is bounded too. Once capture is ready, the listener can wait indefinitely.
      armTimer(timeout);
      const spawned = host.ensureChild();
      session.child = host.child;
      host.sessions.set(id, session);
      await spawned;
      if (settled) return;
      if (session.failure || host.terminating) {
        session.failure ||= localSpeechError('LOCAL_SPEECH_WORKER_FAILED', 'The local speech process could not continue.');
        session.settle();
        return;
      }
      session.child.postMessage({ command, id, modelDirectory: host.modelDirectory, wakeDirectory: host.wakeDirectory,
        modelId: host.modelId, language: host.language, deviceId, waveFile, wake: wake === true });
      session.posted = true;
    })().catch(error => { session.failure ||= error; session.settle(); });
    return { result, done, stop: error => session.stop(error) };
  }

  warm(wake = false) {
    return this.run('warm', { wake, timeout: 120000 }).result;
  }

  capture(options = {}) {
    let task;
    const run = async (command, callbacks) => {
      task = this.run(command, { ...options, ...callbacks });
      return (await task.result).text;
    };
    return {
      run,
      recognize: callbacks => run('recognize', callbacks),
      listen: callbacks => run('wake', callbacks),
      hold: callbacks => run('hold', { timeout: 65000, ...callbacks }),
      async close() {
        if (!task) return;
        task.stop();
        await task.done;
      },
    };
  }

  async waitForExit(exited) {
    let timer;
    try {
      return await Promise.race([exited.then(() => true),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), this.stopTimeout); })]);
    } finally { clearTimeout(timer); }
  }

  shutdown() {
    if (this.shutdownTask) return this.shutdownTask;
    this.lifetime++;
    clearTimeout(this.idleTimer);
    this.idleTimer = null;
    for (const session of this.sessions.values()) session.stop();
    const child = this.child;
    if (!child) return Promise.resolve();
    const exited = this.exited;
    this.shutdownTask = (async () => {
      try { child.postMessage({ command: 'shutdown' }); } catch (_) {}
      if (await this.waitForExit(exited)) return;
      void this.kill();
      if (!await this.waitForExit(exited)) throw localSpeechError('LOCAL_SPEECH_STOP_FAILED', 'The local speech process did not exit.');
    })().finally(() => { this.shutdownTask = null; });
    return this.shutdownTask;
  }
}

function createLocalSpeechHost(options) {
  return new LocalSpeechHost(options);
}

// Short-lived tasks (inventory, fixtures, probes) use their own process so they
// never wait behind a long-running wake session.
async function runLocalSpeechTask(options, command, extra = {}) {
  const host = createLocalSpeechHost(options);
  try { return await host.run(command, { ...options, ...extra }).result; }
  finally { await host.shutdown(); }
}

async function getLocalSpeechInputs(options) {
  return (await runLocalSpeechTask(options, 'inputs', { timeout: 10000 })).inputs;
}

async function transcribeLocalWave(options) {
  return runLocalSpeechTask(options, 'wave');
}

async function transcribeWakeWave(options) {
  return runLocalSpeechTask(options, 'wake-wave');
}

async function probeLocalCapture(options, wake = false) {
  return runLocalSpeechTask(options, wake ? 'wake-probe' : 'capture-probe');
}

module.exports = { validSpeechInputId, localSpeechError, stripWakePhrase, formatTranscript,
  LocalSpeechHost, createLocalSpeechHost, getLocalSpeechInputs, transcribeLocalWave, transcribeWakeWave, probeLocalCapture };
