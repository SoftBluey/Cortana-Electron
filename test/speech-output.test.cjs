const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { localize, plural } = require('../lib/i18n');
const policy = require('../lib/voice-policy');
const { createSpeakerOutput } = require('../lib/audio-device-policy');
const CortanaI18n = require('../lib/i18n');
const source = fs.readFileSync(require.resolve('../renderer.js'), 'utf8');
const speech = source.slice(source.indexOf('let currentSpeechAudio ='), source.indexOf('function onActionFinished()'));
const startSpeechUI = source.slice(source.indexOf('function startSpeechUI()'), source.indexOf('function startSpeechRecognition()'));
const drumrollStart = source.indexOf('() =>', source.indexOf('handler', source.indexOf('regex: /^(drum ?roll)')));
const drumroll = source.slice(drumrollStart, source.indexOf('\n        }', drumrollStart) + 10);

function fixture(voiceTimeout = 2000) {
  const synthesis = new EventTarget(), utterances = [], errors = [], sent = [];
  let voices = [];
  synthesis.getVoices = () => voices;
  synthesis.cancel = () => {};
  synthesis.speak = utterance => utterances.push(utterance);
  const feedback = { hidden: true, dataset: {} }, message = { textContent: '' };
  const context = vm.createContext({
    localize, plural, AbortController, SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    window: { speechSynthesis: synthesis }, navigator: { onLine: false },
    CortanaVoicePolicy: { ...policy, waitForVoices: (synth, options) => policy.waitForVoices(synth, { timeout: voiceTimeout, ...options }) },
    resolveVoice: policy.resolveVoice, availableVoices: [], currentVoice: null,
    preferredVoiceName: 'Missing Eva Voice', pitch: 1, rate: 1, ttsEngine: 'edge',
    recordSpeechError: text => errors.push(text),
    document: { getElementById: id => id === 'speech-feedback' ? feedback : message },
    showAlertPanel: panel => { panel.hidden = false; panel.inert = false; },
    hideAlertPanel: panel => { panel.hidden = true; panel.inert = true; },
    ipcRenderer: { send: (...args) => sent.push(args), invoke: async () => ({ success: true }) },
    speakerOutput: createSpeakerOutput(), console, localize, plural, CortanaI18n,
  });
  vm.runInContext(speech, context);
  return { context, synthesis, utterances, errors, sent, feedback, message,
    voices(value) { voices = value; synthesis.dispatchEvent(new Event('voiceschanged')); } };
}

test('offline Edge fallback waits for a late Windows voice and preserves missing Eva choice', async () => {
  const f = fixture();
  const speaking = vm.runInContext("speak('Hello', () => { globalThis.finished = true; })", f.context);
  await new Promise(resolve => setImmediate(resolve));
  f.voices([{ name: 'Microsoft Zira' }]);
  await speaking;
  assert.equal(f.utterances.length, 1);
  assert.equal(f.utterances[0].voice.name, 'Microsoft Zira');
  assert.equal(f.context.preferredVoiceName, 'Missing Eva Voice');
  assert.equal(f.context.finished, undefined);
  f.utterances[0].onend();
  assert.equal(f.context.finished, true);
});

test('cancelling while voices load cannot speak or finish an obsolete reply', async () => {
  const f = fixture();
  const speaking = vm.runInContext("speak('Old reply', () => { globalThis.finished = true; })", f.context);
  await new Promise(resolve => setImmediate(resolve));
  vm.runInContext('cancelSpeechOutput()', f.context);
  f.voices([{ name: 'Microsoft Zira' }]);
  await speaking;
  assert.equal(f.utterances.length, 0);
  assert.equal(f.context.finished, undefined);
  assert.equal(f.feedback.hidden, true);
});

test('no local voices and playback errors produce actionable feedback without logging reply text', async () => {
  const f = fixture(5);
  await vm.runInContext("speak('Private reply content', () => { globalThis.finished = true; })", f.context);
  assert.equal(f.context.finished, true);
  assert.equal(f.feedback.hidden, false);
  assert.match(f.message.textContent, /No Windows voice/);
  assert.equal(f.feedback.dataset.settingsTarget, 'tts-engine-select');
  assert.equal(f.errors.some(error => error.includes('Private')), false);
  assert.equal(f.context.preferredVoiceName, 'Missing Eva Voice');
  f.voices([{ name: 'Microsoft Zira' }]);
  await vm.runInContext("speak('Another private reply')", f.context);
  f.utterances[0].onerror();
  assert.match(f.message.textContent, /could not play/);
  assert.equal(f.errors.some(error => error.includes('private')), false);
});

test('a failed Edge voice on Linux names the offline voice, not a Windows one', async () => {
  const f = fixture();
  f.context.navigator.onLine = true;
  f.context.edgeVoice = 'en-US-JennyNeural';
  f.context.window.cortana = { platform: 'linux' };
  f.context.ipcRenderer.invoke = async () => ({ success: false, error: 'Fixture synthesis failure' });
  f.voices([{ name: 'English (America)' }]);
  await vm.runInContext("speak('Linux fallback fixture')", f.context);
  assert.match(f.message.textContent, /Using your offline system voice for this reply/);
  assert.doesNotMatch(f.message.textContent, /Windows/);
});

test('an Edge media error and rejected play promise start only one local fallback', async () => {
  const f = fixture();
  f.context.navigator.onLine = true;
  f.context.edgeVoice = 'en-US-JennyNeural';
  f.context.window.cortana = { fileUrl: value => value };
  f.context.ipcRenderer.invoke = async channel => channel === 'synthesize-edge-tts'
    ? { success: true, filePath: 'fixture.mp3' } : { success: true };
  f.context.Audio = class {
    pause() {}
    play() { this.onerror(); return Promise.reject(Error('Fixture playback failure')); }
  };
  await vm.runInContext("speak('Edge fallback fixture')", f.context);
  await new Promise(resolve => setImmediate(resolve));
  f.voices([{ name: 'Microsoft Zira' }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.utterances.length, 1);
  assert.match(f.message.textContent, /Using your Windows voice for this reply/);
  assert.equal(f.context.edgeVoice, 'en-US-JennyNeural');
});

test('a drumroll interrupted by listening stops and cannot finish the newer request', async () => {
  const f = fixture();
  let finished = 0;
  const cue = () => Object.assign(new EventTarget(), {
    paused: true, currentTime: 0, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; },
  });
  const states = [];
  const element = { hidden: false, classList: { add() {} } };
  Object.assign(f.context, {
    assistantRequestGeneration: 1, speechUiGeneration: 0, firstRun: null, finishSpeakingTimeout: null, blurCleanupTimer: null,
    onActionFinished: () => finished++,
    displayAndSpeak: (text, callback) => callback(), drumrollSound: cue(), requestSound: cue(), onSound: cue(),
    setAlertListening() {}, setSpeechDiagnosticStatus() {}, playListeningSound() {}, hideSearchPanel() {},
    getIdleMessage: () => 'Hi!', stopSpeechVisualizer() {}, renderSpeechText() {}, paintSoundlines() {}, setInterval: () => 0, clearTimeout,
    micBtn: element, searchBar: element, recognitionEngine: 'sherpa-onnx', useListeningLetters: false,
    anim: { goToState: state => states.push(state) }, AnimationState: { LISTENING_BEGIN: 'listening' },
  });
  f.context.document.getElementById = () => element;
  vm.runInContext('function playCue(audio, { rewind = true, isCurrent } = {}) { void speakerOutput.play(audio, { rewind, isCurrent }); }', f.context);
  vm.runInContext(startSpeechUI, f.context);
  const play = vm.runInContext(`(${drumroll})`, f.context);
  const sound = f.context.drumrollSound;
  play();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sound.paused, false);
  sound.currentTime = 2;
  vm.runInContext('startSpeechUI()', f.context);
  assert.deepEqual(states, ['listening']);
  assert.equal(sound.paused, true);
  assert.equal(sound.currentTime, 0);
  sound.onended?.();
  assert.equal(finished, 0);
  // Settings, the Notebook or another query also start a newer request without listening.
  play();
  await new Promise(resolve => setImmediate(resolve));
  vm.runInContext('++assistantRequestGeneration', f.context);
  sound.onended();
  assert.equal(finished, 0);
  play();
  await new Promise(resolve => setImmediate(resolve));
  sound.onended();
  assert.equal(finished, 1);
});

test('speak routes Windows system TTS through synthesize-windows-tts when System Default resolves to a companion sink', async () => {
  const f = fixture();
  const invoked = [];
  f.context.window.cortana = { platform: 'win32', fileUrl: value => value };
  f.context.ipcRenderer.invoke = async (channel, payload) => {
    invoked.push({ channel, payload });
    if (channel === 'synthesize-windows-tts') return { success: true, filePath: 'routed.wav' };
    return { success: true };
  };
  const endedListeners = [];
  f.context.Audio = class {
    constructor() { this.sinkId = ''; }
    setSinkId(sink) { this.sinkId = sink; return Promise.resolve(); }
    play() {
      queueMicrotask(() => this.onended?.());
      return Promise.resolve();
    }
    pause() {}
    addEventListener(type, fn) { if (type === 'ended') endedListeners.push(fn); }
  };
  // Force speakerOutput.resolution().sinkId to report a companion-handsfree sink
  f.context.speakerOutput.resolution = () => ({ sinkId: 'a'.repeat(64), match: 'companion-handsfree', device: { label: 'Headset (Device A Hands-Free AG Audio)' } });
  f.voices([{ name: 'Microsoft Zira', lang: 'en-US' }]);
  await vm.runInContext("speak('Routed reply', () => { globalThis.finished = true; })", f.context);
  await new Promise(resolve => setImmediate(resolve));
  const ttsCall = invoked.find(entry => entry.channel === 'synthesize-windows-tts');
  assert.ok(ttsCall);
  assert.equal(ttsCall.payload.routed, true);
  assert.equal(f.utterances.length, 0);
  assert.equal(f.context.finished, true);
});

test('speak keeps Bluetooth reply routing hold active until playback finishes, while cancelSpeechOutput releases it', async () => {
  const f = fixture();
  let holdActive = true;
  let timerCleared = false;
  let capturedResetOptions = null;
  let audioEnded = null;

  f.context.window.cortana = { platform: 'win32', fileUrl: value => value };
  f.context.resetCaptureRouting = options => {
    capturedResetOptions = options;
    if (!options?.keepReplyHold) holdActive = false;
  };
  f.context.clearVoiceReplyHoldTimer = () => { timerCleared = true; };
  f.context.releaseVoiceReplyHold = () => { holdActive = false; };
  f.context.speakerOutput.resolution = () => holdActive
    ? { sinkId: 'b'.repeat(64), match: 'companion-handsfree', device: { label: 'Headset (Device A Hands-Free AG Audio)' } }
    : { sinkId: '', match: 'default', device: null };
  f.context.ipcRenderer.invoke = async channel => {
    if (channel === 'synthesize-windows-tts') return { success: true, filePath: 'held.wav' };
    return { success: true };
  };
  f.context.Audio = class {
    constructor() { this.sinkId = ''; }
    setSinkId(sink) { this.sinkId = sink; return Promise.resolve(); }
    play() { audioEnded = () => this.onended?.(); return Promise.resolve(); }
    pause() {}
    addEventListener() {}
  };
  f.voices([{ name: 'Microsoft Zira', lang: 'en-US' }]);

  await vm.runInContext("speak('Held reply', () => { globalThis.finished = true; })", f.context);
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(capturedResetOptions?.keepReplyHold, true);
  assert.equal(timerCleared, true);
  assert.equal(holdActive, true);
  assert.equal(f.context.finished, undefined);

  audioEnded();
  assert.equal(holdActive, false);
  assert.equal(f.context.finished, true);

  holdActive = true;
  vm.runInContext('cancelSpeechOutput()', f.context);
  assert.equal(holdActive, false);
});

test('a missing local recording falls back to the chosen Eva voice without a device error', async () => {
  const f = fixture();
  f.context.window.cortana = { platform: 'win32' };
  f.context.preferredVoiceName = 'Microsoft Eva Mobile';
  f.voices([{ name: f.context.preferredVoiceName, lang: 'en-US' }]);
  const calls = [];
  f.context.ipcRenderer.invoke = async (channel, value) => {
    calls.push([channel, value]);
    return { success: channel === 'tts-begin' };
  };
  await vm.runInContext("speak('The local time is 4:05 PM', undefined, 'clock')", f.context);
  assert.deepEqual(calls.map(([channel]) => channel), ['tts-begin', 'synthesize-windows-tts']);
  assert.equal(calls[1][1].evaPrompt, 'clock');
  assert.equal(calls[1][1].routed, false);
  assert.equal(f.utterances[0].text, 'The local time is 4 oh 5 P M');
  assert.equal(f.utterances[0].voice.name, f.context.preferredVoiceName);
  assert.equal(f.errors.length, 0);
  f.context.pitch = 1.3;
  await vm.runInContext("speak('Got it.')", f.context);
  assert.equal(calls.length, 4);
  assert.equal(calls[3][1].pitch, 1.3);
  assert.equal(f.utterances[1].pitch, 1.3);
});

test('cancelling a pending Eva reply releases its late file and never plays or finishes', async () => {
  const f = fixture();
  f.context.window.cortana = { platform: 'win32', fileUrl: value => value };
  f.context.preferredVoiceName = 'Microsoft Eva Mobile';
  f.voices([{ name: f.context.preferredVoiceName, lang: 'en-US' }]);
  const released = [];
  let pending;
  f.context.ipcRenderer.invoke = async (channel, value) => {
    if (channel === 'synthesize-windows-tts') return new Promise(resolve => { pending = resolve; });
    if (channel === 'release-tts-file') released.push(value);
    return { success: true };
  };
  const speaking = vm.runInContext("speak('Opening Calendar...', () => { globalThis.finished = true; })", f.context);
  await new Promise(resolve => setImmediate(resolve));
  vm.runInContext('cancelSpeechOutput()', f.context);
  pending({ success: true, filePath: 'obsolete.wav' });
  await speaking;
  assert.deepEqual(released, ['obsolete.wav']);
  assert.equal(f.context.finished, undefined);
  assert.equal(f.utterances.length, 0);
  assert.equal(f.errors.length, 0);
});
