// Downloads pinned speech model files and installs each one only after its size and sha256 match.
// Used by the main process (on an explicit request in Voice settings) and by scripts/ensure-speech-model.cjs.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { MODEL_URL, verifyModelFile } = require('./speech-model');

const TEMPORARY = /\.(?:download|invalid)\.[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/;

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
      // A failed file can be as large as the model; do not leave it in the cache.
      await fs.promises.rm(backup, { force: true });
      return;
    }
  }
  await fs.promises.rename(temporary, filename);
}

async function downloadModelFile(directory, file, fetchFile, { baseUrl = MODEL_URL, signal, onData = () => {} } = {}) {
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
    signal?.throwIfAborted();
    if (file.content === undefined) abortAfter(180000);
    const response = file.content !== undefined ? new Response(file.content) : await fetchFile(file.url || `${baseUrl}/${file.name}`, {
      signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
    });
    if (!response.ok) throw new Error(`Could not download ${file.name}: HTTP ${response.status}.`);
    if (!response.body) throw new Error(`The download for ${file.name} had no content.`);
    abortAfter(60000);
    let size = 0;
    const limit = new Transform({
      transform(chunk, _encoding, callback) {
        abortAfter(60000);
        size += chunk.length;
        if (size <= file.size) onData(chunk.length);
        callback(size > file.size ? new Error(`The download for ${file.name} exceeded its expected size.`) : null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body), limit, fs.createWriteStream(temporary, { flags: 'wx' }), signal ? { signal } : {});
    await verifyModelFile(temporary, file);
    await installModelFile(filename, temporary, file);
  } finally {
    clearTimeout(timer);
    try { await fs.promises.unlink(temporary); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

// Downloads the missing or invalid files of a manifest model. Every file is verified before it is installed.
// onProgress({ received, total }) reports whole-percent steps of the bytes still needed.
async function downloadSpeechModel(model, directory, { fetchFile = fetch, signal, onProgress = () => {}, report = () => {} } = {}) {
  await fs.promises.mkdir(directory, { recursive: true });
  // shortcut: an interrupted download restarts its file instead of resuming; add HTTP ranges if retries prove costly.
  for (const name of await fs.promises.readdir(directory)) {
    if (TEMPORARY.test(name)) await fs.promises.rm(path.join(directory, name), { force: true });
  }
  const needed = [];
  for (const file of model.files) {
    signal?.throwIfAborted();
    try { await verifyModelFile(path.join(directory, file.name), file); }
    catch (error) {
      if (!['LOCAL_MODEL_MISSING', 'LOCAL_MODEL_INVALID'].includes(error.code)) throw error;
      needed.push(file);
    }
  }
  const total = needed.reduce((sum, file) => sum + file.size, 0);
  let received = 0, reported = -1;
  const progress = bytes => {
    received += bytes;
    const percent = total ? Math.floor(received * 100 / total) : 100;
    if (percent !== reported) { reported = percent; onProgress({ received, total }); }
  };
  progress(0);
  for (const file of needed) {
    report(`Preparing offline speech: ${file.name}`);
    const before = received;
    await downloadModelFile(directory, file, fetchFile, { baseUrl: model.url, signal, onData: progress });
    progress(file.size - (received - before));
  }
}

module.exports = { installModelFile, downloadModelFile, downloadSpeechModel };
