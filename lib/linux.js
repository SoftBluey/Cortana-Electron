// Linux counterparts for the Windows desktop integrations that main.js wires up.
const fs = require('node:fs/promises');
const fssync = require('node:fs');
const os = require('node:os');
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
function parseDesktopEntry(text) {
  const section = text.split(/^\[/m).find(part => part.startsWith('Desktop Entry]')) || '';
  const get = key => section.match(new RegExp(`^${key}[ \\t]*=[ \\t]*(.*)$`, 'm'))?.[1].trim();
  if (get('Type') !== 'Application' || !get('Name') || !get('Exec')) return null;
  if ([get('NoDisplay'), get('Hidden'), get('Terminal')].includes('true')) return null;
  // Field codes such as %U stand for files or URLs; Cortana passes none.
  return { name: get('Name'), exec: get('Exec').replace(/%(.)/g, (_match, code) => code === '%' ? '%' : '').trim() };
}

function applicationFolders(env = process.env) {
  const data = [env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'),
    ...(env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':')];
  return [...new Set(data.filter(Boolean))].map(folder => path.join(folder, 'applications'));
}

// Returns Map(name -> .desktop path). Earlier folders override later ones by file ID, as on the desktop.
async function scanApplications(folders = applicationFolders()) {
  const applications = new Map();
  const seen = new Set();
  for (const folder of folders) {
    const files = await fs.readdir(folder, { recursive: true }).catch(() => []);
    for (const file of files) {
      if (!file.endsWith('.desktop') || seen.has(file)) continue;
      seen.add(file);
      const entry = parseDesktopEntry(await fs.readFile(path.join(folder, file), 'utf8').catch(() => ''));
      if (entry && !applications.has(entry.name)) applications.set(entry.name, path.join(folder, file));
    }
  }
  return applications;
}

// shortcut: runs Exec directly, so entries that only start through D-Bus activation
// will not open; switch to `gio launch` if that turns out to matter.
async function launchApplication(file) {
  const entry = parseDesktopEntry(await fs.readFile(file, 'utf8').catch(() => ''));
  // Exec quoting follows shell rules, so sh runs it the way the desktop would.
  return entry ? start('sh', ['-c', entry.exec]) : false;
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

// The renderer sends Windows command lines for its lock and power requests.
// $XDG_SESSION_ID is unquoted so loginctl falls back to the caller's session when it is unset.
const SYSTEM_COMMANDS = {
  'rundll32.exe user32.dll,LockWorkStation': 'loginctl lock-session $XDG_SESSION_ID',
  'shutdown /s /t 10': 'sleep 10 && systemctl poweroff',
  'shutdown /r /t 10': 'sleep 10 && systemctl reboot',
  'shutdown /l': 'loginctl terminate-session $XDG_SESSION_ID',
};
const systemCommand = command => Object.hasOwn(SYSTEM_COMMANDS, command) ? SYSTEM_COMMANDS[command] : command;

// --- Volume: pactl talks to both PulseAudio and PipeWire's pulse server.
async function volume(action, level, run = runTool) {
  const sink = '@DEFAULT_SINK@';
  const read = async () => Number((await run('pactl', ['get-sink-volume', sink])).match(/(\d+)%/)?.[1]);
  try {
    if (action === 'mute' || action === 'unmute') await run('pactl', ['set-sink-mute', sink, action === 'mute' ? '1' : '0']);
    if (action === 'volup' || action === 'voldown') level = await read() + (action === 'volup' ? 5 : -5);
    if (['setvolume', 'volup', 'voldown'].includes(action)) {
      if (!Number.isFinite(level)) throw new Error('Unreadable volume');
      await run('pactl', ['set-sink-volume', sink, Math.round(Math.max(0, Math.min(100, level))) + '%']);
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

// --- Startup: an XDG autostart entry, exposed with Electron's login-item shape for lib/startup.js.
function loginItems(name, file = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart', 'cortana-electron.desktop')) {
  return {
    getLoginItemSettings() {
      let text;
      try { text = fssync.readFileSync(file, 'utf8'); }
      catch (error) { if (error.code === 'ENOENT') return { launchItems: [] }; throw error; }
      // Desktop settings tools disable an entry by marking it hidden rather than deleting it.
      return { launchItems: [{ name, scope: 'user', enabled: !/^(Hidden=true|X-GNOME-Autostart-enabled=false)$/m.test(text) }] };
    },
    setLoginItemSettings({ openAtLogin, enabled, path: executable, args = [] }) {
      if (!openAtLogin) return fssync.rmSync(file, { force: true });
      fssync.mkdirSync(path.dirname(file), { recursive: true });
      const quoted = executable.replace(/(["`$\\])/g, '\\$1').replace(/%/g, '%%');
      fssync.writeFileSync(file, ['[Desktop Entry]', 'Type=Application', 'Name=Cortana Electron',
        `Exec="${quoted}" ${args.join(' ')}`.trim(), 'Terminal=false', ...(enabled ? [] : ['Hidden=true']), ''].join('\n'));
    },
  };
}

module.exports = { parseDesktopEntry, applicationFolders, scanApplications, launchApplication, toolCandidates, openTool,
  systemCommand, volume, audioDefaults, mediaManager, loginItems };
