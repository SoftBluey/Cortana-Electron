// Linux speech recognition for lib/speech-controller.js. The controller drives WinRT-shaped
// bindings; these classes give it the same surface, backed by an offline recognizer running in
// a child process (lib/linux-speech-worker.js) so model loading never blocks the interface.
const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');

const SpeechRecognitionResultStatus = { Success: 0, TopicLanguageNotSupported: 1, GrammarLanguageMismatch: 2,
  GrammarCompilationFailure: 3, AudioQualityFailure: 4, UserCanceled: 5, Unknown: 6, TimeoutExceeded: 7,
  PauseLimitExceeded: 8, NetworkFailure: 9, MicrophoneUnavailable: 10 };
const MODEL_FILES = ['encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt'];
// parec ships with pactl and records from PulseAudio or PipeWire's default input. Where it is not
// installed, arecord records the same raw audio from ALSA's default input.
function defaultCapture(searchPath = process.env.PATH || '') {
  const installed = name => searchPath.split(':').some(dir => dir && fs.existsSync(path.join(dir, name)));
  return installed('parec') || !installed('arecord')
    ? ['parec', '--raw', '--rate=16000', '--channels=1', '--format=s16le', '--latency-msec=100', '--client-name=Cortana']
    : ['arecord', '-q', '-t', 'raw', '-f', 'S16_LE', '-r', '16000', '-c', '1'];
}

const normalize = text => text.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// A list grammar returns its own phrases. Free-form recognition can be a letter or two off
// ("hay cortana"), so snap the transcript to a listed phrase when it is that close.
function closestPhrase(text, phrases) {
  const heard = normalize(text);
  let best = null;
  for (const phrase of phrases) {
    const wanted = normalize(phrase);
    const errors = distance(heard, wanted);
    if (errors <= Math.floor(wanted.length / 6) && (!best || errors < best.errors)) best = { phrase, errors };
  }
  return best ? best.phrase : null;
}

function createBindings({ modelDir, capture = defaultCapture(), fork = childProcess.fork,
  workerPath = path.join(__dirname, 'linux-speech-worker.js') }) {
  let worker = null;
  let nextId = 0;
  const sessions = new Map();

  // shortcut: the worker keeps the model (about 130 MB) loaded once speech has been used;
  // stop it after an idle period if that memory turns out to matter.
  function ensureWorker() {
    if (worker) return worker;
    const child = worker = fork(workerPath, [modelDir, ...capture], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const lost = () => {
      if (worker !== child) return;
      worker = null;
      for (const session of [...sessions.values()]) session.handle({ type: 'completed', status: SpeechRecognitionResultStatus.Unknown });
    };
    child.on('message', message => sessions.get(message?.id)?.handle(message));
    child.once('error', lost);
    child.once('exit', lost);
    return child;
  }

  class Session {
    constructor(recognizer) {
      this.recognizer = recognizer;
      this.id = ++nextId;
      this.results = new Set();
      this.completions = new Set();
      this.starting = null;
    }
    onResultGenerated(callback) { this.results.add(callback); return () => this.results.delete(callback); }
    onCompleted(callback) { this.completions.add(callback); return () => this.completions.delete(callback); }
    startAsync() {
      return new Promise((resolve, reject) => {
        this.starting = { resolve, reject };
        sessions.set(this.id, this);
        const constraints = this.recognizer.constraints.items;
        try { ensureWorker().send({ type: 'start', id: this.id, endless: constraints.some(constraint => constraint.tag === 'wake') }); }
        catch (error) { sessions.delete(this.id); reject(error); }
      });
    }
    handle(message) {
      const starting = this.starting;
      if (message.type === 'ready') { this.starting = null; starting?.resolve(); return; }
      if (message.type === 'result') {
        const phrases = this.recognizer.constraints.items.flatMap(constraint => constraint.phrases || []);
        const text = closestPhrase(message.text, phrases) || message.text;
        for (const callback of this.results) callback(this, { result: { status: SpeechRecognitionResultStatus.Success, confidence: 1, text } });
        return;
      }
      // 'error' and 'completed' both end the session.
      sessions.delete(this.id);
      this.starting = null;
      if (starting) {
        starting.reject(Object.assign(new Error(message.message || 'The microphone could not be opened.'),
          { advice: 'Check your default input device in the system sound settings, and that parec or arecord is installed.' }));
        return;
      }
      for (const callback of this.completions) callback(this, { status: message.status ?? SpeechRecognitionResultStatus.Unknown });
    }
    async cancelAsync() {
      const starting = this.starting;
      this.starting = null;
      starting?.reject(new Error('Speech operation cancelled'));
      if (sessions.delete(this.id) && worker?.connected) worker.send({ type: 'stop', id: this.id });
    }
  }

  class SpeechRecognizer {
    constructor() {
      this.constraints = { items: [], append(constraint) { this.items.push(constraint); } };
      this.currentLanguage = { languageTag: 'en-US' };
      this.continuousRecognitionSession = new Session(this);
    }
    async compileConstraintsAsync() {
      const missing = MODEL_FILES.filter(name => !fs.existsSync(path.join(modelDir, name)));
      if (missing.length) {
        throw Object.assign(new Error('The offline speech model is missing.'),
          { advice: 'Run "npm start" or "node scripts/ensure-speech-model.cjs" once with an internet connection to download it.' });
      }
      return { status: SpeechRecognitionResultStatus.Success };
    }
    close() { this.continuousRecognitionSession.cancelAsync().catch(() => {}); }
  }

  return {
    SpeechRecognizer, SpeechRecognitionResultStatus, SpeechRecognitionScenario: { Dictation: 0 },
    SpeechRecognitionTopicConstraint: class { constructor(scenario, tag) { this.scenario = scenario; this.tag = tag; } },
    SpeechRecognitionListConstraint: class { constructor(phrases, tag) { this.phrases = [...phrases]; this.tag = tag; } },
  };
}

module.exports = { createBindings, closestPhrase, defaultCapture };
