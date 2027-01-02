const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const STEAM_URI_RE = /^steam:\/\/rungameid\/(\d{1,10})$/;
const MAX_VDF_BYTES = 512 * 1024;
const MAX_ACF_BYTES = 64 * 1024;
const MAX_ICON_BYTES = 256 * 1024;
const MAX_MANIFESTS_PER_LIBRARY = 2000;
const SKIP_APP_IDS = new Set(['228980']); // Steamworks Common Redistributables
const SKIP_NAME_RE = /^(?:Steamworks Common Redistributables|Proton(?:\s|$|-)|Steam Linux Runtime\b|SteamVR$)/i;

function isSteamGameUri(target) {
  return typeof target === 'string' && STEAM_URI_RE.test(target);
}

function steamAppIdFromUri(target) {
  const match = typeof target === 'string' && target.match(STEAM_URI_RE);
  return match ? match[1] : '';
}

function unescapeVdfValue(raw) {
  return raw.replace(/\\\\/g, '\\').replace(/\\"/g, '"');
}

function hasControlChars(str) {
  return /[\x00-\x1f\x7f]/.test(str);
}

// Parse Steam's libraryfolders.vdf (both modern "path" entries and legacy numeric path entries).
function parseLibraryFoldersVdf(text) {
  if (typeof text !== 'string' || !text) return [];
  const modern = [];
  const legacy = [];
  const pairRe = /^\s*"([^"\r\n]+)"\s+"((?:\\.|[^"\\\r\n])*)"\s*$/gm;
  let match;
  while ((match = pairRe.exec(text)) !== null) {
    const key = match[1].toLowerCase();
    const value = unescapeVdfValue(match[2]).trim();
    if (!value || value.length > 2048 || hasControlChars(value)) continue;
    if (key === 'path') {
      modern.push(value);
    } else if (/^\d+$/.test(key) && (path.isAbsolute(value) || /^[a-z]:[\\/]/i.test(value))) {
      legacy.push(value);
    }
  }
  return modern.length ? modern : legacy;
}

// Parse a Steam appmanifest_<appid>.acf file and return installed game metadata or null.
function parseAppManifest(text) {
  if (typeof text !== 'string' || !text) return null;
  let appid = '';
  let name = '';
  let stateFlags = '';
  const pairRe = /^\s*"([^"\r\n]+)"\s+"((?:\\.|[^"\\\r\n])*)"\s*$/gm;
  let match;
  while ((match = pairRe.exec(text)) !== null) {
    const key = match[1].toLowerCase();
    if (key === 'appid' && !appid) appid = unescapeVdfValue(match[2]).trim();
    else if (key === 'name' && !name) name = unescapeVdfValue(match[2]).trim();
    else if (key === 'stateflags' && !stateFlags) stateFlags = unescapeVdfValue(match[2]).trim();
    if (appid && name && stateFlags) break;
  }
  if (!/^\d{1,10}$/.test(appid)) return null;
  if (!name || name.length > 256 || hasControlChars(name)) return null;
  // Bit 4 (0x04) = StateFullyInstalled in Steam's AppState flags.
  const flags = Number.parseInt(stateFlags, 10);
  if (!Number.isFinite(flags) || (flags & 4) === 0) return null;
  if (SKIP_APP_IDS.has(appid) || SKIP_NAME_RE.test(name)) return null;
  return { appid, name, uri: `steam://rungameid/${appid}` };
}

function readRegistryString(key, value) {
  return new Promise(resolve => {
    execFile('reg.exe', ['query', key, '/v', value], { timeout: 3000, windowsHide: true }, (error, stdout) => {
      if (error || !stdout) return resolve('');
      const match = String(stdout).match(/\sREG_(?:SZ|EXPAND_SZ)\s+(.+?)\s*$/im);
      resolve(match ? match[1].trim() : '');
    });
  });
}

function dedupePaths(candidates, platform = process.platform) {
  const seen = new Set();
  const result = [];
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim() || hasControlChars(raw)) continue;
    const normalized = path.normalize(raw.trim());
    const key = platform === 'win32' ? normalized.toLowerCase() : normalized;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
  }
  return result;
}

async function discoverSteamRoots({
  platform = process.platform,
  env = process.env,
  homeDir = os.homedir(),
  readReg = readRegistryString,
  fsModule = fs,
} = {}) {
  const candidates = [];
  if (platform === 'win32') {
    const [hkcu, hklm] = await Promise.all([
      readReg('HKCU\\Software\\Valve\\Steam', 'SteamPath').catch(() => ''),
      readReg('HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath').catch(() => ''),
    ]);
    if (hkcu) candidates.push(hkcu);
    if (hklm) candidates.push(hklm);
    const pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const pf = env.ProgramFiles || 'C:\\Program Files';
    candidates.push(path.join(pf86, 'Steam'), path.join(pf, 'Steam'));
  } else if (platform === 'linux') {
    candidates.push(
      path.join(homeDir, '.local', 'share', 'Steam'),
      path.join(homeDir, '.steam', 'steam'),
      path.join(homeDir, '.steam', 'debian-installation'),
      path.join(homeDir, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'),
    );
  }
  const unique = dedupePaths(candidates, platform);
  const existing = [];
  for (const dir of unique) {
    const stat = await fsModule.stat(dir).catch(() => null);
    if (stat?.isDirectory()) existing.push(dir);
  }
  return existing;
}

async function readTextBounded(filePath, maxBytes, fsModule = fs) {
  const stat = await fsModule.stat(filePath).catch(() => null);
  if (!stat?.isFile() || stat.size === 0 || stat.size > maxBytes) return '';
  return fsModule.readFile(filePath, 'utf8').catch(() => '');
}

async function scanSteamGames({
  roots,
  platform = process.platform,
  env = process.env,
  homeDir = os.homedir(),
  readReg = readRegistryString,
  fsModule = fs,
} = {}) {
  const steamRoots = Array.isArray(roots)
    ? dedupePaths(roots, platform)
    : await discoverSteamRoots({ platform, env, homeDir, readReg, fsModule });

  const libraryCandidates = [...steamRoots];
  for (const root of steamRoots) {
    const vdfPath = path.join(root, 'steamapps', 'libraryfolders.vdf');
    const vdfText = await readTextBounded(vdfPath, MAX_VDF_BYTES, fsModule);
    if (vdfText) libraryCandidates.push(...parseLibraryFoldersVdf(vdfText));
  }

  const libraries = dedupePaths(libraryCandidates, platform);
  const games = new Map();
  for (const library of libraries) {
    const steamappsDir = path.join(library, 'steamapps');
    const entries = await fsModule.readdir(steamappsDir).catch(() => []);
    const manifests = entries
      .filter(file => /^appmanifest_\d{1,10}\.acf$/i.test(file))
      .sort()
      .slice(0, MAX_MANIFESTS_PER_LIBRARY);
    // Read manifests in bounded parallel batches while preserving deterministic sort order.
    const BATCH_SIZE = 16;
    for (let i = 0; i < manifests.length; i += BATCH_SIZE) {
      const batch = manifests.slice(i, i + BATCH_SIZE);
      const texts = await Promise.all(
        batch.map(manifest => readTextBounded(path.join(steamappsDir, manifest), MAX_ACF_BYTES, fsModule)),
      );
      for (const text of texts) {
        const parsed = parseAppManifest(text);
        if (parsed && !games.has(parsed.name)) {
          games.set(parsed.name, parsed.uri);
        }
      }
    }
  }
  return { games, roots: steamRoots };
}

async function readIconDataUrl(filePath, fsModule = fs) {
  const stat = await fsModule.stat(filePath).catch(() => null);
  if (!stat?.isFile() || stat.size === 0 || stat.size > MAX_ICON_BYTES) return null;
  const bytes = await fsModule.readFile(filePath).catch(() => null);
  if (!bytes || bytes.length < 8) return null;
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
    return 'data:image/png;base64,' + bytes.toString('base64');
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'data:image/jpeg;base64,' + bytes.toString('base64');
  }
  return null;
}

async function findSteamGameIcon(appid, steamRoots, fsModule = fs) {
  if (!/^\d{1,10}$/.test(String(appid || '')) || !Array.isArray(steamRoots) || !steamRoots.length) {
    return null;
  }
  for (const root of steamRoots) {
    const cacheDir = path.join(root, 'appcache', 'librarycache');
    for (const candidate of [`${appid}_icon.jpg`, `${appid}_icon.png`]) {
      const url = await readIconDataUrl(path.join(cacheDir, candidate), fsModule);
      if (url) return url;
    }
    // Newer Steam clients store artwork inside appcache/librarycache/<appid>/:
    // square icons use a 40-char SHA1 hex filename (or an *icon* filename).
    const appDir = path.join(cacheDir, String(appid));
    const entries = await fsModule.readdir(appDir).catch(() => []);
    const images = entries.filter(name => /\.(?:jpg|jpeg|png)$/i.test(name)).sort();
    const candidates = [
      ...images.filter(name => /icon/i.test(name)),
      ...images.filter(name => /^[0-9a-f]{40}\.(?:jpg|jpeg|png)$/i.test(name)),
    ];
    for (const iconFile of candidates) {
      const url = await readIconDataUrl(path.join(appDir, iconFile), fsModule);
      if (url) return url;
    }
  }
  return null;
}

module.exports = {
  STEAM_URI_RE,
  isSteamGameUri,
  steamAppIdFromUri,
  parseLibraryFoldersVdf,
  parseAppManifest,
  discoverSteamRoots,
  scanSteamGames,
  findSteamGameIcon,
};
