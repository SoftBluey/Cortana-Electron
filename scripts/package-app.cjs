const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const toolsetVersion = '1.2.1';
const toolsetDigest = '2e43e1f7ea58a38822d060f1f437f1201fae7d293ae3b45167a9eea41d440353';
const toolsetUrl = 'https://github.com/electron-userland/electron-builder-binaries/releases/download/appimage%401.2.1/appimage-tools-runtime-20251108.tar.gz';

async function prepareAppImageTools() {
  const cache = path.join(root, '.appimage-tools');
  const directory = path.join(cache, 'appimage-' + toolsetVersion);
  const ready = () => fs.existsSync(path.join(directory, 'mksquashfs')) &&
    fs.existsSync(path.join(directory, 'runtimes', 'runtime-x64'));
  if (ready()) return directory;

  fs.mkdirSync(cache, { recursive: true });
  const staged = fs.mkdtempSync(path.join(cache, 'download-'));
  try {
    console.log('Preparing the pinned Linux AppImage build tools ' + toolsetVersion + '.');
    const response = await fetch(toolsetUrl, { signal: AbortSignal.timeout(180000) });
    if (!response.ok) throw new Error('AppImage toolset download failed with HTTP ' + response.status);
    const contents = Buffer.from(await response.arrayBuffer());
    if (createHash('sha256').update(contents).digest('hex') !== toolsetDigest) {
      throw new Error('AppImage toolset checksum did not match.');
    }

    const archive = path.join(staged, 'toolset.tar.gz');
    const files = path.join(staged, 'files');
    fs.writeFileSync(archive, contents, { flag: 'wx' });
    fs.mkdirSync(files);
    execFileSync('tar', ['-xzf', archive, '-C', files], { stdio: 'inherit' });
    try {
      fs.renameSync(files, directory);
    } catch (error) {
      // Another build may have completed preparation while this one unpacked.
      if (!ready()) throw error;
    }
    if (!ready()) throw new Error('AppImage toolset was incomplete after extraction.');
    return directory;
  } finally {
    fs.rmSync(staged, { recursive: true, force: true });
  }
}

async function build() {
  const env = { ...process.env };
  const args = [require.resolve('electron-builder/cli.js'), '--publish', 'never'];
  let staging;
  try {
    if (process.platform === 'linux') {
      process.umask(0o022);
      // FPM preserves the mode of the source icon when it installs it under /usr/share.
      // The input can come from a private checkout, so stage a readable copy.
      staging = fs.mkdtempSync(path.join(os.tmpdir(), 'cortana-package-'));
      const icon = path.join(staging, 'cortana-linux.png');
      fs.copyFileSync(path.join(root, require('../package.json').build.linux.icon), icon);
      fs.chmodSync(icon, 0o644);
      args.push('--config.linux.icon=' + icon);
      // Builder 26 uses the static runtime from its 1.0.3 setting. The newer
      // wrapper avoids loading an older zstd into Ubuntu's host tools.
      if (!env.APPIMAGE_TOOLS_PATH) env.APPIMAGE_TOOLS_PATH = await prepareAppImageTools();
    } else if (process.platform === 'win32' && !env.ELECTRON_BUILDER_NSIS_DIR?.trim()) {
      const builderRequire = createRequire(args[0]);
      const { getMakeNsisPath } = builderRequire('app-builder-lib/out/toolsets/windows');
      const { nsis, toolsets } = require('../package.json').build;
      const compiler = await getMakeNsisPath(toolsets.nsis, nsis.customNsisBinary);
      // Builder verifies the bundle. Invoke its native compiler directly so
      // the batch launcher cannot reinterpret quoted NSIS preprocessor commands.
      if (path.extname(compiler.path) === '.cmd') {
        env.ELECTRON_BUILDER_NSIS_DIR = path.join(path.dirname(compiler.path), 'windows');
        if (!fs.existsSync(path.join(env.ELECTRON_BUILDER_NSIS_DIR, 'Bin', 'makensis.exe'))) {
          throw new Error('The pinned NSIS bundle is missing the native Windows compiler.');
        }
      }
    }
    if (process.platform === 'win32' && env.CORTANA_WITHOUT_EVA === '1') {
      const pkgBuild = require('../package.json').build;
      const filteredResources = (pkgBuild.win?.extraResources || []).filter(entry => entry.from !== 'voice/eva');
      const overrideDir = staging ||= fs.mkdtempSync(path.join(os.tmpdir(), 'cortana-package-'));
      const overrideFile = path.join(overrideDir, 'builder-no-eva.json');
      fs.writeFileSync(overrideFile, JSON.stringify({ ...pkgBuild, win: { ...pkgBuild.win, extraResources: filteredResources } }));
      args.push('--config', overrideFile);
      console.log('Packaging Windows build without voice/eva (CORTANA_WITHOUT_EVA=1).');
    }
    execFileSync(process.execPath, [...args, ...process.argv.slice(2)], { cwd: root, env, stdio: 'inherit' });
  } finally {
    if (staging) fs.rmSync(staging, { recursive: true, force: true });
  }
}

build().catch(error => {
  if (!Number.isInteger(error.status)) console.error(error.message);
  process.exitCode = error.status || 1;
});
