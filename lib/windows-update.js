const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { releaseInfo } = require('./release');

// The renderer can request a version, never a download URL, filename or command.
function windowsInstaller(release, currentVersion) {
  const { available, remoteVersion } = releaseInfo(release, currentVersion);
  if (!available || !Array.isArray(release.assets)) return null;
  const name = 'Cortana-Electron-Setup-' + remoteVersion + '.exe';
  const matches = release.assets.filter(asset => asset?.name === name);
  const url = 'https://github.com/SoftBluey/Cortana-Electron/releases/download/' + release.tag_name + '/' + name;
  const asset = matches[0];
  if (matches.length !== 1 || asset.state !== 'uploaded' || asset.browser_download_url !== url ||
      !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > 512 * 1024 * 1024 ||
      !/^sha256:[0-9a-f]{64}$/.test(asset.digest)) return null;
  return { name, url, size: asset.size, digest: asset.digest };
}

async function installUpdate(asset, { temp, launch, current, fetchFile = fetch, signal }) {
  const directory = await fs.promises.mkdtemp(path.join(temp, 'Cortana-Setup-'));
  const filename = path.join(directory, asset.name);
  const timeout = AbortSignal.timeout(15 * 60 * 1000);
  const deadline = signal ? AbortSignal.any([timeout, signal]) : timeout;
  try {
    let response = await fetchFile(asset.url, { redirect: 'manual', signal: deadline });
    if (response.status === 302) {
      await response.body?.cancel();
      const target = new URL(response.headers.get('location'));
      if (target.origin !== 'https://release-assets.githubusercontent.com' || target.username || target.password)
        throw new Error('Unexpected download host');
      response = await fetchFile(target, { redirect: 'error', signal: deadline });
    }
    if (response.status !== 200 || !response.body) throw new Error('Download unavailable');
    const hash = createHash('sha256');
    let bytes = 0;
    await pipeline(response.body, async function* (chunks) {
      for await (const chunk of chunks) {
        bytes += chunk.length;
        if (bytes > asset.size) throw new Error('Unexpected installer size');
        hash.update(chunk);
        yield chunk;
      }
    }, fs.createWriteStream(filename + '.part', { flags: 'wx' }), { signal: deadline });
    if (bytes !== asset.size || 'sha256:' + hash.digest('hex') !== asset.digest)
      throw new Error('Installer verification failed');
    await fs.promises.rename(filename + '.part', filename);
    deadline.throwIfAborted();
    if (!current() || await launch(filename)) throw new Error('Could not open Setup');
  } catch (error) {
    await fs.promises.rm(directory, { recursive: true, force: true });
    throw error;
  }
}

module.exports = { windowsInstaller, installUpdate };
