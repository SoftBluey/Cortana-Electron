const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const linux = require('../lib/linux');
const { createMedia } = require('../lib/media');
const { createStartup } = require('../lib/startup');

const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cortana-linux-test-'));
const entry = (name, extra = '') => `[Desktop Entry]\nType=Application\nName=${name}\nName[de]=Falsch\nExec=/usr/bin/${name.toLowerCase()} --new %U\n${extra}\n[Desktop Action other]\nName=Other\nExec=other\n`;

test('desktop entries give the unlocalized name and a command without field codes', () => {
  assert.deepEqual(linux.parseDesktopEntry(entry('Files')), { name: 'Files', exec: '/usr/bin/files --new' });
  assert.equal(linux.parseDesktopEntry('[Desktop Entry]\nType=Application\nName=Odd\nExec=sh -c "echo 100%% %f"').exec, 'sh -c "echo 100% "');
});

test('hidden, terminal, link and incomplete entries are not offered as applications', () => {
  for (const extra of ['NoDisplay=true', 'Hidden=true', 'Terminal=true']) assert.equal(linux.parseDesktopEntry(entry('Tool', extra)), null);
  assert.equal(linux.parseDesktopEntry('[Desktop Entry]\nType=Link\nName=Site\nURL=https://example.com'), null);
  assert.equal(linux.parseDesktopEntry('[Desktop Action other]\nName=Other\nExec=other'), null);
});

test('application scan reads nested folders and lets the user folder override system entries', async () => {
  const root = temporary();
  const [user, system] = ['user', 'system'].map(name => path.join(root, name, 'applications'));
  fs.mkdirSync(path.join(system, 'kde'), { recursive: true });
  fs.mkdirSync(user, { recursive: true });
  fs.writeFileSync(path.join(system, 'editor.desktop'), entry('Editor'));
  fs.writeFileSync(path.join(system, 'kde', 'paint.desktop'), entry('Paint'));
  fs.writeFileSync(path.join(system, 'removed.desktop'), entry('Removed'));
  fs.writeFileSync(path.join(user, 'editor.desktop'), entry('My Editor'));
  fs.writeFileSync(path.join(user, 'removed.desktop'), entry('Removed', 'Hidden=true'));
  const applications = await linux.scanApplications([user, system, path.join(root, 'missing')]);
  assert.deepEqual([...applications], [['My Editor', path.join(user, 'editor.desktop')], ['Paint', path.join(system, 'kde', 'paint.desktop')]]);
  assert.deepEqual(linux.applicationFolders({ XDG_DATA_HOME: '/h', XDG_DATA_DIRS: '/a:/b:/a' }), ['/h/applications', '/a/applications', '/b/applications']);
});

test('Windows tool names open the first installed Linux equivalent', async () => {
  const tried = [];
  const launch = installed => async (file, args) => { tried.push([file, ...args]); return file === installed; };
  assert.equal(await linux.openTool('calc', launch('gnome-calculator')), true);
  assert.deepEqual(tried, [['kcalc'], ['gnome-calculator']]);
  assert.equal(linux.toolCandidates('ms-settings:display')[0][0], linux.toolCandidates('control')[0][0]);
  assert.equal(linux.toolCandidates('cmd')[0][0], linux.toolCandidates('PowerShell')[0][0]);
  assert.deepEqual(linux.toolCandidates('explorer'), [['xdg-open', os.homedir()]]);
  assert.equal(await linux.openTool('notepad', async () => false), false);
  for (const unknown of ['rm -rf /', 'constructor', '']) assert.deepEqual(linux.toolCandidates(unknown), []);
});

test('lock and power requests are translated, other commands pass through', () => {
  assert.match(linux.systemCommand('rundll32.exe user32.dll,LockWorkStation'), /^loginctl lock-session/);
  assert.match(linux.systemCommand('shutdown /s /t 10'), /poweroff/);
  assert.match(linux.systemCommand('shutdown /r /t 10'), /reboot/);
  assert.match(linux.systemCommand('shutdown /l'), /terminate-session/);
  for (const command of ['echo hi', 'toString']) assert.equal(linux.systemCommand(command), command);
});

