const { hash } = require('node:crypto');
const fssync = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const model = require('./eva-model.json');

// SHA-256 of the ordered ID -> WAV digest index for the 1607 en-US decode.
// Verify again at playback so a missing, stale or replaced clip falls back to TTS.
const indexHash = 'd442158321a789e5d8295a109c5f4ec2fd8d3f31bf76fc7fd28de94b7d207e8d';
const sourceRoot = path.join(__dirname, '..', 'voice', 'eva');

async function readVerified(file, digest, signal) {
  signal?.throwIfAborted();
  const info = await fs.stat(file);
  if (!info.isFile() || info.size > 8 * 1024 * 1024) throw new Error('Invalid Eva file');
  const data = await fs.readFile(file, { signal });
  if (!digest || hash('sha256', data) !== digest) throw new Error('Eva checksum mismatch');
  return data;
}

const MAX_CACHED_CLIPS = 256;
const indexCache = new Map();
const clipCache = new Map();

function rememberClip(cacheKey, data) {
  if (clipCache.has(cacheKey)) clipCache.delete(cacheKey);
  clipCache.set(cacheKey, data);
  if (clipCache.size > MAX_CACHED_CLIPS) {
    const oldest = clipCache.keys().next().value;
    clipCache.delete(oldest);
  }
}

async function readIndex(root, signal) {
  signal?.throwIfAborted();
  const resolved = path.resolve(root);
  const cached = indexCache.get(resolved);
  if (cached) return cached;
  const parsed = JSON.parse(await readVerified(path.join(resolved, 'index.json'), indexHash, signal));
  indexCache.set(resolved, parsed);
  return parsed;
}

async function loadClips(parts, signal, root = path.join(sourceRoot, 'recordings')) {
  const resolved = path.resolve(root);
  const index = await readIndex(resolved, signal);
  return Promise.all(parts.map(async part => {
    if (!part.id) return null;
    signal?.throwIfAborted();
    const digest = index[part.id];
    if (!digest) throw new Error('Unknown Eva clip');
    const cacheKey = `${resolved}\0${part.id}`;
    const cached = clipCache.get(cacheKey);
    if (cached) {
      rememberClip(cacheKey, cached);
      return cached;
    }
    const data = await readVerified(path.join(resolved, part.id + '.wav'), digest, signal);
    rememberClip(cacheKey, data);
    return data;
  }));
}

async function verifyModel(root = sourceRoot) {
  await Promise.all(Object.entries(model).map(([file, digest]) =>
    readVerified(path.join(root, file), digest)));
}

async function verifyBank(root = sourceRoot) {
  await verifyModel(root);
  const directory = path.join(root, 'recordings');
  const index = JSON.parse(await readVerified(path.join(directory, 'index.json'), indexHash));
  for (const [id, digest] of Object.entries(index)) {
    await readVerified(path.join(directory, id + '.wav'), digest);
  }
  return Object.keys(index).length;
}

function evaPresent(root = sourceRoot) {
  try {
    return fssync.statSync(root).isDirectory();
  } catch {
    return false;
  }
}

module.exports = { evaPresent, loadClips, verifyModel, verifyBank };
