// Linux counterparts for the Windows desktop integrations that main.js wires up.
const fs = require('node:fs/promises');
const fssync = require('node:fs');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');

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
    return { success: false, error: 'Cortana could not access the default playback device. Check that pactl is installed.' };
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

async function mediaManager(run = runTool) {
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

module.exports = { parseDesktopEntry, applicationFolders, scanApplications, launchApplication, openReleasePage, toolCandidates, openTool,
  runSystemCommand, volume, audioDefaults, bluezCardNameFromInput, parseBluezCardProfile, waitForBluetoothCaptureReady, mediaManager, appImagePath, loginItems };
