// Development preparation: node scripts/ensure-speech-model.cjs [--language=<code>|all]
// English and the wake model are always prepared (they are bundled); --language adds a downloadable model.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const { MODEL_FILES, modelDirectory, verifyModelFile, verifyModel,
  WAKE_FILES, WAKE_ARCHIVE, wakeModelDirectory, SPEECH_MODELS, speechModelFor } = require('../lib/speech-model');
const { installModelFile, downloadModelFile, downloadSpeechModel } = require('../lib/speech-download');

async function ensureWakeModel({ directory = wakeModelDirectory(), fetchFile = fetch, report = console.log } = {}) {
  try { await verifyModel(directory, WAKE_FILES); return; }
  catch (error) { if (!['LOCAL_MODEL_MISSING', 'LOCAL_MODEL_INVALID'].includes(error.code)) throw error; }
  await fs.promises.mkdir(directory, { recursive: true });
  const staging = await fs.promises.mkdtemp(path.join(path.dirname(directory), 'wake-stage-'));
  try {
    report('Preparing the pinned English Cortana wake model.');
    await downloadModelFile(staging, WAKE_ARCHIVE, fetchFile);
    const extracted = WAKE_FILES.filter(file => !file.content && !file.url);
    await execFile(process.platform === 'win32' ? 'tar.exe' : 'tar', ['-xf', path.toNamespacedPath(path.join(staging, WAKE_ARCHIVE.name)),
      '-C', path.toNamespacedPath(staging), '--strip-components=1',
      ...extracted.map(file => `${WAKE_ARCHIVE.prefix}/${file.name}`)], { windowsHide: true, timeout: 30000 });
    for (const file of WAKE_FILES) {
      if (file.content !== undefined || file.url) { await downloadModelFile(directory, file, fetchFile); continue; }
      await verifyModelFile(path.join(staging, file.name), file);
      const temporary = path.join(directory, `${file.name}.download.${crypto.randomUUID()}`);
      try {
        await fs.promises.copyFile(path.join(staging, file.name), temporary);
        await installModelFile(path.join(directory, file.name), temporary, file);
      } finally {
        try { await fs.promises.unlink(temporary); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
    }
    await verifyModel(directory, WAKE_FILES);
    report('The English Cortana wake model is verified and ready.');
  } finally { await fs.promises.rm(staging, { recursive: true, force: true }); }
}

async function ensureSpeechModel({ directory = modelDirectory(), fetchFile = fetch, report = console.log } = {}) {
  await fs.promises.mkdir(directory, { recursive: true });
  for (const file of MODEL_FILES) {
    try { await verifyModelFile(path.join(directory, file.name), file); }
    catch (error) {
      if (!['LOCAL_MODEL_MISSING', 'LOCAL_MODEL_INVALID'].includes(error.code)) throw error;
      report(`Preparing offline speech: ${file.name}`);
      await downloadModelFile(directory, file, fetchFile);
    }
  }
  report('The pinned English offline speech model is verified and ready.');
}

// Models selected by --language=<code>|all, other than the bundled English one.
function requestedModels(args) {
  const value = args.find(arg => arg.startsWith('--language='))?.slice('--language='.length);
  if (value === undefined) return [];
  const models = value === 'all' ? SPEECH_MODELS : [speechModelFor(value)];
  if (!models[0]) throw new Error(`Unknown speech language "${value}". Use one of ${SPEECH_MODELS.flatMap(model => Object.keys(model.languages)).join(', ')} or all.`);
  return models.filter(model => !model.bundled);
}

async function ensureLanguageModels(models, { fetchFile = fetch, report = console.log } = {}) {
  for (const model of models) {
    await downloadSpeechModel(model, modelDirectory(false, undefined, model), { fetchFile, report });
    report(`The ${model.id} speech model (${Object.keys(model.languages).join(', ')}) is verified and ready.`);
  }
}

if (require.main === module) {
  Promise.resolve().then(() => requestedModels(process.argv.slice(2)))
    .then(models => ensureSpeechModel().then(() => ensureWakeModel()).then(() => ensureLanguageModels(models)))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { ensureSpeechModel, ensureWakeModel, downloadModelFile, requestedModels, ensureLanguageModels };
