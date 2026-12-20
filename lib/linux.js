// Linux counterparts for the Windows desktop integrations that main.js wires up.
const fs = require('node:fs/promises');
const fssync = require('node:fs');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { execFile, execFileSync, spawn } = require('node:child_process');
const { localize } = require('./i18n');

// LC_ALL=C keeps tool output in the English form parsed below.
const runTool = (file, args) => new Promise((resolve, reject) => execFile(file, args,
  { timeout: 5000, maxBuffer: 262144, env: { ...process.env, LC_ALL: 'C' } }, (error, stdout) => error ? reject(error) : resolve(stdout)));

function start(file, args = []) {
  return new Promise(resolve => {
    const child = spawn(file, args, { detached: true, stdio: 'ignore' });
    child.once('error', () => resolve(false));
    child.once('spawn', () => { child.unref(); resolve(true); });
  });
}

// --- Applications: desktop entries take the place of Start Menu shortcuts.
// Only the scan passes the current desktops, to leave out entries their menus hide.
function parseDesktopEntry(text, desktops) {
  const section = text.split(/^\[/m).find(part => part.startsWith('Desktop Entry]')) || '';
  const get = key => section.match(new RegExp(`^${key}[ \\t]*=[ \\t]*(.*)$`, 'm'))?.[1].trim();
  const name = get('Name');
  if (get('Type') !== 'Application' || !name || !(get('Exec') || get('DBusActivatable') === 'true')) return null;
  if ([get('NoDisplay'), get('Hidden'), get('Terminal')].includes('true')) return null;
  const listed = key => (get(key) || '').split(';').some(item => desktops.includes(item));
  if (desktops && ((get('OnlyShowIn') && !listed('OnlyShowIn')) || listed('NotShowIn'))) return null;
  return { name };
}

function applicationFolders(env = process.env) {
  const data = [env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'),
    ...(env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':')];
  return [...new Set(data.filter(Boolean))].map(folder => path.join(folder, 'applications'));
}

// Returns Map(name -> .desktop path). Earlier folders override later ones by file ID, as on the desktop.
async function scanApplications(folders = applicationFolders(), desktops = (process.env.XDG_CURRENT_DESKTOP || '').split(':').filter(Boolean)) {
  const applications = new Map();
  const seen = new Set();
  for (const folder of folders) {
    const files = await fs.readdir(folder, { recursive: true }).catch(() => []);
    for (const file of files.sort()) {
      const id = file.split(path.sep).join('-');
      if (!file.endsWith('.desktop') || seen.has(id)) continue;
      seen.add(id);
      const entry = parseDesktopEntry(await fs.readFile(path.join(folder, file), 'utf8').catch(() => ''), desktops);
      if (entry && !applications.has(entry.name)) applications.set(entry.name, path.join(folder, file));
    }
  }
  return applications;
}

// The app inherits gio's stdio and environment, so it must not get runTool's pipes or C locale.
const launchTool = (file, args) => new Promise((resolve, reject) => spawn(file, args, { detached: true, stdio: 'ignore', timeout: 5000, killSignal: 'SIGKILL' })
  .once('error', reject).once('exit', code => code === 0 ? resolve() : reject(new Error(file + ' exited with ' + code))));

// GIO applies Desktop Entry quoting and field codes without interpreting the entry as shell source.
async function launchApplication(file, run = launchTool) {
  const entry = parseDesktopEntry(await fs.readFile(file, 'utf8').catch(() => ''));
  return entry ? run('gio', ['launch', file]).then(() => true, () => false) : false;
}

// Only called with the verified GitHub release URL from the main process.
// Wait for GIO's exit status, without handing the browser Electron's pipes.
async function openReleasePage(url, shell, run = launchTool) {
  try { await run('gio', ['open', url]); }
  catch { await shell.openExternal(url); }
}

// --- Built-in tools: the renderer asks for these by their Windows command names.
const TOOLS = {
  settings: ['systemsettings', 'gnome-control-center', 'xfce4-settings-manager', 'cinnamon-settings', 'mate-control-center', 'lxqt-config'],
  taskmgr: ['plasma-systemmonitor', 'gnome-system-monitor', 'ksysguard', 'xfce4-taskmanager', 'mate-system-monitor', 'lxtask'],
  terminal: ['xdg-terminal-exec', 'x-terminal-emulator', 'konsole', 'gnome-terminal', 'kgx', 'ptyxis', 'xfce4-terminal', 'mate-terminal', 'qterminal', 'alacritty', 'kitty', 'foot', 'xterm'],
  notepad: ['kwrite', 'gnome-text-editor', 'kate', 'gedit', 'mousepad', 'xed', 'pluma', 'featherpad', 'leafpad'],
  calc: ['kcalc', 'gnome-calculator', 'galculator', 'mate-calc', 'qalculate-gtk', 'qalculate-qt', 'xcalc'],
  mspaint: ['kolourpaint', 'drawing', 'pinta', 'krita', 'gimp'],
  snippingtool: ['spectacle', 'gnome-screenshot', 'xfce4-screenshooter', 'flameshot', 'ksnip'],
};

function toolCandidates(command) {
  const name = String(command).trim().split(/\s+/)[0].toLowerCase();
  if (name === 'explorer') return [['xdg-open', os.homedir()]];
  // Every Windows settings page opens the desktop's settings app.
  const tool = name.startsWith('ms-settings:') || name === 'control' ? 'settings' : ['cmd', 'powershell'].includes(name) ? 'terminal' : name;
  return (Object.hasOwn(TOOLS, tool) ? TOOLS[tool] : []).map(file => [file]);
}

// Resolves true once the first installed candidate has started.
async function openTool(command, launch = start) {
  for (const [file, ...args] of toolCandidates(command)) if (await launch(file, args)) return true;
  return false;
}

// Only the known built-in power actions are accepted here. Custom actions have their own route.
const SYSTEM_COMMANDS = new Map([
  ['rundll32.exe user32.dll,LockWorkStation', ['loginctl', 'lock-session']],
  ['shutdown /s /t 10', ['systemctl', 'poweroff']],
  ['shutdown /r /t 10', ['systemctl', 'reboot']],
  ['shutdown /l', ['loginctl', 'terminate-session']],
]);

async function runSystemCommand(command, run = runTool, wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  const target = SYSTEM_COMMANDS.get(command);
  if (!target) return false;
  const [file, action] = target;
  if (file === 'systemctl') await wait(10000);
  // 'self' fails for apps started outside the session scope, as GNOME and Plasma do; 'auto' finds the display session.
  const args = file === 'loginctl' ? [action, 'auto'] : [action];
  return run(file, args).then(() => true, () => false);
}

// --- Volume: pactl talks to both PulseAudio and PipeWire's pulse server.
async function volume(action, level, run = runTool) {
  const sink = '@DEFAULT_SINK@';
  const read = async () => Number((await run('pactl', ['get-sink-volume', sink])).match(/(\d+)%/)?.[1]);
  try {
    if (action === 'mute' || action === 'unmute') await run('pactl', ['set-sink-mute', sink, action === 'mute' ? '1' : '0']);
    let maximum = 100;
    if (action === 'volup' || action === 'voldown') {
      const current = await read();
      // A step keeps a desktop's boost above 100 percent rather than dropping to 100.
      maximum = Math.max(100, current);
      level = current + (action === 'volup' ? 5 : -5);
    }
    if (['setvolume', 'volup', 'voldown'].includes(action)) {
      if (!Number.isFinite(level)) throw new Error('Unreadable volume');
      await run('pactl', ['set-sink-volume', sink, Math.round(Math.max(0, Math.min(maximum, level))) + '%']);
    }
    const current = await read();
    if (!Number.isFinite(current)) throw new Error('Unreadable volume');
    return { success: true, volume: current, muted: /yes/.test(await run('pactl', ['get-sink-mute', sink])) };
  } catch (_) {
    return { success: false, error: localize('Cortana could not access the default playback device. Check that pactl is installed.') };
  }
}

// Default output and input for speech diagnostics, in the shape of the Windows endpoint inventory.
async function audioDefaults(run = runTool) {
  try {
    return await Promise.all([['Render', 'sink'], ['Capture', 'source']].map(async ([flow, kind]) => {
      const name = (await run('pactl', ['get-default-' + kind])).trim();
      return { flow, role: 'Console', id: name, name };
    }));
  } catch (_) { return { error: 'Audio defaults could not be read.' }; }
}

function rfcommDropIn(configHome = process.env.XDG_CONFIG_HOME, home = os.homedir()) {
  const root = configHome && path.isAbsolute(configHome) ? configHome : path.join(home, '.config');
  return path.join(root, 'wireplumber', 'wireplumber.conf.d', '51-cortana-rfcomm.conf');
}

const rfcommConfig = 'monitor.bluez.properties = {\n  bluez5.roles = [ a2dp_sink a2dp_source ]\n}\n';

async function hasRfcommConfig(file) {
  const existing = await fs.lstat(file).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!existing) return false;
  if (!existing.isFile() || existing.size !== Buffer.byteLength(rfcommConfig) ||
      await fs.readFile(file, 'utf8') !== rfcommConfig) {
    throw new Error(localize('I left {file} alone because it contains a different configuration.', { file }));
  }
  return true;
}

async function applyRfcommSetup(file, restart, setSettings) {
  const configured = await hasRfcommConfig(file);
  if (!configured) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    // Publish a complete file without replacing a concurrent user edit.
    const temporary = file + '.' + randomUUID();
    try {
      await fs.writeFile(temporary, rfcommConfig, { flag: 'wx' });
      await fs.link(temporary, file);
    } finally {
      await fs.unlink(temporary).catch(() => {});
    }
  }
  try {
    const error = await restart();
    if (error) throw new Error(error);
    // The RFCOMM monitor only runs when headset button handling is enabled.
    const saved = await setSettings({ headsetAssistantButton: true, headsetRfcommHfp: true });
    if (!saved.success) throw new Error(saved.error);
    return { success: true, rfcommEnabled: true };
  } catch (failure) {
    // Restore the prior file before asking WirePlumber to reload its old configuration.
    try {
      if (!configured && await hasRfcommConfig(file)) await fs.unlink(file);
      const error = await restart();
      if (error) throw new Error(error);
    } catch (rollback) {
      return { success: false, error: localize('{reason} Recovery failed: {detail}', {
        reason: failure.message, detail: rollback.message,
      }) };
    }
    return { success: false, error: failure.message };
  }
}

async function bluetoothProfiles(run = runTool) {
  try {
    const cards = JSON.parse(await run('pactl', ['-f', 'json', 'list', 'cards']));
    const profiles = new Map();
    for (const card of cards) {
      const match = /^bluez_card\.([\da-f]{2}(?:_[\da-f]{2}){5})$/i.exec(card.name);
      if (!match) continue;
      const available = Object.keys(card.profiles || {}).filter(key => card.profiles[key].available !== false);
      profiles.set(match[1].replace(/_/g, ':'), {
        stereo: available.some(key => key.startsWith('a2dp-sink')),
        handsFree: available.some(key => key.startsWith('headset-head-unit')),
      });
    }
    return profiles;
  } catch (_) { return null; }
}

// A service restart can leave the Bluetooth link up with only HFP connected.
// Recover the missing Audio Sink transport without changing the selected profile.
async function restoreBluetoothStereo(before, run = runTool, wait = abortableWait) {
  const targets = [...(before || [])].filter(([, profile]) => profile.stereo).map(([address]) => address);
  if (!targets.length) return null; // No known stereo device to recover.
  const attempted = new Set();
  for (let poll = 0; poll < 12; poll++) {
    await wait(500);
    const current = await bluetoothProfiles(run);
    if (!current) continue;
    if (targets.every(address => current.get(address)?.stereo)) return true;
    if (poll < 2 || poll > 8) continue;
    for (const address of targets) {
      const card = current.get(address);
      if (!card?.handsFree || card.stereo || attempted.has(address)) continue;
      attempted.add(address);
      try {
        await run('bluetoothctl', ['connect', address, '0000110b-0000-1000-8000-00805f9b34fb']);
      } catch (_) { /* Check actual profile availability even if BlueZ timed out. */ }
    }
  }
  return false;
}

function bluezCardNameFromInput(deviceId) {
  const match = String(deviceId || '').match(/bluez_(?:input|source)\.([0-9a-f]{2}(?:[:_][0-9a-f]{2}){5})/i);
  return match ? `bluez_card.${match[1].replace(/:/g, '_')}` : '';
}

function parseBluezCardProfile(pactlOutput, cardName) {
  if (!pactlOutput || !cardName) return { activeProfile: '', hasHeadsetProfile: false };
  let inCard = false;
  let activeProfile = '';
  let hasHeadsetProfile = false;
  for (const line of String(pactlOutput).split(/\r?\n/)) {
    const nameMatch = line.match(/^\s*Name:\s+(\S+)/);
    if (nameMatch) {
      if (inCard) break;
      inCard = nameMatch[1] === cardName;
      continue;
    }
    if (!inCard) continue;
    if (/^\s*(?:headset-head-unit|bap-duplex)\S*:/.test(line)) hasHeadsetProfile = true;
    const activeMatch = line.match(/^\s*Active Profile:\s+(.+)/);
    if (activeMatch) activeProfile = activeMatch[1].trim();
  }
  return { activeProfile, hasHeadsetProfile };
}

function abortableWait(ms, signal) {
  if (!ms || ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

async function waitForBluetoothCaptureReady({
  inputDeviceId = '',
  signal,
  run = runTool,
  wait = abortableWait,
  maxWaitMs = 1500,
  pollMs = 100,
  settleMs = 200,
} = {}) {
  const cardName = bluezCardNameFromInput(inputDeviceId);
  if (!cardName || signal?.aborted) return { switched: false };
  const readProfile = async () => {
    try { return parseBluezCardProfile(await run('pactl', ['list', 'cards']), cardName); }
    catch (_) { return { activeProfile: '', hasHeadsetProfile: false }; }
  };
  const initial = await readProfile();
  if (!initial.hasHeadsetProfile || !/^a2dp-/i.test(initial.activeProfile)) return { switched: false };
  const deadline = Date.now() + maxWaitMs;
  while (!signal?.aborted && Date.now() < deadline) {
    await wait(pollMs, signal);
    if (signal?.aborted) return { switched: false };
    const current = await readProfile();
    if (current.activeProfile && !/^a2dp-/i.test(current.activeProfile)) {
      await wait(settleMs, signal);
      return { switched: !signal?.aborted };
    }
  }
  return { switched: false };
}

// --- Media: MPRIS players, shaped like the Windows media session that lib/media.js drives.
const MPRIS_PATH = '/org/mpris/MediaPlayer2';
const MPRIS_PLAYER = 'org.mpris.MediaPlayer2.Player';
const PLAYBACK_STATUS = { Stopped: 3, Playing: 4, Paused: 5 };
const MAX_ARTWORK_BYTES = 2 * 1024 * 1024;
async function readArtwork(file) {
  // A player may supply a device, pipe, symlink or huge file. Bound reads even if it grows.
  const handle = await fs.open(file, fssync.constants.O_RDONLY | fssync.constants.O_NONBLOCK | fssync.constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || !stat.size || stat.size > MAX_ARTWORK_BYTES) return null;
    const bytes = Buffer.alloc(stat.size);
    const { bytesRead } = await handle.read(bytes, 0, stat.size, 0);
    return bytesRead === stat.size ? bytes : null;
  } finally { await handle.close(); }
}

function detectImageMime(buffer) {
  if (buffer && buffer.length >= 12) {
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
    if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) return 'image/gif';
    if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  }
  if (buffer && buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d) return 'image/bmp';
  return null;
}

async function resolveArtworkUrl(artUrl, readFile = readArtwork) {
  if (typeof artUrl !== 'string') return null;
  const url = artUrl.trim();
  if (!url) return null;
  if (/^https:\/\//i.test(url)) return url;
  if (/^data:image\/(?:png|jpeg|jpg|gif|webp|bmp|avif);base64,[A-Za-z0-9+/=\s]+$/i.test(url) && url.length <= 3_000_000) return url;
  if (/^file:\/\//i.test(url)) {
    try {
      const filePath = fileURLToPath(url);
      const buffer = await readFile(filePath);
      if (!buffer || !buffer.length || buffer.length > MAX_ARTWORK_BYTES) return null;
      const mime = detectImageMime(buffer);
      if (!mime) return null;
      return `data:${mime};base64,${buffer.toString('base64')}`;
    } catch {
      return null;
    }
  }
  return null;
}

function unescapeDbusString(value) {
  return value.replace(/\\(["\\])/g, '$1').trim();
}

function extractDbusStrings(text) {
  const strings = [];
  for (const match of text.matchAll(/string\s+"((?:\\.|[^"\\])*)"/g)) {
    const cleaned = unescapeDbusString(match[1]);
    if (cleaned) strings.push(cleaned);
  }
  return strings;
}

function parseMprisMetadata(output) {
  const result = { title: '', artist: '', albumTitle: '', artUrl: '' };
  if (typeof output !== 'string' || !output) return result;
  const entries = output.split(/\bdict entry\(/);
  for (const entry of entries) {
    const keyMatch = entry.match(/^\s*string\s+"([^"]+)"/);
    if (!keyMatch) continue;
    const key = keyMatch[1];
    const body = entry.slice(keyMatch[0].length);
    if (key === 'xesam:title') {
      result.title = extractDbusStrings(body)[0] || '';
    } else if (key === 'xesam:artist') {
      result.artist = extractDbusStrings(body).join(', ');
    } else if (key === 'xesam:album') {
      result.albumTitle = extractDbusStrings(body)[0] || '';
    } else if (key === 'mpris:artUrl') {
      result.artUrl = extractDbusStrings(body)[0] || '';
    }
  }
  return result;
}

async function mediaManager(run = runTool, readFile = readArtwork) {
  const send = (destination, ...message) => run('dbus-send', ['--session', '--print-reply', '--reply-timeout=3000', '--dest=' + destination, ...message]);
  const names = (await send('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus.ListNames'))
    .match(/org\.mpris\.MediaPlayer2\.[^"\s]+/g) || [];
  const players = await Promise.all(names.map(async name => ({ name,
    status: (await send(name, MPRIS_PATH, 'org.freedesktop.DBus.Properties.Get', 'string:' + MPRIS_PLAYER, 'string:PlaybackStatus')
      .catch(() => '')).match(/string "(\w+)"/)?.[1] })));
  // Prefer whatever is audible, then something that can resume.
  const player = ['Playing', 'Paused', 'Stopped'].map(status => players.find(item => item.status === status)).find(Boolean);
  const call = method => send(player.name, MPRIS_PATH, MPRIS_PLAYER + '.' + method).then(() => true, () => false);
  return { getCurrentSession: () => player ? {
    sourceAppUserModelId: player.name.split('.')[3],
    getPlaybackInfo: () => ({ playbackStatus: PLAYBACK_STATUS[player.status] }),
    tryPlayAsync: () => call('Play'), tryPauseAsync: () => call('Pause'), tryStopAsync: () => call('Stop'),
    trySkipNextAsync: () => call('Next'), trySkipPreviousAsync: () => call('Previous'),
    tryGetMediaPropertiesAsync: async () => {
      const [raw, identity] = await Promise.all([
        send(player.name, MPRIS_PATH, 'org.freedesktop.DBus.Properties.Get', 'string:' + MPRIS_PLAYER, 'string:Metadata'),
        send(player.name, MPRIS_PATH, 'org.freedesktop.DBus.Properties.Get', 'string:org.mpris.MediaPlayer2', 'string:Identity').catch(() => ''),
      ]);
      const parsed = parseMprisMetadata(raw);
      const artwork = await resolveArtworkUrl(parsed.artUrl, readFile);
      return { title: parsed.title, artist: parsed.artist, albumTitle: parsed.albumTitle, artwork, playerName: extractDbusStrings(identity)[0] };
    },
  } : null };
}

// AppImage runtimes export APPIMAGE and APPDIR to every descendant, including apps started from
// another AppImage's terminal. Trust APPIMAGE only when this executable runs from that APPDIR.
function appImagePath(env = process.env, executable = process.execPath) {
  const image = env.APPIMAGE || '';
  if (!path.isAbsolute(image) || /[\0-\x1f\x7f]/.test(image) || !path.isAbsolute(env.APPDIR || '')) return undefined;
  let folder;
  try { folder = fssync.realpathSync(env.APPDIR); } catch (_) { return undefined; }
  const relative = path.relative(folder, executable);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? image : undefined;
}

// --- Startup: an XDG autostart entry, exposed with Electron's login-item shape for lib/startup.js.
function autostartTarget(executable, args) {
  // Escape for the Exec argument and then for the desktop-entry string format.
  const quoted = executable.replace(/(["`$\\])/g, '\\$1').replace(/\\/g, '\\\\').replace(/%/g, '%%');
  return ['TryExec=' + executable.replaceAll('\\', '\\\\'), ('Exec="' + quoted + '" ' + args.join(' ')).trim()];
}

function loginItems(name, file = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart', 'cortana-electron.desktop')) {
  return {
    getLoginItemSettings({ path: executable, args = [] } = {}) {
      let text;
      try { text = fssync.readFileSync(file, 'utf8'); }
      catch (error) { if (error.code === 'ENOENT') return { launchItems: [] }; throw error; }
      // Desktop settings tools disable an entry by marking it hidden rather than deleting it.
      const lines = text.split(/\r?\n/);
      const targetChanged = executable && !autostartTarget(executable, args).every(line => lines.includes(line));
      return { launchItems: [{ name, scope: 'user', targetChanged,
        enabled: !/^(Hidden=true|X-GNOME-Autostart-enabled=false)\r?$/m.test(text) }] };
    },
    setLoginItemSettings({ openAtLogin, enabled, path: executable, args = [] }) {
      if (!openAtLogin) return fssync.rmSync(file, { force: true });
      fssync.mkdirSync(path.dirname(file), { recursive: true });
      const temporary = file + '.' + randomUUID();
      try {
        fssync.writeFileSync(temporary, ['[Desktop Entry]', 'Type=Application', 'Name=Cortana Electron',
          'Icon=cortana-electron', ...autostartTarget(executable, args), 'Terminal=false',
          ...(enabled ? [] : ['Hidden=true']), ''].join('\n'), { flag: 'wx', mode: 0o600 });
        fssync.renameSync(temporary, file);
      } finally {
        fssync.rmSync(temporary, { force: true });
      }
    },
  };
}

// --- X11 workArea fallback: Chromium's ClipWorkArea skips _NET_WORKAREA when
// a single virtual work area covers a shorter secondary monitor. Scope the
// fallback to the primary display (matching Chromium/GTK) to avoid adding a
// phantom panel margin on secondary monitors that have no panel.
function parseX11WorkArea(output) {
  if (typeof output !== 'string' || !output) return null;
  const workAreaMatch = output.match(/_NET_WORKAREA(?:\([^)]*\))?\s*=\s*([^\n]+)/);
  if (!workAreaMatch) return null;
  const values = workAreaMatch[1].split(',').map(part => Number.parseInt(part.trim(), 10));
  if (values.length < 4 || values.some(value => !Number.isInteger(value))) return null;
  const desktopMatch = output.match(/_NET_CURRENT_DESKTOP(?:\([^)]*\))?\s*=\s*(\d+)/);
  const desktop = desktopMatch ? Number.parseInt(desktopMatch[1], 10) : 0;
  const offset = desktop * 4 + 4 <= values.length ? desktop * 4 : 0;
  const [x, y, width, height] = values.slice(offset, offset + 4);
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

function readX11WorkArea() {
  return execFileSync('xprop', ['-root', '-notype', '_NET_WORKAREA', '_NET_CURRENT_DESKTOP'], {
    timeout: 250,
    maxBuffer: 65536,
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C' },
  });
}

function classicDisplay(screenApi, env = process.env) {
  // Under Wayland, XWayland's pointer position does not update over native
  // Wayland surfaces, so cursor-based selection sticks to a stale monitor.
  if (env.WAYLAND_DISPLAY) return screenApi.getPrimaryDisplay();
  return screenApi.getDisplayNearestPoint(screenApi.getCursorScreenPoint());
}

function effectiveWorkArea(display, { backend = '', isPrimary = true, displayEnv = process.env.DISPLAY, readRootProperties = readX11WorkArea } = {}) {
  const bounds = display?.bounds;
  const workArea = display?.workArea;
  if (!bounds || !workArea) return workArea;
  if (backend === 'wayland' || !isPrimary || !displayEnv) return workArea;
  if (workArea.x !== bounds.x || workArea.y !== bounds.y ||
      workArea.width !== bounds.width || workArea.height !== bounds.height) {
    return workArea;
  }
  let net;
  try {
    net = parseX11WorkArea(readRootProperties());
  } catch {
    return workArea;
  }
  if (!net) return workArea;
  const scale = display.scaleFactor > 0 ? display.scaleFactor : 1;
  // Round inward so fractional scales never overlap panels.
  const left = Math.max(bounds.x, Math.ceil(net.x / scale));
  const top = Math.max(bounds.y, Math.ceil(net.y / scale));
  const right = Math.min(bounds.x + bounds.width, Math.floor((net.x + net.width) / scale));
  const bottom = Math.min(bounds.y + bounds.height, Math.floor((net.y + net.height) / scale));
  return right > left && bottom > top
    ? { x: left, y: top, width: right - left, height: bottom - top }
    : workArea;
}

module.exports = { parseDesktopEntry, applicationFolders, scanApplications, launchApplication, openReleasePage, toolCandidates, openTool,
  hasRfcommConfig,
  runSystemCommand, volume, audioDefaults, rfcommDropIn, applyRfcommSetup, bluetoothProfiles, restoreBluetoothStereo, bluezCardNameFromInput, parseBluezCardProfile, waitForBluetoothCaptureReady, mediaManager, parseMprisMetadata, resolveArtworkUrl, appImagePath, loginItems,
  classicDisplay, parseX11WorkArea, effectiveWorkArea };
