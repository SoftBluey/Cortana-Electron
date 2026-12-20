const { localize } = require('./i18n');
const { isBluetoothHandsFreeInput } = require('./audio-device-policy');

function errorDetails(error) {
  const message = String(error?.message || error);
  const code = error?.hresult ?? error?.code;
  const hresult = typeof code === 'number' && (error?.hresult !== undefined || code < 0 || code >= 0x80000000)
    ? `0x${(code >>> 0).toString(16).padStart(8, '0')}`
    : message.match(/0x[\da-f]{8}/i)?.[0];
  let advice = error?.advice || 'Check the default input device and installed Windows speech language.';
  if (/80070005|access.*denied/i.test(message + hresult)) advice = 'Enable microphone access and desktop app microphone access in Windows Privacy settings.';
  if (/80040154|class.*registered/i.test(message + hresult)) advice = 'The Windows speech component is missing or unavailable for this process architecture.';
  if (/80045509/i.test(message + hresult)) advice = 'Enable Online speech recognition in Windows, or select the WinRT built-in commands mode.';
  if (code === 'ONLINE_SPEECH_CONSENT_UNCONFIRMED') advice = 'Check Online speech recognition in Windows Speech privacy settings, or choose WinRT built-in commands in Cortana Settings.';
  if (/Unknown \(6\)/i.test(message)) advice = 'Windows recognition ended unexpectedly. Include package identity and window focus from speech diagnostics in your report.';
  if (/UserCanceled \(5\)/i.test(message)) advice = 'Windows ended recognition before returning words. This status can occur without you pressing Cancel. Include speech diagnostics in your report.';
  if (typeof error?.advice === 'string') advice = error.advice;
  return { message, hresult, code, advice, stack: error?.stack };
}

function speechFailure(error) {
  const details = error ? errorDetails(error) : { message: 'No speech was recognized.' };
  if (typeof details.code === 'string' && details.code.startsWith('LOCAL_')) {
    return { message: details.message, code: details.code, advice: details.advice };
  }
  return `${details.message} ${error ? details.advice : ''}`;
}

// Speech errors stay English in logs, diagnostics and the renderer's checks; translate the known ones where shown.
// Worker errors may carry a stage prefix such as "model-loading: ", which is kept as is.
function displayMessage(message) {
  const [, stage = '', text] = message.match(/^([a-z]+(?:-[a-z]+)*: )?([\s\S]*)$/);
  const known = {
    'This microphone has no supported floating-point audio format. Choose another microphone.': localize('This microphone has no supported floating-point audio format. Choose another microphone.'),
    'The microphone supplied an invalid audio buffer.': localize('The microphone supplied an invalid audio buffer.'),
    'The microphone supplied invalid audio samples.': localize('The microphone supplied invalid audio samples.'),
    'Invalid local speech request.': localize('Invalid local speech request.'),
    'Invalid local speech response.': localize('Invalid local speech response.'),
    'Local speech was cancelled.': localize('Local speech was cancelled.'),
    'Local speech recognition is available on Windows and Linux x64.': localize('Local speech recognition is available on Windows and Linux x64.'),
    'No speech was recognized. Try again or type your request.': localize('No speech was recognized. Try again or type your request.'),
    'Local speech timed out without a complete request.': localize('Local speech timed out without a complete request.'),
    'The selected microphone is unavailable. Choose a microphone in Voice settings.': localize('The selected microphone is unavailable. Choose a microphone in Voice settings.'),
    'Local speech could not process the microphone audio.': localize('Local speech could not process the microphone audio.'),
    'Local speech could not keep up with the microphone. Try again.': localize('Local speech could not keep up with the microphone. Try again.'),
    'The microphone stopped supplying audio. Check the selected input or reconnect it, then try again.': localize('The microphone stopped supplying audio. Check the selected input or reconnect it, then try again.'),
    'The local speech components could not start. Check the offline model and microphone.': localize('The local speech components could not start. Check the offline model and microphone.'),
    'Local speech is already listening.': localize('Local speech is already listening.'),
    'The local speech process could not start.': localize('The local speech process could not start.'),
    'The previous local speech process is still closing.': localize('The previous local speech process is still closing.'),
    'The local speech process stopped while starting.': localize('The local speech process stopped while starting.'),
    'The local speech process stopped without a result.': localize('The local speech process stopped without a result.'),
    'The local speech process did not stop in time and was restarted.': localize('The local speech process did not stop in time and was restarted.'),
    'The microphone selection is invalid.': localize('The microphone selection is invalid.'),
    'The previous local speech process is still closing.': localize('The previous local speech process is still closing.'),
    'The local speech process could not continue.': localize('The local speech process could not continue.'),
    'The local speech process did not exit.': localize('The local speech process did not exit.'),
    'The local speech backend is unavailable.': localize('The local speech backend is unavailable.'),
    'Local wake listening stopped without a keyword.': localize('Local wake listening stopped without a keyword.'),
    'Speech operation cancelled': localize('Speech operation cancelled'),
  };
  // The worker fills in 'native error' when the native capture gives no code.
  const native = code => code === 'native error' ? localize('native error') : code;
  const patterns = [
    [/^The offline speech model is missing (.+)\.$/, file => localize('The offline speech model is missing {file}.', { file })],
    [/^The offline speech model has an incomplete (.+)\.$/, file => localize('The offline speech model has an incomplete {file}.', { file })],
    [/^The offline speech model failed verification for (.+)\.$/, file => localize('The offline speech model failed verification for {file}.', { file })],
    [/^The local speech process stopped unexpectedly \(exit (.*)\)\.$/, code => localize('The local speech process stopped unexpectedly (exit {code}).', { code })],
    [/^The microphone could not be released normally \((.*)\)\. The local speech process is being closed\.$/,
      code => localize('The microphone could not be released normally ({code}). The local speech process is being closed.', { code: native(code) })],
    [/^The microphone could not continue \((.*)\)\. Check Windows microphone access and the selected input device\.$/,
      code => localize('The microphone could not continue ({code}). Check Windows microphone access and the selected input device.', { code: native(code) })],
    [/^The microphone could not continue \((.*)\)\. Check the microphone connection and the selected input device\.$/,
      code => localize('The microphone could not continue ({code}). Check the microphone connection and the selected input device.', { code: native(code) })],
    // WinRT wake failures; the status names are Windows enum names.
    [/^Wake session ended: (.*)$/, status => localize('Wake session ended: {status}', { status })],
    [/^Wake grammar compilation: (.*)$/, status => localize('Wake grammar compilation: {status}', { status })],
    [/^Speech operation timed out after (\d+)ms$/, timeout => localize('Speech operation timed out after {timeout}ms', { timeout })],
  ];
  if (Object.hasOwn(known, text)) return stage + known[text];
  for (const [pattern, format] of patterns) {
    const match = text.match(pattern);
    if (match) return stage + format(match[1]);
  }
  return message;
}

// Bound native calls and invalidate late results; aborting also cancels generated WinRT operations.
function bounded(operation, signal, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const abort = () => finish(reject, new Error('Speech operation cancelled'));
    const finish = (fn, value) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      fn(value);
    };
    const timer = setTimeout(() => finish(reject, new Error(`Speech operation timed out after ${timeout}ms`)), timeout);
    if (signal?.aborted) return abort();
    signal?.addEventListener('abort', abort, { once: true });
    Promise.resolve(operation).then(value => finish(resolve, value), error => finish(reject, error));
  });
}

// This small local grammar is an explicit offline mode, not free-form dictation. It is English only;
// other app languages use the Windows speech language's dictation (see effectiveMode).
const BUILT_IN_COMMANDS = [
  'what time is it', 'what is the time', 'what is the date', 'what day is it',
  'open downloads', 'open documents', 'open pictures', 'open music', 'open videos',
  'open desktop', 'open settings', 'open notepad', 'open calculator',
  'open notebook', 'show my notes', 'show my reminders', 'show my lists',
  'tell me a joke', 'hello', 'who are you', 'help',
  'my day', 'what is my name', 'show timers', 'volume status',
  'mute', 'unmute', 'play music', 'pause music', 'resume music', 'stop music',
  'what song is playing', 'what is playing', "what's playing", 'now playing',
  'next track', 'previous track', 'skip this song', 'skip song', 'play the next song',
  'set a timer for one minute', 'set a timer for five minutes',
  'set a timer for ten minutes', 'cancel timer',
  'stop timer', 'stop the timer', 'stop my timer',
  'which timer is ringing', 'what timer is ringing', 'which timer is going off', 'what timers are going off',
  'dismiss the alarm', 'please deactivate the alarm', 'dismiss timer', 'dismiss the timer', 'please deactivate the timer',
  'stop', 'stop the alarm', 'dismiss', 'dismiss the alert', 'snooze',
  'snooze for one minute', 'snooze for five minutes', 'snooze for ten minutes',
];

class SpeechController {
  constructor({ loadBindings, onlineConsent, send, log, getMode = () => 'dictation', getLanguage = () => 'en',
    getEngine = () => 'winrt', createLocalCapture, warmLocal, releaseLocal, getIdentity = () => null, getWindowState = () => null,
    onCaptureChange = () => {},
    waitForInputReady = null,
    holdWindowMs = process.platform === 'linux' ? 3500 : 5000,
    isBluetoothInput = ({ inputLabel, inputDeviceId, inputInterfaceType }) => isBluetoothHandsFreeInput(inputLabel, inputDeviceId, inputInterfaceType) }) {
    Object.assign(this, { loadBindings, onlineConsent, send, log, getMode, getLanguage, getEngine, createLocalCapture,
      warmLocal, releaseLocal, getIdentity, getWindowState, onCaptureChange, waitForInputReady, holdWindowMs, isBluetoothInput });
    this.localWarm = null;
    this.generation = 0;
    this.active = null;
    this.cleanup = Promise.resolve();
    this.wakeEnabled = false;
    this.paused = false;
    this.speaking = false;
    this.shuttingDown = false;
    this.retry = 0;
    this.retryTimer = null;
    this.bindings = null;
    this.loadError = null;
    this.wakeBlocked = false;
    this.captureState = { active: false, kind: 'idle', inputLabel: '' };
    this.holdContext = null;
    this.lastBluetoothCapture = null;
  }

  setCaptureState(active, kind = 'idle', inputLabel = '') {
    const next = {
      active: active === true,
      kind: active === true ? (kind || 'manual') : 'idle',
      inputLabel: active === true && typeof inputLabel === 'string' ? inputLabel : '',
    };
    const prev = this.captureState;
    if (prev.active === next.active && prev.kind === next.kind && prev.inputLabel === next.inputLabel) return;
    this.captureState = next;
    try { this.onCaptureChange({ ...next }); } catch (_) {}
  }

  initialize() {
    if (this.getEngine() === 'sherpa-onnx') {
      const available = typeof this.createLocalCapture === 'function';
      this.loadError = available ? null : errorDetails(new Error('The local speech backend is unavailable.'));
      if (available) this.preloadLocalModels();
      else this.log('local-backend-selected', { available, microphoneActive: false });
      return available;
    }
    if (this.bindings) return true;
    try {
      this.bindings = this.loadBindings();
      if (!this.bindings.SpeechRecognizer || !this.bindings.SpeechRecognitionResultStatus) throw new Error('Speech bindings are incomplete; run npm run generate-bindings.');
      this.loadError = null;
      this.log('bindings-ready', { microphoneActive: false });
      return true;
    } catch (error) {
      this.bindings = null;
      this.loadError = errorDetails(error);
      this.log('bindings-failed', this.loadError);
      return false;
    }
  }

  preloadLocalModels() {
    const wake = this.wakeEnabled;
    if (typeof this.warmLocal !== 'function' || (this.localWarm && (!wake || this.localWarm.wake))) return;
    // Enabling wake in Settings can warm the keyword model while capture is paused.
    const warm = this.localWarm = { wake };
    void Promise.resolve().then(() => {
      if (this.localWarm === warm && this.getEngine() === 'sherpa-onnx') return this.warmLocal(wake);
    }).then(details => {
      if (this.localWarm === warm) this.log('local-models-ready', { wake, modelLoadMs: Math.round(details?.modelLoadMs ?? 0),
        memoryMiB: Number.isFinite(details?.memory) ? Math.round(details.memory / 1048576) : null });
    }, error => {
      if (this.localWarm !== warm) return;
      this.localWarm = null;
      this.log('local-models-failed', errorDetails(error));
    });
  }

  // The English command grammar cannot match other languages, so they always use dictation.
  effectiveMode() {
    return this.getEngine() === 'sherpa-onnx' || this.getLanguage() !== 'en' ? 'dictation' : this.getMode();
  }

  capabilities() {
    const local = this.getEngine() === 'sherpa-onnx';
    return { winRTAvailable: !!this.bindings, error: this.loadError,
      state: this.active?.kind || 'idle', wakeEnabled: this.wakeEnabled, speaking: this.speaking,
      captureActive: this.captureState.active, captureInputLabel: this.captureState.inputLabel,
      holdActive: Boolean(this.holdContext),
      recognitionEngine: this.getEngine(), recognitionMode: this.effectiveMode(),
      packageIdentity: local ? null : this.getIdentity(), wakeBlocked: this.wakeBlocked, wakeAvailable: true };
  }

  hasActiveBluetoothHold() {
    return Boolean(this.holdContext);
  }

  statusName(status) {
    const enumeration = this.bindings?.SpeechRecognitionResultStatus || {};
    return Object.keys(enumeration).find(key => enumeration[key] === status) || String(status ?? 'unavailable');
  }

  captureDetails(context) {
    // Explicit fields keep window titles, hypotheses and transcripts out of logs.
    let windowState, packageIdentity = null;
    try { windowState = this.getWindowState(); } catch (_) {}
    try { if (this.getEngine() !== 'sherpa-onnx') packageIdentity = this.getIdentity(); } catch (_) {}
    return { packageIdentity: typeof packageIdentity === 'boolean' ? packageIdentity : null,
      windowVisible: typeof windowState?.visible === 'boolean' ? windowState.visible : null,
      windowFocused: typeof windowState?.focused === 'boolean' ? windowState.focused : null,
      windowMinimized: typeof windowState?.minimized === 'boolean' ? windowState.minimized : null,
      speechDetected: context.speechDetected === true,
      hypothesisGenerated: context.hypothesisGenerated === true,
      listeningMs: context.listeningAt === undefined ? null : Math.round(performance.now() - context.listeningAt) };
  }

  observeRecognizer(context) {
    context.subscriptions ||= [];
    const recognizer = context.recognizer;
    if (recognizer.onStateChanged) context.subscriptions.push(recognizer.onStateChanged((_sender, args) => {
      if (this.active !== context) return;
      if (args?.state === 5) context.speechDetected = true;
      this.log('winrt-state', { kind: context.kind, state: args?.state,
        stateName: ['Idle', 'Capturing', 'Processing', 'SoundStarted', 'SoundEnded', 'SpeechDetected', 'Paused'][args?.state] || 'Unavailable' });
    }));
    if (recognizer.onHypothesisGenerated) context.subscriptions.push(recognizer.onHypothesisGenerated(() => {
      if (this.active !== context || context.hypothesisGenerated) return;
      context.hypothesisGenerated = true;
      this.log('winrt-hypothesis', { kind: context.kind });
    }));
    if (recognizer.onRecognitionQualityDegrading) context.subscriptions.push(recognizer.onRecognitionQualityDegrading((_sender, args) => {
      if (this.active !== context) return;
      this.log('winrt-audio-quality', { problem: args?.problem });
    }));
  }

  async dispose(context) {
    if (!context) return;
    if (context.disposal) return context.disposal;
    context.abort.abort();
    context.disposal = (async () => {
      try {
        if (context.localCapture) {
          // Allow the host's three-second stop deadline and its exit fallback to finish.
          try { await bounded(context.localCapture.close(), null, 7000); }
          catch (error) { this.log('local-capture-close-failed', errorDetails(error)); throw error; }
        }
        if (context.session && context.sessionStarted && !context.sessionCompleted) {
          try { await bounded(context.session.cancelAsync(), null, 3000); }
          catch (error) { this.log('session-stop-failed', errorDetails(error)); }
        }
        // Let WinRT event delivery return before removing handlers or closing its
        // sender; teardown inside a callback can block the native event thread.
        await new Promise(resolve => setImmediate(resolve));
        for (const unsubscribe of context.subscriptions || []) {
          try { unsubscribe(); } catch (error) { this.log('unsubscribe-failed', errorDetails(error)); }
        }
        if (context.recognizer) {
          try { context.recognizer.close(); } catch (error) { this.log('recognizer-close-failed', errorDetails(error)); }
        }
        this.log('resources-released', { kind: context.kind });
      } finally {
        if (context.kind !== 'hfp-hold' && (!this.active || this.active === context)) this.setCaptureState(false);
      }
    })();
    return context.disposal;
  }

  async stop(resumeWake = true, reason = 'requested') {
    this.log('capture-stop', { reason, kind: this.active?.kind || 'idle', generation: this.generation });
    ++this.generation;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (reason !== 'tts-begin' && reason !== 'query-submit') this.lastBluetoothCapture = null;
    const context = this.active;
    this.active = null;
    const hold = this.holdContext;
    this.holdContext = null;
    if (hold) this.log('bluetooth-hfp-hold-end', { reason, inputLabel: hold.inputLabel || '' });
    // Disposal begins immediately, including aborting in-flight compilation.
    const disposal = this.dispose(context);
    const holdDisposal = this.dispose(hold);
    const cleanup = Promise.all([this.cleanup, disposal, holdDisposal]).then(() => undefined);
    // Report a failed release to this caller only; a kept rejection would block all later captures and replies.
    this.cleanup = cleanup.catch(() => {});
    try { await cleanup; }
    catch (error) {
      this.log('cleanup-failed', errorDetails(error));
      // The host holds the next capture until the old worker exits, or fails it if that exit stays overdue; the mic is not reopened early.
      if (resumeWake) this.scheduleWake();
      throw error;
    }
    if (resumeWake) this.scheduleWake();
  }

  scheduleWake() {
    if (!this.wakeEnabled || this.wakeBlocked || this.paused || this.speaking || this.shuttingDown || this.active || this.retryTimer) return;
    // Warm local models reopen capture in milliseconds; WinRT needs a longer settle.
    const base = this.getEngine() === 'sherpa-onnx' && this.retry === 0 ? 400 : 1000;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.startWake().catch(error => this.log('wake-start-failed', errorDetails(error)));
    }, Math.min(base * 2 ** this.retry, 30000));
  }

  async setWake(enabled) {
    this.wakeEnabled = enabled === true;
    this.retry = 0;
    this.wakeBlocked = false;
    if (this.wakeEnabled && this.getEngine() === 'sherpa-onnx') this.initialize();
    if (!this.wakeEnabled && this.active?.kind === 'wake') await this.stop(false);
    if (!this.wakeEnabled) {
      clearTimeout(this.retryTimer); this.retryTimer = null;
      this.send('hey-cortana-status', { enabled: false, reason: localize('Wake listening is off.') });
    }
    else if (this.paused) this.send('hey-cortana-status', { enabled: false,
      reason: localize('Wake listening is enabled, but paused while Settings is open or Windows is suspended.') });
    else this.scheduleWake();
  }

  async setPaused(paused) {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      await this.stop(false, 'navigation/suspend');
      if (this.wakeEnabled) this.send('hey-cortana-status', { enabled: false,
        reason: localize('Wake listening is paused while Settings is open or Windows is suspended.') });
    }
    else this.scheduleWake();
  }

  async startBluetoothHold() {
    if (this.paused || this.shuttingDown || !this.speaking || this.getEngine() !== 'sherpa-onnx' ||
      typeof this.createLocalCapture !== 'function' || !this.lastBluetoothCapture) return;
    const recent = Date.now() - this.lastBluetoothCapture.releasedAt <= this.holdWindowMs;
    const inputLabel = this.lastBluetoothCapture.inputLabel;
    this.lastBluetoothCapture = null;
    if (!recent) return;
    const localCapture = this.createLocalCapture();
    if (typeof localCapture?.hold !== 'function') return;
    const context = { kind: 'hfp-hold', abort: new AbortController(), localCapture, inputLabel };
    this.holdContext = context;
    let resolveReady;
    const ready = new Promise(resolve => { resolveReady = resolve; });
    this.log('bluetooth-hfp-hold-start', { inputLabel });
    void Promise.resolve().then(() => localCapture.hold({
      signal: context.abort.signal,
      onReady: () => {
        this.log('bluetooth-hfp-hold-ready', { inputLabel });
        resolveReady?.();
      },
    })).catch(error => {
      if (!context.abort.signal.aborted) {
        this.log('bluetooth-hfp-hold-failed', errorDetails(error));
      }
    }).finally(() => {
      resolveReady?.();
      if (this.holdContext === context) this.holdContext = null;
    });
    await Promise.race([ready, new Promise(resolve => setTimeout(resolve, 1500))]);
    if (this.holdContext === context && (!this.speaking || this.paused || this.shuttingDown)) {
      await this.stopBluetoothHold();
    }
  }

  async stopBluetoothHold() {
    const hold = this.holdContext;
    if (!hold) return;
    this.holdContext = null;
    this.log('bluetooth-hfp-hold-end', { reason: 'tts-end', inputLabel: hold.inputLabel || '' });
    const disposal = this.dispose(hold);
    const cleanup = Promise.all([this.cleanup, disposal]).then(() => undefined);
    this.cleanup = cleanup.catch(() => {});
    try { await cleanup; } catch (_) {}
  }

  async setSpeaking(speaking) {
    if (this.speaking === speaking) return;
    this.speaking = speaking;
    if (speaking) {
      await this.stop(false, 'tts-begin');
      if (this.wakeEnabled) this.send('hey-cortana-status', { enabled: false,
        reason: localize('Wake listening is paused during Cortana\'s spoken reply.') });
      if (this.speaking && !this.paused && !this.shuttingDown) {
        await this.startBluetoothHold().catch(() => {});
      }
    } else {
      this.lastBluetoothCapture = null;
      await this.stopBluetoothHold();
      this.scheduleWake();
    }
  }

  async startManual() {
    if (this.paused || this.shuttingDown) return;
    this.speaking = false;
    const stopping = this.stop(false, 'manual-start');
    const generation = this.generation;
    try { await stopping; } catch (error) { this.send('speech-error', errorDetails(error).advice); this.scheduleWake(); return; }
    if (generation !== this.generation || this.paused || this.shuttingDown) return;
    let context = { kind: 'manual', abort: new AbortController() };
    this.active = context;
    const valid = () => generation === this.generation && !this.paused && !this.shuttingDown;
    let result;
    let failure;
    try {
      if (!this.initialize()) throw new Error(this.loadError?.message || 'Speech is unavailable.');
      if (this.getEngine() === 'sherpa-onnx') {
        this.setCaptureState(true, 'manual', '');
        context.localCapture = this.createLocalCapture();
        result = await context.localCapture.recognize({
          signal: context.abort.signal,
          onReady: details => {
            if (!valid()) return;
            context.inputLabel = details?.inputLabel || '';
            context.inputDeviceId = details?.inputDeviceId || '';
            context.inputInterfaceType = details?.inputInterfaceType || '';
            context.bluetoothCheck ||= Promise.resolve()
              .then(() => this.isBluetoothInput({
                inputLabel: context.inputLabel,
                inputDeviceId: context.inputDeviceId,
                inputInterfaceType: context.inputInterfaceType,
              }))
              .catch(() => false);
            this.setCaptureState(true, 'manual', context.inputLabel);
            let readyEmitted = false;
            const emitReady = () => {
              if (readyEmitted || !valid() || this.active !== context) return;
              readyEmitted = true;
              context.listeningAt = performance.now();
              this.log('manual-listening', { engine: 'sherpa-onnx', sampleRate: details.sampleRate,
                channels: details.channels, source: details.source, ...this.captureDetails(context) });
              this.send('speech-ready', details);
            };
            if (typeof this.waitForInputReady === 'function') {
              void Promise.resolve(this.waitForInputReady({
                inputLabel: context.inputLabel,
                inputDeviceId: context.inputDeviceId,
                inputInterfaceType: context.inputInterfaceType,
                signal: context.abort.signal,
              })).catch(() => {}).then(emitReady);
            } else {
              emitReady();
            }
          },
          onPartial: text => {
            if (!valid()) return;
            if (text) context.speechDetected = context.hypothesisGenerated = true;
            this.send('speech-result', { final: false, text });
          },
          onWarning: details => {
            if (valid()) this.log('local-audio-warning', details);
          },
        });
      } else {
        const commands = this.effectiveMode() === 'commands';
        if (!commands && !await this.onlineConsent()) {
          const error = new Error('Cortana could not confirm that Windows Online speech recognition is enabled, so it did not open the microphone.');
          error.code = 'ONLINE_SPEECH_CONSENT_UNCONFIRMED';
          throw error;
        }
        if (!valid()) return;
        const b = this.bindings;
        const rec = context.recognizer = new b.SpeechRecognizer();
        this.observeRecognizer(context);
        rec.constraints.append(commands
          ? new b.SpeechRecognitionListConstraint(BUILT_IN_COMMANDS, 'commands')
          : new b.SpeechRecognitionTopicConstraint(b.SpeechRecognitionScenario.Dictation, 'dictation'));
        this.log('manual-compile', { language: rec.currentLanguage?.languageTag, mode: commands ? 'commands' : 'dictation', ...this.captureDetails(context) });
        const compilation = await bounded(rec.compileConstraintsAsync(context.abort.signal), context.abort.signal);
        if (!valid()) return;
        if (compilation.status !== b.SpeechRecognitionResultStatus.Success) throw new Error(`Speech compilation: ${this.statusName(compilation.status)} (${compilation.status})`);
        result = await this.recognizeContinuous(context, valid);
      }
    } catch (error) {
      failure = error;
      if (valid()) this.log('manual-failed', { ...errorDetails(error), ...this.captureDetails(context) });
    } finally {
      try { await this.dispose(context); } catch (error) { failure = error; }
      if (this.active === context) this.active = null;
    }
    if (!valid()) return;
    if (result) {
      const isBt = this.getEngine() === 'sherpa-onnx' && context.bluetoothCheck ? await context.bluetoothCheck : false;
      if (!valid()) return;
      if (isBt) {
        this.lastBluetoothCapture = { inputLabel: context.inputLabel, releasedAt: Date.now() };
      }
      this.send('speech-result', { final: true, text: result });
    }
    else this.send('speech-error', speechFailure(failure));
    this.scheduleWake();
  }

  async recognizeContinuous(context, valid) {
    const b = this.bindings;
    const session = context.session = context.recognizer.continuousRecognitionSession;
    let settleResult, settleError;
    const result = new Promise((resolve, reject) => { settleResult = resolve; settleError = reject; });
    // Attach rejection handling before native startup, which can fail or emit
    // completion before startAsync has returned.
    result.catch(() => {});
    context.subscriptions.push(session.onResultGenerated((_sender, args) => {
      if (!valid()) return;
      const recognized = args?.result;
      this.log('manual-result-generated', { status: recognized?.status, confidence: recognized?.confidence, textPresent: !!recognized?.text });
      if (recognized?.status !== b.SpeechRecognitionResultStatus.Success || !recognized.text?.trim()) return;
      // Submit the first final utterance. Never put transcripts into diagnostics.
      settleResult(recognized.text.trim());
    }));
    context.subscriptions.push(session.onCompleted((_sender, args) => {
      context.sessionCompleted = true;
      if (!valid()) return;
      this.log('manual-completed', { status: args?.status, statusName: this.statusName(args?.status), source: 'windows', ...this.captureDetails(context) });
      const error = new Error(`Speech session ended: ${this.statusName(args?.status)} (${args?.status}) without a final utterance.`);
      settleError(error);
    }));
    this.setCaptureState(true, 'manual', '');
    await bounded(session.startAsync(context.abort.signal), context.abort.signal);
    context.sessionStarted = true;
    if (!valid()) return;
    context.listeningAt = performance.now();
    this.log('manual-listening', { engine: 'winrt', mode: this.effectiveMode(), ...this.captureDetails(context) });
    this.send('speech-ready');
    return bounded(result, context.abort.signal, 30000);
  }

  async releaseLocalModels() {
    this.localWarm = null;
    if (typeof this.releaseLocal !== 'function') return;
    try { await bounded(this.releaseLocal(), null, 7000); }
    catch (error) { this.log('local-release-failed', errorDetails(error)); throw error; }
  }

  async engineChanged() {
    this.wakeBlocked = false;
    this.retry = 0;
    await this.stop(false, 'engine-change');
    if (this.getEngine() !== 'sherpa-onnx') await this.releaseLocalModels();
    else this.initialize();
    this.scheduleWake();
  }

  async wakeFailure(error, generation) {
    if (generation !== this.generation) return;
    this.retry++;
    this.wakeBlocked = this.retry >= 3;
    this.log('wake-failed', { ...errorDetails(error), attempt: this.retry, retryBlocked: this.wakeBlocked });
    this.send('hey-cortana-status', { enabled: false, reason: this.wakeBlocked
      ? localize('Wake listening stopped after repeated failures. Check speech diagnostics, then toggle it on to retry.') : displayMessage(errorDetails(error).message) });
    await this.stop(!this.wakeBlocked, 'wake-failure');
  }

  async startLocalWake() {
    const pendingGeneration = this.generation;
    await this.cleanup;
    if (pendingGeneration !== this.generation || this.active || !this.wakeEnabled || this.paused || this.speaking || this.shuttingDown) return;
    const generation = ++this.generation;
    const context = { kind: 'wake', abort: new AbortController(), triggered: false };
    this.active = context;
    const valid = () => generation === this.generation && !this.paused && !this.shuttingDown;
    this.send('hey-cortana-status', { enabled: false, reason: localize('Starting local wake listening...') });
    let result, failure;
    try {
      this.setCaptureState(true, 'wake', '');
      context.localCapture = this.createLocalCapture();
      result = await context.localCapture.listen({
        signal: context.abort.signal,
        onReady: details => {
          if (!valid()) return;
          context.inputLabel = details?.inputLabel || '';
          context.inputDeviceId = details?.inputDeviceId || '';
          context.inputInterfaceType = details?.inputInterfaceType || '';
          context.bluetoothCheck ||= Promise.resolve()
            .then(() => this.isBluetoothInput({
              inputLabel: context.inputLabel,
              inputDeviceId: context.inputDeviceId,
              inputInterfaceType: context.inputInterfaceType,
            }))
            .catch(() => false);
          this.setCaptureState(true, context.triggered ? 'manual' : 'wake', context.inputLabel);
          if (!context.triggered) {
            this.log('wake-listening', { engine: 'sherpa-onnx', sampleRate: details.sampleRate, channels: details.channels });
            this.send('hey-cortana-status', { enabled: true });
          } else {
            context.listeningAt = performance.now();
            this.send('speech-ready', details);
          }
        },
        onWake: () => {
          if (!valid() || context.triggered) return;
          context.triggered = true;
          context.kind = 'manual';
          this.setCaptureState(true, 'manual', this.captureState.inputLabel);
          this.retry = 0;
          this.log('wake-detected', { engine: 'sherpa-onnx' });
          this.send('wake-activate');
        },
        onPartial: text => {
          if (!valid() || !context.triggered) return;
          if (text) context.speechDetected = context.hypothesisGenerated = true;
          this.send('speech-result', { final: false, text });
        },
        onWarning: details => { if (valid()) this.log('local-audio-warning', details); },
      });
    } catch (error) {
      failure = error;
      if (valid()) this.log('local-wake-failed', errorDetails(error));
    } finally {
      try { await this.dispose(context); } catch (error) { failure = error; }
      if (this.active === context) this.active = null;
    }
    if (!valid()) return;
    if (!context.triggered) {
      await this.wakeFailure(failure || new Error('Local wake listening stopped without a keyword.'), generation);
      return;
    }
    if (result) {
      const isBt = this.getEngine() === 'sherpa-onnx' && context.bluetoothCheck ? await context.bluetoothCheck : false;
      if (!valid()) return;
      if (isBt) {
        this.lastBluetoothCapture = { inputLabel: context.inputLabel, releasedAt: Date.now() };
      }
      this.send('speech-result', { final: true, text: result });
    }
    else this.send('speech-error', speechFailure(failure));
    this.scheduleWake();
  }

  async startWake() {
    if (this.active || !this.wakeEnabled || this.wakeBlocked || this.paused || this.speaking || this.shuttingDown) return;
    if (this.getEngine() === 'sherpa-onnx') { await this.startLocalWake(); return; }
    if (!this.initialize()) {
      this.send('hey-cortana-status', { enabled: false, reason: localize('WinRT speech is unavailable. Check speech diagnostics.') });
      return;
    }
    const pendingGeneration = this.generation;
    await this.cleanup;
    if (pendingGeneration !== this.generation || this.active || !this.wakeEnabled || this.paused || this.speaking || this.shuttingDown) return;
    const generation = ++this.generation;
    const context = { kind: 'wake', abort: new AbortController(), subscriptions: [] };
    this.active = context;
    try {
      const b = this.bindings;
      const rec = context.recognizer = new b.SpeechRecognizer();
      this.observeRecognizer(context);
      // A local list grammar avoids streaming idle dictation to an online provider.
      rec.constraints.append(new b.SpeechRecognitionListConstraint(['Hey Cortana', 'Cortana'], 'wake'));
      const compilation = await bounded(rec.compileConstraintsAsync(context.abort.signal), context.abort.signal);
      if (generation !== this.generation) return;
      if (compilation.status !== b.SpeechRecognitionResultStatus.Success) throw new Error(`Wake grammar compilation: ${this.statusName(compilation.status)} (${compilation.status})`);
      const session = context.session = rec.continuousRecognitionSession;
      context.subscriptions.push(session.onResultGenerated((_sender, args) => {
        if (generation !== this.generation || context.triggered) return;
        const result = args?.result;
        if (result?.status !== b.SpeechRecognitionResultStatus.Success || !/^(hey\s+)?cortana[.!?]?$/i.test(result.text?.trim() || '')) return;
        context.triggered = true;
        this.retry = 0;
        this.log('wake-detected', {});
        // UI prepares for manual recognition; startManual serializes teardown.
        queueMicrotask(() => {
          if (generation !== this.generation) return;
          this.send('wake-activate');
          this.startManual().catch(error => this.log('wake-query-failed', errorDetails(error)));
        });
      }));
      context.subscriptions.push(session.onCompleted((_sender, args) => {
        if (generation !== this.generation || context.triggered) return;
        context.sessionCompleted = true;
        this.log('wake-completed', { status: args?.status });
        queueMicrotask(() => {
          this.wakeFailure(new Error(`Wake session ended: ${this.statusName(args?.status)}`), generation)
            .catch(error => this.log('wake-stop-failed', errorDetails(error)));
        });
      }));
      this.setCaptureState(true, 'wake', '');
      await bounded(session.startAsync(context.abort.signal), context.abort.signal);
      context.sessionStarted = true;
      this.log('wake-listening', { engine: 'winrt' });
      this.send('hey-cortana-status', { enabled: true });
    } catch (error) {
      await this.wakeFailure(error, generation);
    }
  }

  async shutdown() {
    this.shuttingDown = true;
    this.wakeEnabled = false;
    try { await this.stop(false); }
    finally { await this.releaseLocalModels(); }
  }
}

module.exports = { SpeechController, errorDetails, bounded, displayMessage };
