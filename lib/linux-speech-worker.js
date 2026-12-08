// Child process for Linux speech recognition: holds the offline model, records the default
// microphone and reports finished utterances. Started by lib/linux-speech.js with the model
// folder and the capture command as arguments. Audio and transcripts never leave this process
// except as the final text sent to the parent; nothing is written to disk or logged.
const path = require('node:path');
const { spawn } = require('node:child_process');

const [modelDir, captureCommand, ...captureArgs] = process.argv.slice(2);
const SAMPLE_RATE = 16000;
// WinRT's SpeechRecognitionResultStatus values, which the shared controller reports.
const TIMEOUT_EXCEEDED = 7, MICROPHONE_UNAVAILABLE = 10;
const INITIAL_SILENCE_MS = 10000;

let recognizer = null;
let active = null;

function loadRecognizer() {
  if (recognizer) return recognizer;
  const { OnlineRecognizer } = require('sherpa-onnx-node');
  const file = name => path.join(modelDir, name);
  recognizer = new OnlineRecognizer({
    featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
    modelConfig: { transducer: { encoder: file('encoder.onnx'), decoder: file('decoder.onnx'), joiner: file('joiner.onnx') },
      tokens: file('tokens.txt'), numThreads: 1, provider: 'cpu', debug: 0 },
    decodingMethod: 'greedy_search', enableEndpoint: 1,
    // An utterance ends after 0.8 s of silence, or after 20 s of unbroken speech.
    rule1MinTrailingSilence: 2.4, rule2MinTrailingSilence: 0.8, rule3MinUtteranceLength: 20,
  });
  return recognizer;
}

function stop() {
  const session = active;
  active = null;
  if (!session) return;
  clearTimeout(session.silence);
  session.capture.removeAllListeners();
  session.capture.stdout.removeAllListeners();
  session.capture.kill();
}

function start({ id, endless }) {
  stop();
  let engine;
  try { engine = loadRecognizer(); }
  catch (error) { process.send({ type: 'error', id, message: 'The offline speech engine could not start: ' + error.message }); return; }
  const capture = spawn(captureCommand, captureArgs, { stdio: ['ignore', 'pipe', 'ignore'] });
  const session = active = { id, capture, stream: engine.createStream(), pending: Buffer.alloc(0), silence: null };
  const complete = status => { if (active === session) { stop(); process.send({ type: 'completed', id, status }); } };
  // Wake listening runs until it is stopped; a request gives up when nobody speaks.
  const awaitSpeech = () => {
    clearTimeout(session.silence);
    if (!endless) session.silence = setTimeout(() => complete(TIMEOUT_EXCEEDED), INITIAL_SILENCE_MS);
  };
  capture.once('error', () => complete(MICROPHONE_UNAVAILABLE));
  capture.once('exit', () => complete(MICROPHONE_UNAVAILABLE));
  capture.once('spawn', () => { if (active === session) { awaitSpeech(); process.send({ type: 'ready', id }); } });
  capture.stdout.on('data', chunk => {
    if (active !== session) return;
    // 16-bit samples can be split across chunks; keep an odd trailing byte for the next one.
    const bytes = session.pending.length ? Buffer.concat([session.pending, chunk]) : chunk;
    const count = bytes.length >> 1;
    session.pending = bytes.subarray(count * 2);
    const samples = new Float32Array(count);
    for (let i = 0; i < count; i++) samples[i] = bytes.readInt16LE(i * 2) / 32768;
    session.stream.acceptWaveform({ samples, sampleRate: SAMPLE_RATE });
    while (engine.isReady(session.stream)) engine.decode(session.stream);
    const text = engine.getResult(session.stream).text.trim();
    // Words are arriving, so the silence limit no longer applies; the endpoint ends the utterance.
    if (text) clearTimeout(session.silence);
    if (!engine.isEndpoint(session.stream)) return;
    engine.reset(session.stream);
    if (!text) return;
    process.send({ type: 'result', id, text });
    awaitSpeech();
  });
}

process.on('message', message => {
  if (message?.type === 'start') start(message);
  else if (message?.type === 'stop' && active?.id === message.id) stop();
});
// The parent owns this process; never outlive it with an open microphone.
process.on('disconnect', () => { stop(); process.exit(0); });
