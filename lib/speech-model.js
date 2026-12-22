const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MODEL_ID = 'zipformer-en-streaming';
const MODEL_REVISION = '672fbf1b30579d6585301139bb363f42a0ad4a24';
const MODEL_URL = `https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-2023-06-26/resolve/${MODEL_REVISION}`;
const MODEL_FILES = [
  { name: 'encoder-epoch-99-avg-1-chunk-16-left-64.int8.onnx', size: 71082637, sha256: '0d072fd4ef956294ba9db9e9a71a541ac70659095ec4934c8453d8b2fe740187' },
  { name: 'decoder-epoch-99-avg-1-chunk-16-left-64.onnx', size: 2092621, sha256: '7bf787f90b194b307e5a4ad6a34fadb4e748304c35f78a8d66358a05b13ee6ef' },
  { name: 'joiner-epoch-99-avg-1-chunk-16-left-64.onnx', size: 1026405, sha256: '210591f72b3c56b8364f85f345dca240bc2b4c00632848f4aa923630d5639d3b' },
  { name: 'tokens.txt', size: 5048, sha256: '49e3c2646595fd907228b3c6787069658f67b17377c60aeb8619c4551b2316fb' },
  { name: 'README.md', size: 216, sha256: 'c914dd28e23310a6dd345ea10495003d3e4820d2ed987181e4c2d67e501b6b76' },
  { name: 'LICENSE.txt', size: 11358, sha256: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
    url: 'https://raw.githubusercontent.com/k2-fsa/sherpa-onnx/v2.0.4/LICENSE' },
];
const WAKE_MODEL_ID = 'zipformer-en-wake';
const WAKE_ARCHIVE = {
  name: 'wake-model.tar.bz2', size: 17626723,
  sha256: 'f170013b4716e41b62b9bfd809687c207cef798ef9bc6534d524e17af9b6561a',
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2',
  prefix: 'sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01',
};
// Encoded with the pinned GigaSpeech model's SentencePiece BPE vocabulary.
const WAKE_KEYWORDS = '\u2581HE Y \u2581C OR T AN A @HEY_CORTANA\n\u2581C OR T AN A @CORTANA\n';
const WAKE_FILES = [
  { name: 'encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx', size: 4807159, sha256: '1e721676515bcd42a186979733981213c66c80db680e1cc582dfedf3be76e678' },
  { name: 'decoder-epoch-12-avg-2-chunk-16-left-64.onnx', size: 1063189, sha256: 'f61ebd3eed3773a44d088d53dfae92dbb6aec4839f4dcaee2d402414741663a3' },
  { name: 'joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx', size: 163380, sha256: 'eae9da0c7e1e6c6a3f4cc42d167899c388f6c6701b94cb96320e4f55df79624c' },
  { name: 'tokens.txt', size: 5006, sha256: 'fd2ded4050a55d2b1578870ba8697d02371980217806b7558bd0a5cc60f3ba53' },
  { name: 'README.md', size: 726, sha256: '74e42d37d63acd2366b042151d576fcc0c4917a41de339414a37f1e79f4e80e2' },
  { ...MODEL_FILES[5] },
  { name: 'keywords.txt', size: Buffer.byteLength(WAKE_KEYWORDS),
    sha256: crypto.createHash('sha256').update(WAKE_KEYWORDS).digest('hex'), content: WAKE_KEYWORDS },
];

// The bundled English recognizer. Other app languages use the downloadable multilingual model below.
const ENGLISH_MODEL = { id: MODEL_ID, revision: MODEL_REVISION, url: MODEL_URL, files: MODEL_FILES,
  license: 'Apache-2.0', languages: { en: '' }, modelType: 'zipformer2', bundled: true };
const MULTILINGUAL_REVISION = 'ab43d895f5985b1bbab8b6eac8607fcdc05343f3';
// NVIDIA Nemotron 3.5 ASR streaming 0.6B (560 ms chunks), int8 sherpa-onnx export. Never bundled: it is
// downloaded on request. Each language maps to the stream's 'language' option (a tag in tokens.txt).
const MULTILINGUAL_MODEL = {
  id: 'nemotron-3.5-asr-streaming-multilingual', revision: MULTILINGUAL_REVISION,
  url: `https://huggingface.co/csukuangfj2/sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-560ms-int8-2026-06-11/resolve/${MULTILINGUAL_REVISION}`,
  license: 'OpenMDW-1.1', languages: { es: 'es-ES', de: 'de-DE', fr: 'fr-FR', nl: 'nl-NL', pl: 'pl-PL' }, modelType: '', bundled: false,
  files: [
    { name: 'encoder.int8.onnx', size: 657601403, sha256: '012e9321373af99021415e0b0eb3ec827b4be3153be6f30d9b448fe65e896e68' },
    { name: 'decoder.int8.onnx', size: 14978075, sha256: '19f9c98fc6d0a2c33a65a43b36fdb2e914c26c0aa9764be3aebc502a1e982fb0' },
    { name: 'joiner.int8.onnx', size: 9504438, sha256: '4101c7c679a0bc30483794b27a059e34e79232aa2068d78d51231a22c8b0d7ce' },
    { name: 'tokens.txt', size: 131440, sha256: '729cc103155bafa785f9cd45746cd41cabe97eab7182fc04d594129587958f8a' },
    { name: 'README.md', size: 214, sha256: '4cec75ccd38f289f3bd39055bd7033bfcbaa145d38b85b31e3943b8f03ae86f1' },
    { name: 'MODEL_CARD.md', size: 54239, sha256: 'a3344caadf796c084c6b90a9fa5978068fd45e3a019790bebe50489bb3c0f7b7',
      url: 'https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b/resolve/ea30d66debe3740a08b573244286791d423d6b3e/README.md' },
    { name: 'LICENSE.txt', size: 2619, sha256: '2ab44b68365473c112f5092211a38f231cb23e50de68b75a13369adbd76a74df',
      url: 'https://raw.githubusercontent.com/OpenMDW/openmdw/b26b32b34ad2edcc29a7707abb68dcfb25a538c1/1.1/LICENSE.OpenMDW-1.1' },
  ],
};
const SPEECH_MODELS = [ENGLISH_MODEL, MULTILINGUAL_MODEL];

// The recognizer for an app language ('en', 'es', ...); unknown languages have none.
function speechModelFor(language) {
  return SPEECH_MODELS.find(model => Object.hasOwn(model.languages, language)) || null;
}

function modelSize(model) {
  return model.files.reduce((total, file) => total + file.size, 0);
}

// Downloaded models live outside the profile, read-only resources, and wipeable caches.
function speechModelCache({ platform = process.platform, env = process.env, home = require('node:os').homedir() } = {}) {
  if (platform === 'win32') {
    const local = path.win32.isAbsolute(env.LOCALAPPDATA || '') ? env.LOCALAPPDATA : path.win32.join(home, 'AppData', 'Local');
    return path.win32.join(local, 'Cortana Electron', 'speech-models');
  }
  // XDG requires an absolute path; a relative value is ignored.
  const data = path.posix.isAbsolute(env.XDG_DATA_HOME || '') ? env.XDG_DATA_HOME : path.posix.join(home, '.local', 'share');
  return path.posix.join(data, 'cortana-electron', 'speech-models');
}

// Earlier releases stored downloaded Linux models under XDG_CACHE_HOME. Keep reading
// a complete copy already present there so upgrades do not force a large re-download.
function legacySpeechModelCache({ platform = process.platform, env = process.env, home = require('node:os').homedir() } = {}) {
  if (platform === 'win32') return null;
  const cache = path.posix.isAbsolute(env.XDG_CACHE_HOME || '') ? env.XDG_CACHE_HOME : path.posix.join(home, '.cache');
  return path.posix.join(cache, 'cortana-electron', 'speech-models');
}

function modelDirectory(packaged = false, resourcesPath, model = ENGLISH_MODEL, cache, legacyCache) {
  if (!model.bundled && (packaged || cache)) {
    if (cache) return path.join(cache, model.id);
    const preferred = path.join(speechModelCache(), model.id);
    if (!modelAvailable(preferred, model.files)) {
      const legacy = legacyCache === undefined ? legacySpeechModelCache() : legacyCache;
      if (legacy) {
        const previous = path.join(legacy, model.id);
        if (modelAvailable(previous, model.files)) return previous;
      }
    }
    return preferred;
  }
  return path.join(packaged ? resourcesPath : path.resolve(__dirname, '..'),
    packaged ? 'speech-models' : '.speech-models', model.id);
}

function wakeModelDirectory(packaged = false, resourcesPath) {
  return path.join(path.dirname(modelDirectory(packaged, resourcesPath)), WAKE_MODEL_ID);
}

function modelError(code, message) {
  return Object.assign(new Error(message), { code,
    advice: 'Download the speech model in Voice settings, or for source development run npm run speech:prepare. For an installed copy, repair the installation. Typed commands are still available.' });
}

function modelAvailable(directory, files = MODEL_FILES) {
  return files.every(file => {
    try {
      const stat = fs.statSync(path.join(directory, file.name));
      return stat.isFile() && stat.size === file.size;
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
  });
}

async function verifyModelFile(filename, expected) {
  let stat;
  try { stat = await fs.promises.stat(filename); }
  catch (error) {
    if (error.code === 'ENOENT') throw modelError('LOCAL_MODEL_MISSING', `The offline speech model is missing ${expected.name}.`);
    throw error;
  }
  if (!stat.isFile() || stat.size !== expected.size) {
    throw modelError('LOCAL_MODEL_INVALID', `The offline speech model has an incomplete ${expected.name}.`);
  }
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(filename)) hash.update(chunk);
  if (hash.digest('hex') !== expected.sha256) {
    throw modelError('LOCAL_MODEL_INVALID', `The offline speech model failed verification for ${expected.name}.`);
  }
}

async function verifyModel(directory, files = MODEL_FILES) {
  for (const file of files) await verifyModelFile(path.join(directory, file.name), file);
}

function recognizerConfig(directory, model = ENGLISH_MODEL) {
  // Native readers need explicit Windows long-path support, unlike Node's fs.
  const nativePath = name => path.toNamespacedPath(path.resolve(directory, name));
  return {
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: nativePath(model.files[0].name),
        decoder: nativePath(model.files[1].name),
        joiner: nativePath(model.files[2].name),
      },
      tokens: nativePath('tokens.txt'),
      // An empty type lets sherpa-onnx read the NeMo transducer type from the model metadata.
      numThreads: 2, provider: 'cpu', debug: 0, modelType: model.modelType,
    },
    enableEndpoint: true,
    rule1MinTrailingSilence: 6,
    rule2MinTrailingSilence: 0.8,
    rule3MinUtteranceLength: 20,
  };
}

function keywordSpotterConfig(directory) {
  const nativePath = name => path.toNamespacedPath(path.resolve(directory, name));
  return {
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { transducer: { encoder: nativePath(WAKE_FILES[0].name),
      decoder: nativePath(WAKE_FILES[1].name), joiner: nativePath(WAKE_FILES[2].name) },
    tokens: nativePath('tokens.txt'), numThreads: 1, provider: 'cpu', debug: 0 },
    keywordsFile: nativePath('keywords.txt'), maxActivePaths: 4, numTrailingBlanks: 1,
    keywordsScore: 1.5, keywordsThreshold: 0.20,
  };
}

module.exports = { MODEL_ID, MODEL_REVISION, MODEL_URL, MODEL_FILES, modelDirectory,
  ENGLISH_MODEL, MULTILINGUAL_MODEL, SPEECH_MODELS, speechModelFor, modelSize, speechModelCache, legacySpeechModelCache,
  modelAvailable, verifyModelFile, verifyModel, recognizerConfig,
  WAKE_MODEL_ID, WAKE_ARCHIVE, WAKE_FILES, wakeModelDirectory, keywordSpotterConfig };
