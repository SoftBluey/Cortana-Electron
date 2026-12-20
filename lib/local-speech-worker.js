const fs = require('node:fs/promises');
const path = require('node:path');
const { verifyModel, recognizerConfig, WAKE_FILES, keywordSpotterConfig, SPEECH_MODELS } = require('./speech-model');
const { localSpeechError, stripWakePhrase } = require('./local-speech');

// Linux: the PulseAudio backend, which PipeWire also serves, lists microphones by name and leaves
// out the outputs' monitors. Its default buffer holds audio back for two seconds, so a short one is
// asked for. Without a sound server ALSA is used, as on other systems by default.
function loadCapture(load = require, platform = process.platform) {
  if (platform === 'linux') {
    try {
      const pulse = load('node-cpal/backend-pulseaudio').convenience;
      const devices = pulse.getDevices({ direction: 'input' }).filter(device => !/\.monitor$/.test(device.deviceId));
      if (devices.length) return { ...pulse, getDevices: () => devices, bufferSeconds: 0.02 };
    } catch (_) {}
  }
  return load('node-cpal').convenience;
}

const SESSION_COMMANDS = ['recognize', 'wake', 'wave', 'wake-wave', 'capture-probe', 'wake-probe'];

function inputConfig(cpal, deviceId) {
  const preferred = cpal.getDefaultInputConfig(deviceId);
  const supported = cpal.getSupportedInputConfigs(deviceId).filter(config => config.sampleFormat === 'f32' &&
    config.channels >= 1 && config.channels <= 8 && config.maxSampleRate >= 8000 && config.minSampleRate <= 192000);
  const selected = supported.find(config => config.channels === preferred.channels &&
    config.minSampleRate <= preferred.sampleRate && config.maxSampleRate >= preferred.sampleRate) || supported[0];
  if (!selected) throw localSpeechError('LOCAL_INPUT_FORMAT', 'This microphone has no supported floating-point audio format. Choose another microphone.');
  const sampleRate = Math.max(8000, selected.minSampleRate, Math.min(preferred.sampleRate, selected.maxSampleRate, 192000));
  return { channels: selected.channels, sampleFormat: 'f32', sampleRate,
    bufferSize: cpal.bufferSeconds ? { type: 'fixed', frames: Math.round(sampleRate * cpal.bufferSeconds) } : { type: 'default' } };
}

function downmix(samples, channels) {
  if (!(samples instanceof Float32Array) || !Number.isInteger(channels) || channels < 1 || channels > 8 ||
    samples.length % channels || samples.length > 192000 * channels) {
    throw localSpeechError('LOCAL_INPUT_FORMAT', 'The microphone supplied an invalid audio buffer.');
  }
  const mono = new Float32Array(samples.length / channels);
  for (let frame = 0; frame < mono.length; frame++) {
    let value = 0;
    for (let channel = 0; channel < channels; channel++) {
      const sample = samples[frame * channels + channel];
      if (!Number.isFinite(sample)) throw localSpeechError('LOCAL_INPUT_FORMAT', 'The microphone supplied invalid audio samples.');
      value += sample;
    }
    mono[frame] = Math.max(-1, Math.min(1, value / channels));
  }
  return mono;
}

function recoverableCaptureError(error) {
  return error.code === 'XRUN' || error.code === 'REALTIME_DENIED';
}

// Models stay loaded for the life of this process. Verification and native
// construction take seconds, so each listening session reuses them.
function createModelCache(load = defaultLoad) {
  const entries = new Map();
  return function get(kind, directory, model) {
    const key = `${kind}\n${directory}\n${model?.id || ''}`;
    if (!entries.has(key)) {
      const promise = load(kind, directory, model);
      entries.set(key, promise);
      promise.catch(() => { if (entries.get(key) === promise) entries.delete(key); });
    }
    return entries.get(key);
  };
}

async function defaultLoad(kind, directory, model) {
  await verifyModel(directory, kind === 'wake' ? WAKE_FILES : model.files);
  const sherpa = require('sherpa-onnx-node');
  return kind === 'wake' ? new sherpa.KeywordSpotter(keywordSpotterConfig(directory))
    : new sherpa.OnlineRecognizer(recognizerConfig(directory, model));
}

const models = createModelCache();

// The request names a manifest model and one of its languages; English is the default.
function requestModel(request) {
  const model = SPEECH_MODELS.find(entry => entry.id === (request.modelId ?? SPEECH_MODELS[0].id));
  const language = request.language ?? 'en';
  if (!model || typeof language !== 'string' || !Object.hasOwn(model.languages, language)) {
    throw localSpeechError('LOCAL_SPEECH_REQUEST', 'Invalid local speech request.');
  }
  return { model, tag: model.languages[language] };
}

async function loadModels(request, wake) {
  if (typeof request.modelDirectory !== 'string' || (wake && typeof request.wakeDirectory !== 'string')) {
    throw localSpeechError('LOCAL_SPEECH_REQUEST', 'Invalid local speech request.');
  }
  const { model, tag } = requestModel(request);
  const started = performance.now();
  const [recognizer, spotter] = await Promise.all([models('recognizer', request.modelDirectory, model),
    wake ? models('wake', request.wakeDirectory) : null]);
  return { recognizer, spotter, tag, modelLoadMs: performance.now() - started };
}

function wakeCommandStart(keyword, history, audioFrames, sampleRate) {
  const lastToken = keyword.timestamps?.at(-1);
  if (!Number.isFinite(lastToken)) return audioFrames;
  const firstFrame = history[0].offset;
  // Sherpa's wake decoder can reset its token clock during idle silence without
  // advancing start_time. Two 320 ms model chunks cover the normal lookahead.
  const earliest = Math.max(firstFrame, audioFrames - Math.round(sampleRate * 0.64));
  const rawFrame = Math.round(((keyword.start_time || 0) + lastToken) * sampleRate);
  const tokenFrame = Math.max(earliest, Math.min(audioFrames, rawFrame));
  const referenceStart = Math.max(firstFrame, tokenFrame - Math.round(sampleRate * 0.15));
  const samples = new Float32Array(audioFrames - referenceStart);
  for (const part of history) {
    samples.set(part.samples.subarray(Math.max(0, referenceStart - part.offset)), Math.max(0, part.offset - referenceStart));
  }
  const tokenOffset = tokenFrame - referenceStart;
  const meanSquare = (start, end) => {
    let sum = 0;
    for (let frame = start; frame < end; frame++) sum += samples[frame] ** 2;
    return sum / Math.max(1, end - start);
  };
  // Discard the wake tail when the detector's buffered audio ends in a clear
  // pause. If the caller has already continued speaking, keep the command pre-roll.
  const quietPower = Math.max(0.000004, Math.min(0.0001, meanSquare(0, tokenOffset) * 0.025));
  const step = Math.round(sampleRate * 0.02);
  let pauseStart = samples.length;
  while (pauseStart - step >= tokenOffset && meanSquare(pauseStart - step, pauseStart) <= quietPower) {
    pauseStart -= step;
  }
  // A same-breath request can start just before the final keyword timestamp.
  // Keep 40 ms for initial consonants ("stop timer"), within the same history bound.
  const continuousStart = Math.max(earliest, tokenFrame - 2 * step);
  if (samples.length - pauseStart < 8 * step) return continuousStart;
  if (rawFrame >= earliest && pauseStart - tokenOffset > 8 * step) return continuousStart;
  return referenceStart + pauseStart;
}

function runSession(request, send) {
  let starting, finishing = false, timer, inputWatchdog, stage = 'initialization', resolveDone;
  const done = new Promise(resolve => { resolveDone = resolve; });
  const wake = ['wake', 'wake-wave', 'wake-probe'].includes(request.command);
  const fixture = ['wave', 'wake-wave'].includes(request.command);
  const probe = ['capture-probe', 'wake-probe'].includes(request.command);
  const source = fixture ? 'fixture' : 'microphone';
  async function finish(message) {
    if (finishing) return;
    finishing = true;
    clearTimeout(timer);
    clearInterval(inputWatchdog);
    try {
      const capture = await starting?.catch(() => {});
      await capture?.close();
    } catch (error) {
      message = { type: 'error', code: 'LOCAL_INPUT_STOP_FAILED',
        message: `The microphone could not be released normally (${error.code || 'native error'}). The local speech process is being closed.` };
    }
    // The parent waits for process exit if the device could not be closed.
    send({ type: 'end', output: message });
    resolveDone(message);
  }
  const stop = () => finish({ type: 'error', code: 'LOCAL_SPEECH_CANCELLED', message: 'Local speech was cancelled.' });
  (async () => {
    if (!['win32', 'linux'].includes(process.platform) || process.arch !== 'x64') {
      throw localSpeechError('LOCAL_SPEECH_PLATFORM', 'Local speech recognition is available on Windows and Linux x64.');
    }
    if (request.command === 'inputs') {
      const cpal = loadCapture();
      const inputs = cpal.getDevices({ direction: 'input' }).filter(device => device.supportsInput).slice(0, 128)
        .map(device => ({ id: device.deviceId, label: device.name.slice(0, 256), isDefault: device.isDefaultInput }));
      await finish({ type: 'inputs', inputs });
      return;
    }
    if (request.command === 'warm') {
      stage = 'model-loading';
      const loaded = await loadModels(request, request.wake === true);
      await finish({ type: 'warm', modelLoadMs: loaded.modelLoadMs, memory: process.memoryUsage().rss });
      return;
    }
    if (request.command === 'hold') {
      stage = 'microphone-starting';
      const cpal = loadCapture();
      const devices = cpal.getDevices({ direction: 'input' });
      const device = request.deviceId ? devices.find(item => item.deviceId === request.deviceId && item.supportsInput)
        : devices.find(item => item.isDefaultInput && item.supportsInput);
      if (!device) throw localSpeechError('LOCAL_INPUT_MISSING', 'The selected microphone is unavailable. Choose a microphone in Voice settings.');
      const config = inputConfig(cpal, device.deviceId);
      let ready = false;
      starting = cpal.createInputStream({
        deviceId: device.deviceId, config, autoStart: false, queueCapacityBuffers: 64,
        onData() {
          if (finishing || ready) return;
          ready = true;
          send({ type: 'ready', kind: 'hold', source: 'microphone', inputLabel: device.name,
            inputDeviceId: device.deviceId, inputInterfaceType: device.interfaceType || '',
            sampleRate: config.sampleRate, channels: config.channels });
        },
        onError(error) {
          if (finishing || recoverableCaptureError(error) || error.code === 'INPUT_OVERFLOW') return;
          void finish({ type: 'error', code: 'LOCAL_INPUT_FAILED',
            message: `The microphone could not continue (${error.code || 'native error'}).` });
        },
      });
      const capture = await starting;
      if (finishing) return;
      timer = setTimeout(() => void finish({ type: 'hold-ended' }), 60000);
      capture.play();
      return;
    }
    if (!SESSION_COMMANDS.includes(request.command)) throw localSpeechError('LOCAL_SPEECH_REQUEST', 'Invalid local speech request.');
    stage = 'model-loading';
    const { recognizer, spotter: wakeSpotter, tag, modelLoadMs } = await loadModels(request, wake);
    if (finishing) return;
    const spotter = wake ? wakeSpotter : null;
    const loaded = performance.now();
    // Multilingual models read the language from each stream on every decode.
    const createStream = () => {
      const created = recognizer.createStream();
      if (tag) created.setOption('language', tag);
      return created;
    };
    let stream = wake ? null : createStream();
    const wakeStream = spotter?.createStream();
    let lastPartial = '', firstPartialMs = null, audioSeconds = 0, decodingMs = 0;
    let awaitingWake = wake, wakeDetected = false, commandSeconds = 0, audioFrames = 0, packets = 0;
    let history = [];
    function commandText() {
      const text = recognizer.getResult(stream).text.trim();
      return wake ? stripWakePhrase(text) : text;
    }
    function decode(samples, sampleRate, publish = true) {
      const before = performance.now();
      // The native online feature extractor resamples the supplied rate to 16 kHz.
      stream.acceptWaveform({ samples, sampleRate });
      while (recognizer.isReady(stream)) recognizer.decode(stream);
      decodingMs += performance.now() - before;
      if (!publish) return '';
      const text = commandText();
      if (text !== lastPartial) {
        lastPartial = text;
        if (text) firstPartialMs ??= performance.now() - loaded;
        send({ type: 'partial', text });
      }
      return text;
    }
    function finalMessage(text) {
      if (!text) return { type: 'error', code: 'LOCAL_NO_SPEECH', message: 'No speech was recognized. Try again or type your request.' };
      return { type: 'result', text, source, wakeDetected, modelLoadMs, firstPartialMs,
        decodingMs, audioSeconds, memory: process.memoryUsage().rss };
    }
    function acceptAudio(samples, sampleRate) {
      const offset = audioFrames;
      audioFrames += samples.length;
      audioSeconds = audioFrames / sampleRate;
      packets++;
      if (!awaitingWake) {
        commandSeconds += samples.length / sampleRate;
        return decode(samples, sampleRate);
      }
      history.push({ offset, samples });
      while (history.length && history[0].offset + history[0].samples.length < audioFrames - sampleRate * 2) history.shift();
      wakeStream.acceptWaveform({ samples, sampleRate });
      let keyword;
      while (spotter.isReady(wakeStream)) {
        spotter.decode(wakeStream);
        const result = spotter.getResult(wakeStream);
        if (['HEY_CORTANA', 'CORTANA'].includes(result.keyword)) { keyword = result; break; }
      }
      if (!keyword) return '';
      wakeDetected = true;
      if (probe) return '';
      awaitingWake = false;
      stream = createStream();
      send({ type: 'wake' });
      send({ type: 'ready', kind: 'manual', source, sampleRate, channels: 1 });
      const cut = wakeCommandStart(keyword, history, audioFrames, sampleRate);
      for (const part of history) {
        const start = Math.max(0, cut - part.offset);
        if (start < part.samples.length) {
          const audio = part.samples.subarray(start);
          commandSeconds += audio.length / sampleRate;
          decode(audio, sampleRate, false);
        }
      }
      history = [];
      if (!fixture) timer = setTimeout(() => void finish({ type: 'error', code: 'LOCAL_SPEECH_TIMEOUT',
        message: 'Local speech timed out without a complete request.' }), 30000);
      return '';
    }
    function acceptCommand(samples, sampleRate) {
      const text = acceptAudio(samples, sampleRate);
      if (awaitingWake || probe) return null;
      if (commandSeconds >= 25) return finalMessage(text);
      if (!recognizer.isEndpoint(stream)) return null;
      if (!wake || text) return finalMessage(text);
      // A wake echo or silence can end a decoding segment. Keep waiting for the request.
      recognizer.reset(stream);
      return null;
    }
    if (fixture) {
      if (typeof request.waveFile !== 'string' || (await fs.stat(request.waveFile)).size > 8 * 1024 * 1024) {
        throw localSpeechError('LOCAL_INPUT_FORMAT', 'The speech fixture is invalid or too large.');
      }
      stage = 'wave-reading';
      // Electron's V8 memory cage cannot use native external waveform buffers.
      const wave = require('sherpa-onnx-node').readWave(path.toNamespacedPath(path.resolve(request.waveFile)), false);
      if (!Number.isInteger(wave.sampleRate) || wave.sampleRate < 8000 || wave.sampleRate > 192000 ||
        wave.samples.length / wave.sampleRate > 30) throw localSpeechError('LOCAL_INPUT_FORMAT', 'The speech fixture has an unsupported duration or sample rate.');
      if (finishing) return;
      send({ type: 'ready', kind: wake ? 'wake' : 'manual', source: 'fixture', sampleRate: wave.sampleRate, channels: 1 });
      stage = 'decoding';
      const step = Math.round(wave.sampleRate * 0.08);
      for (let offset = 0; offset < wave.samples.length; offset += step) {
        const result = acceptCommand(wave.samples.subarray(offset, offset + step), wave.sampleRate);
        if (result) { await finish(result); return; }
        await new Promise(resolve => setImmediate(resolve));
        if (finishing) return;
      }
      const result = acceptCommand(new Float32Array(Math.round(wave.sampleRate * 0.6)), wave.sampleRate);
      if (result) { await finish(result); return; }
      if (awaitingWake) { await finish({ type: 'wake-test', detected: false }); return; }
      stream.inputFinished();
      while (recognizer.isReady(stream)) recognizer.decode(stream);
      await finish(finalMessage(commandText()));
      return;
    }
    stage = 'microphone-starting';
    const cpal = loadCapture();
    const devices = cpal.getDevices({ direction: 'input' });
    const device = request.deviceId ? devices.find(device => device.deviceId === request.deviceId && device.supportsInput)
      : devices.find(device => device.isDefaultInput && device.supportsInput);
    if (!device) throw localSpeechError('LOCAL_INPUT_MISSING', 'The selected microphone is unavailable. Choose a microphone in Voice settings.');
    const config = inputConfig(cpal, device.deviceId);
    let ready = false;
    let lastAudioAt = performance.now(), warnings = 0;
    starting = cpal.createInputStream({
      deviceId: device.deviceId, config, autoStart: false, queueCapacityBuffers: 32,
      onData(samples) {
        if (finishing) return;
        lastAudioAt = performance.now();
        try {
          if (!ready) {
            ready = true;
            send({ type: 'ready', kind: wake ? 'wake' : 'manual', source: 'microphone', inputLabel: device.name,
              inputDeviceId: device.deviceId, inputInterfaceType: device.interfaceType || '',
              sampleRate: config.sampleRate, channels: config.channels });
          }
          const mono = downmix(samples, config.channels);
          const result = acceptCommand(mono, config.sampleRate);
          if (probe && audioSeconds >= 1.5) void finish({ type: 'capture-test', frames: audioFrames, packets,
            sampleRate: config.sampleRate, channels: config.channels, wake: !!spotter, warnings,
            modelLoadMs, memoryMiB: process.memoryUsage().rss / 1048576 });
          else if (result) void finish(result);
        } catch (error) {
          void finish({ type: 'error', code: error.code || 'LOCAL_DECODE_FAILED',
            message: error.code ? error.message : 'Local speech could not process the microphone audio.' });
        }
      },
      onError(error) {
        if (finishing) return;
        // WASAPI can flag its first packet as discontinuous without stopping capture.
        if (recoverableCaptureError(error)) {
          warnings++;
          if (warnings === 1 || (warnings & (warnings - 1)) === 0) {
            send({ type: 'warning', code: error.code, count: warnings });
          }
          return;
        }
        void finish({ type: 'error', code: error.code === 'INPUT_OVERFLOW' ? 'LOCAL_INPUT_OVERFLOW' : 'LOCAL_INPUT_FAILED',
          message: error.code === 'INPUT_OVERFLOW' ? 'Local speech could not keep up with the microphone. Try again.' :
            `The microphone could not continue (${error.code || 'native error'}). ${process.platform === 'win32' ? 'Check Windows microphone access and the selected input device.' : 'Check the microphone connection and the selected input device.'}` });
      },
    });
    const capture = await starting;
    if (finishing) return;
    if (!wake || probe) timer = setTimeout(() => void finish({ type: 'error', code: 'LOCAL_SPEECH_TIMEOUT',
      message: 'Local speech timed out without a complete request.' }), probe ? 5000 : 30000);
    lastAudioAt = performance.now();
    inputWatchdog = setInterval(() => {
      if (!finishing && performance.now() - lastAudioAt > 2000) void finish({
        type: 'error', code: 'LOCAL_INPUT_STALLED',
        message: 'The microphone stopped supplying audio. Check the selected input or reconnect it, then try again.',
      });
    }, 500);
    capture.play();
  })().catch(error => {
    const diagnosticMessage = error.code || ['model-loading', 'wave-reading', 'microphone-starting'].includes(stage);
    return finish({ type: 'error', code: error.code || 'LOCAL_SPEECH_FAILED',
      message: diagnosticMessage ? `${stage}: ${error.message}`.slice(0, 1500) :
        'The local speech components could not start. Check the offline model and microphone.',
      advice: error.advice });
  });
  return { stop, done };
}

// One session (and therefore at most one open microphone) runs at a time.
function serve(port) {
  let current = null;
  port.on('message', event => {
    const request = event.data;
    if (!request || typeof request !== 'object') return;
    if (request.command === 'shutdown') {
      const stopping = current ? (current.session.stop(), current.session.done) : Promise.resolve();
      void stopping.finally(() => process.exit(0));
      return;
    }
    if (!Number.isSafeInteger(request.id) || request.id < 1) return;
    const send = message => port.postMessage({ ...message, id: request.id });
    if (request.command === 'stop') {
      if (current?.id === request.id) current.session.stop();
      return;
    }
    if (current) {
      send({ type: 'end', output: { type: 'error', code: 'LOCAL_SPEECH_BUSY', message: 'Local speech is already listening.' } });
      return;
    }
    const entry = current = { id: request.id, session: runSession(request, send) };
    void entry.session.done.finally(() => { if (current === entry) current = null; });
  });
}

if (process.parentPort) serve(process.parentPort);

module.exports = { requestModel, loadCapture, inputConfig, downmix, recoverableCaptureError, createModelCache, wakeCommandStart, runSession };
