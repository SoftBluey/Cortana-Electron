// Downloads the offline speech recognition model that Linux builds use (a 57 MB archive) into
// speech-model/. It is too large for the repository; the checksum pins the exact archive.
// Pass --force to download again, or --require to fail when it cannot be prepared.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
if (process.platform !== 'linux') process.exit(0);

// Kroko community streaming model by Banafo (CC-BY-SA), packaged for sherpa-onnx.
const NAME = 'sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06';
const URL = `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${NAME}.tar.bz2`;
const SHA256 = 'c8676e5ff9ac2a85296e53ee0fd4d5fb1db6770e7a7647166eeafe349ade6834';
const FILES = ['encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt', 'README.md'];
const target = path.join(__dirname, '..', 'speech-model');

if (!process.argv.includes('--force') && FILES.every(name => fs.existsSync(path.join(target, name)))) process.exit(0);

(async () => {
  console.log('Downloading the offline speech model (57 MB, one time)...');
  const response = await fetch(URL);
  if (!response.ok) throw new Error(`the download returned HTTP ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer());
  if (crypto.createHash('sha256').update(archive).digest('hex') !== SHA256) throw new Error('the download did not match its checksum');
  fs.mkdirSync(target, { recursive: true });
  const file = path.join(target, 'model.tar.bz2');
  fs.writeFileSync(file, archive);
  try { execFileSync('tar', ['-xjf', file, '-C', target, '--strip-components=1', ...FILES.map(name => `${NAME}/${name}`)]); }
  finally { fs.rmSync(file, { force: true }); }
  console.log('Speech model ready.');
})().catch(error => {
  console.error(`Could not prepare the speech model: ${error.message}.\nVoice recognition stays off until this succeeds; everything else works.`);
  process.exitCode = process.argv.includes('--require') ? 1 : 0;
});
