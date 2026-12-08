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

module.exports = { parseDesktopEntry, applicationFolders, scanApplications, launchApplication, toolCandidates, openTool, systemCommand };
