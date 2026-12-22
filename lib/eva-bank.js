const { hash } = require('node:crypto');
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

async function loadClips(parts, signal, root = path.join(sourceRoot, 'recordings')) {
  const index = JSON.parse(await readVerified(path.join(root, 'index.json'), indexHash, signal));
  return Promise.all(parts.map(async part => {
    if (!part.id) return null;
    const digest = index[part.id];
    if (!digest) throw new Error('Unknown Eva clip');
    return readVerified(path.join(root, part.id + '.wav'), digest, signal);
  }));
}

async function verifyModel(root = sourceRoot) {
  for (const [file, digest] of Object.entries(model)) {
    await readVerified(path.join(root, file), digest);
  }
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

module.exports = { loadClips, verifyModel, verifyBank };
