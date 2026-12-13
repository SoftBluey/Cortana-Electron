const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const { MODEL_FILES, MODEL_URL, modelDirectory, verifyModelFile, verifyModel,
  WAKE_FILES, WAKE_ARCHIVE, wakeModelDirectory } = require('../lib/speech-model');

async function installModelFile(filename, temporary, file) {
  try { await verifyModelFile(filename, file); return; }
  catch (error) {
    if (!['LOCAL_MODEL_MISSING', 'LOCAL_MODEL_INVALID'].includes(error.code)) throw error;
    if (error.code === 'LOCAL_MODEL_INVALID') {
      const backup = `${filename}.invalid.${crypto.randomUUID()}`;
      await fs.promises.rename(filename, backup);
      try { await fs.promises.rename(temporary, filename); }
      catch (writeError) {
        try { await fs.promises.rename(backup, filename); }
        catch (rollbackError) {
          throw new AggregateError([writeError, rollbackError], `Could not restore ${file.name}; its backup remains at ${backup}.`);
        }
        throw writeError;
      }
      return;
    }
  }
  await fs.promises.rename(temporary, filename);
}

async function downloadModelFile(directory, file, fetchFile) {
  const filename = path.join(directory, file.name);
  const temporary = `${filename}.download.${crypto.randomUUID()}`;
  // Time out waiting for a response or a stalled body, not the whole transfer, so slow connections can finish.
  const controller = new AbortController();
  let timer;
  const abortAfter = ms => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(new Error(`The download for ${file.name} stopped responding.`)), ms);
  };
  try {
    if (file.content === undefined) abortAfter(180000);
    const response = file.content !== undefined ? new Response(file.content) : await fetchFile(file.url || `${MODEL_URL}/${file.name}`, {
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Could not download ${file.name}: HTTP ${response.status}.`);
    if (!response.body) throw new Error(`The download for ${file.name} had no content.`);
    abortAfter(60000);
    let size = 0;
    const limit = new Transform({
      transform(chunk, _encoding, callback) {
        abortAfter(60000);
        size += chunk.length;
        callback(size > file.size ? new Error(`The download for ${file.name} exceeded its expected size.`) : null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body), limit, fs.createWriteStream(temporary, { flags: 'wx' }));
    await verifyModelFile(temporary, file);
    await installModelFile(filename, temporary, file);
  } finally {
    clearTimeout(timer);
    try { await fs.promises.unlink(temporary); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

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

if (require.main === module) {
  ensureSpeechModel().then(() => ensureWakeModel()).catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { ensureSpeechModel, ensureWakeModel, downloadModelFile };
