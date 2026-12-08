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

module.exports = { parseDesktopEntry, applicationFolders, scanApplications, launchApplication };
