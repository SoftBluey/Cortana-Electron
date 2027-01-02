const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');

// Some Office executables return Windows' generic application image even
// when they have artwork. Only pay for the native fallback in that case.
function associatedIcon(file) {
  const code = [
    '$ErrorActionPreference = "Stop"',
    'Add-Type -AssemblyName System.Drawing',
    '$icon = [Drawing.Icon]::ExtractAssociatedIcon($env:CORTANA_ICON_FILE)',
    '$stream = New-Object IO.MemoryStream',
    '$icon.ToBitmap().Save($stream, [Drawing.Imaging.ImageFormat]::Png)',
    '[Convert]::ToBase64String($stream.ToArray())',
  ].join('\n');
  return new Promise(resolve => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', code], {
      env: { ...process.env, CORTANA_ICON_FILE: file }, windowsHide: true, timeout: 4000, maxBuffer: 65536,
    }, (error, result) => resolve(error ? null : 'data:image/png;base64,' + result.trim()));
  });
}

let genericExe;

// Electron returns the generic shortcut image for .lnk files. Prefer the
// shortcut's explicit icon, then the program it launches. Never run the link.
async function windowsIcon(file, { app, shell, nativeImage }) {
  if (typeof file !== 'string' || /^[a-z][a-z0-9+.-]*:\/\//i.test(file)) return null;
  const { icon, target } = /\.lnk$/i.test(file) ? shell.readShortcutLink(file) : { target: file };
  let fallback;
  for (const source of new Set([icon, target])) {
    if (!/^[a-z]:[\\/].+\.(exe|ico)$/i.test(source)) continue;
    const ico = /\.ico$/i.test(source);
    const image = await (ico ? nativeImage.createThumbnailFromPath(source, { width: 32, height: 32 })
      : app.getFileIcon(source, { size: 'normal' })).catch(() => null);
    if (!image || image.isEmpty()) continue;
    const url = image.toDataURL();
    if (ico) return url;
    genericExe ??= app.getFileIcon(path.join(path.dirname(process.execPath), 'missing.exe'), { size: 'normal' })
      .then(icon => icon.toDataURL()).catch(() => null);
    if (url !== await genericExe) return url;
    fallback ??= source;
  }
  return fallback ? associatedIcon(fallback) : null;
}

// A .desktop file's own MIME icon is the launcher icon, not the app's.
// Look for the Icon key in the main group, including Flatpak's XDG exports.
async function linuxIcon(file, folders) {
  if (typeof file !== 'string' || /^[a-z][a-z0-9+.-]*:\/\//i.test(file)) return null;
  const text = await fs.readFile(file, 'utf8');
  const group = text.split(/^\[/m).find(part => part.startsWith('Desktop Entry]'));
  const icon = group?.match(/^Icon[ \t]*=[ \t]*(.+)$/m)?.[1].trim();
  if (!icon) return null;
  const candidates = [];
  if (path.isAbsolute(icon)) {
    candidates.push(icon);
  } else if (!/[\\/]/.test(icon)) {
    const name = icon.replace(/\.(png|svg)$/i, '');
    for (const folder of folders) {
      const root = path.dirname(folder);
      for (const size of [32, 48, 64, 128, 256, 24, 16]) {
        candidates.push(path.join(root, 'icons/hicolor', size + 'x' + size, 'apps', name + '.png'));
      }
      candidates.push(path.join(root, 'icons/hicolor/scalable/apps', name + '.svg'),
        path.join(root, 'pixmaps', name + '.png'), path.join(root, 'pixmaps', name + '.svg'));
    }
  }
  for (const filename of candidates) {
    if (!/\.(png|svg)$/i.test(filename)) continue;
    const stat = await fs.stat(filename).catch(() => null);
    if (!stat?.isFile() || stat.size > 256 * 1024) continue;
    const bytes = await fs.readFile(filename);
    const png = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
    if (!png && !/<svg[\s>]/i.test(bytes.toString('utf8', 0, 2048))) continue;
    return 'data:image/' + (png ? 'png' : 'svg+xml') + ';base64,' + bytes.toString('base64');
  }
  return null;
}

// Accept only a name in the main process's application index. Share pending
// lookups between keystrokes and discard cached icons on the next scan.
function applicationIcons(load) {
  const cache = new Map();
  return {
    clear: () => cache.clear(),
    prune(validPaths) {
      for (const file of cache.keys()) {
        if (!validPaths.has(file)) cache.delete(file);
      }
    },
    get(applications, name) {
      const file = typeof name === 'string' && applications.get(name);
      if (!file) return null;
      if (!cache.has(file)) {
        const request = load(file).catch(() => null);
        if (cache.size >= 128) cache.delete(cache.keys().next().value);
        cache.set(file, request);
      }
      return cache.get(file);
    },
  };
}

module.exports = { applicationIcons, windowsIcon, linuxIcon };
