const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const linux = require('../lib/linux');
const { createMedia } = require('../lib/media');
const { createStartup } = require('../lib/startup');

function temporary(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cortana-linux-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}
const entry = (name, extra = '') => `[Desktop Entry]\nType=Application\nName=${name}\nName[de]=Falsch\nExec=/usr/bin/${name.toLowerCase()} --new %U\n${extra}\n[Desktop Action other]\nName=Other\nExec=other\n`;

test('desktop entries give the unlocalized name and support D-Bus activation', () => {
  assert.deepEqual(linux.parseDesktopEntry(entry('Files')), { name: 'Files' });
  assert.deepEqual(linux.parseDesktopEntry('[Desktop Entry]\nType=Application\nName=Bus\nDBusActivatable=true'), { name: 'Bus' });
});

test('discovered desktop entries are delegated to GIO as a single path argument', async t => {
  const app = path.join(temporary(t), 'Example with spaces.desktop');
  fs.writeFileSync(app, entry('Example'));
  const calls = [];
  const launch = async (file, args) => calls.push([file, ...args]);
  assert.equal(await linux.launchApplication(app, launch), true);
  assert.deepEqual(calls, [['gio', 'launch', app]]);
  fs.writeFileSync(app, entry('Example', 'Hidden=true'));
  assert.equal(await linux.launchApplication(app, launch), false);
  assert.equal(calls.length, 1);
});

test('apps started through GIO get neither Cortana\'s pipes nor the C locale', { skip: process.platform !== 'linux' }, async t => {
  const folder = temporary(t);
  const app = path.join(folder, 'example.desktop');
  fs.writeFileSync(app, entry('Example'));
  // A stand-in for gio that leaves a long-running app behind, as GIO does for Exec entries.
  fs.writeFileSync(path.join(folder, 'gio'), `#!/bin/sh\nsleep 30 &\necho $! > "${folder}/pid"\necho LC_ALL="$LC_ALL" > "${folder}/env"\n`, { mode: 0o755 });
  const saved = { PATH: process.env.PATH, LC_ALL: process.env.LC_ALL };
  process.env.PATH = folder + path.delimiter + process.env.PATH;
  process.env.LC_ALL = 'de_DE.UTF-8';
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : process.env[key] = value;
    try { process.kill(Number(fs.readFileSync(path.join(folder, 'pid'), 'utf8'))); } catch {}
  });
  const started = Date.now();
  assert.equal(await linux.launchApplication(app), true);
  assert.ok(Date.now() - started < 2000);
  const pid = fs.readFileSync(path.join(folder, 'pid'), 'utf8').trim();
  for (const fd of [1, 2]) assert.equal(fs.readlinkSync(`/proc/${pid}/fd/${fd}`), '/dev/null');
  assert.match(fs.readFileSync(path.join(folder, 'env'), 'utf8'), /^LC_ALL=de_DE\.UTF-8$/m);
  fs.writeFileSync(path.join(folder, 'gio'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  assert.equal(await linux.launchApplication(app), false);
});

test('hidden, terminal, link and incomplete entries are not offered as applications', () => {
  for (const extra of ['NoDisplay=true', 'Hidden=true', 'Terminal=true']) assert.equal(linux.parseDesktopEntry(entry('Tool', extra)), null);
  assert.equal(linux.parseDesktopEntry('[Desktop Entry]\nType=Link\nName=Site\nURL=https://example.com'), null);
  assert.equal(linux.parseDesktopEntry('[Desktop Action other]\nName=Other\nExec=other'), null);
});

test('application scan reads nested folders and lets the user folder override system entries', async t => {
  const root = temporary(t);
  const [user, system] = ['user', 'system'].map(name => path.join(root, name, 'applications'));
  fs.mkdirSync(path.join(system, 'kde'), { recursive: true });
  fs.mkdirSync(user, { recursive: true });
  fs.writeFileSync(path.join(system, 'editor.desktop'), entry('Editor'));
  fs.writeFileSync(path.join(system, 'kde', 'paint.desktop'), entry('Paint'));
  fs.writeFileSync(path.join(system, 'removed.desktop'), entry('Removed'));
  fs.writeFileSync(path.join(user, 'editor.desktop'), entry('My Editor'));
  fs.writeFileSync(path.join(user, 'removed.desktop'), entry('Removed', 'Hidden=true'));
  fs.writeFileSync(path.join(user, 'kde-paint.desktop'), entry('Paint', 'Hidden=true'));
  const applications = await linux.scanApplications([user, system, path.join(root, 'missing')]);
  assert.deepEqual([...applications], [['My Editor', path.join(user, 'editor.desktop')]]);
  assert.deepEqual(linux.applicationFolders({ XDG_DATA_HOME: '/h', XDG_DATA_DIRS: '/a:/b:/a' }), ['/h', '/a', '/b'].map(folder => path.join(folder, 'applications')));
});

test('application scan leaves out entries the current desktop hides', async t => {
  const folder = temporary(t);
  fs.writeFileSync(path.join(folder, 'plain.desktop'), entry('Plain'));
  fs.writeFileSync(path.join(folder, 'kde.desktop'), entry('KDE Only', 'OnlyShowIn=KDE;'));
  fs.writeFileSync(path.join(folder, 'gnome.desktop'), entry('GNOME Only', 'OnlyShowIn=X-Cinnamon;GNOME;'));
  fs.writeFileSync(path.join(folder, 'not-gnome.desktop'), entry('Not GNOME', 'NotShowIn=GNOME;'));
  const names = async desktops => [...(await linux.scanApplications([folder], desktops)).keys()].sort();
  assert.deepEqual(await names(['ubuntu', 'GNOME']), ['GNOME Only', 'Plain']);
  assert.deepEqual(await names(['KDE']), ['KDE Only', 'Not GNOME', 'Plain']);
  assert.deepEqual(await names([]), ['Not GNOME', 'Plain']);
  // Launching and the autostart check do not depend on the desktop.
  assert.deepEqual(linux.parseDesktopEntry(entry('KDE Only', 'OnlyShowIn=KDE;')), { name: 'KDE Only' });
});

test('only an AppImage this process runs from is used for autostart and relaunch', t => {
  const appDir = temporary(t);
  const image = '/home/test/Cortana.AppImage';
  const executable = path.join(fs.realpathSync(appDir), 'cortana-electron');
  assert.equal(linux.appImagePath({ APPIMAGE: image, APPDIR: appDir }, executable), image);
  // Inherited from another AppImage, for example a terminal inside an AppImage editor.
  assert.equal(linux.appImagePath({ APPIMAGE: image, APPDIR: appDir }, '/opt/Cortana Electron/cortana-electron'), undefined);
  assert.equal(linux.appImagePath({ APPIMAGE: image }, executable), undefined);
  assert.equal(linux.appImagePath({ APPIMAGE: 'Cortana.AppImage', APPDIR: appDir }, executable), undefined);
  assert.equal(linux.appImagePath({ APPIMAGE: image + '\n', APPDIR: appDir }, executable), undefined);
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

test('only known lock and power requests reach the system tools without a shell', async () => {
  const calls = [];
  const run = async (file, args) => calls.push([file, ...args]);
  const delay = async ms => calls.push(['delay', ms]);
  assert.equal(await linux.runSystemCommand('rundll32.exe user32.dll,LockWorkStation', run, delay), true);
  assert.equal(await linux.runSystemCommand('shutdown /l', run, delay), true);
  assert.equal(await linux.runSystemCommand('shutdown /s /t 10', run, delay), true);
  assert.equal(await linux.runSystemCommand('shutdown /r /t 10', run, delay), true);
  for (const command of ['echo hi', 'toString']) assert.equal(await linux.runSystemCommand(command, run, delay), false);
  assert.deepEqual(calls, [['loginctl', 'lock-session', 'auto'], ['loginctl', 'terminate-session', 'auto'],
    ['delay', 10000], ['systemctl', 'poweroff'], ['delay', 10000], ['systemctl', 'reboot']]);
});

function pactl(state) {
  const calls = [];
  return { calls, run: async (file, args) => {
    assert.equal(file, 'pactl');
    calls.push(args.join(' '));
    if (args[0] === 'set-sink-volume') state.volume = Number.parseInt(args[2], 10);
    if (args[0] === 'set-sink-mute') state.muted = args[2] === '1';
    if (args[0] === 'get-sink-volume') return `Volume: front-left: 26214 /  ${state.volume}% / -23.88 dB,   front-right: 26214 /  ${state.volume}% / -23.88 dB\n`;
    return `Mute: ${state.muted ? 'yes' : 'no'}\n`;
  } };
}

test('volume reads, sets, steps within 0 to 100 percent and mutes the default output', async () => {
  const state = { volume: 40, muted: false };
  const { run, calls } = pactl(state);
  assert.deepEqual(await linux.volume('state', undefined, run), { success: true, volume: 40, muted: false });
  assert.equal(calls.some(call => call.startsWith('set-')), false);
  assert.equal((await linux.volume('setvolume', 30, run)).volume, 30);
  state.volume = 98;
  assert.equal((await linux.volume('volup', undefined, run)).volume, 100);
  state.volume = 3;
  assert.equal((await linux.volume('voldown', undefined, run)).volume, 0);
  // Desktops can raise the output above 100 percent; a step never jumps back to 100.
  state.volume = 150;
  assert.equal((await linux.volume('volup', undefined, run)).volume, 150);
  assert.equal((await linux.volume('voldown', undefined, run)).volume, 145);
  assert.equal((await linux.volume('setvolume', 120, run)).volume, 100);
  assert.equal((await linux.volume('mute', undefined, run)).muted, true);
  assert.equal((await linux.volume('unmute', undefined, run)).muted, false);
});

test('missing or unreadable pactl reports a failure instead of a volume', async () => {
  assert.equal((await linux.volume('state', undefined, async () => { throw Object.assign(new Error('spawn pactl ENOENT'), { code: 'ENOENT' }); })).success, false);
  assert.equal((await linux.volume('volup', undefined, async () => 'No such entity')).success, false);
});

test('speech diagnostics list the default output and input', async () => {
  const run = async (_file, args) => args[0] === 'get-default-sink' ? 'speakers\n' : 'microphone\n';
  assert.deepEqual(await linux.audioDefaults(run), [{ flow: 'Render', role: 'Console', id: 'speakers', name: 'speakers' },
    { flow: 'Capture', role: 'Console', id: 'microphone', name: 'microphone' }]);
  assert.match((await linux.audioDefaults(async () => { throw new Error('ENOENT'); })).error, /could not be read/);
});

function sessionBus(players) {
  const calls = [];
  return { calls, run: async (file, args) => {
    assert.equal(file, 'dbus-send');
    const destination = args.find(arg => arg.startsWith('--dest=')).slice(7);
    if (destination === 'org.freedesktop.DBus') return ['org.freedesktop.Notifications', ...Object.keys(players)].map(name => `      string "${name}"`).join('\n');
    if (args.includes('string:PlaybackStatus')) {
      if (!players[destination]) throw new Error('No reply');
      return `   variant       string "${players[destination]}"\n`;
    }
    calls.push(destination + ' ' + args.at(-1).split('.').pop());
    return '';
  } };
}

test('media requests reach the playing MPRIS player through the shared media controller', async () => {
  const { run, calls } = sessionBus({ 'org.mpris.MediaPlayer2.quiet': 'Paused', 'org.mpris.MediaPlayer2.broken': '', 'org.mpris.MediaPlayer2.music.instance7': 'Playing' });
  const media = createMedia({ getManager: () => linux.mediaManager(run), volume: (action, level) => linux.volume(action, level, pactl({ volume: 40, muted: false }).run) });
  assert.deepEqual(await media.control('play'), { success: true, already: true });
  assert.deepEqual(await media.control('pause'), { success: true });
  assert.deepEqual(await media.control('next'), { success: true });
  assert.deepEqual(calls, ['org.mpris.MediaPlayer2.music.instance7 Pause', 'org.mpris.MediaPlayer2.music.instance7 Next']);
  assert.deepEqual(await media.state(), { success: true, volume: 40, muted: false, player: 'music', playbackStatus: 4 });
});

test('media requests without a player explain that nothing is open', async () => {
  const media = createMedia({ getManager: () => linux.mediaManager(sessionBus({}).run), volume: async () => ({ success: true }) });
  assert.match((await media.control('pause')).error, /No controllable media/);
  const unavailable = createMedia({ getManager: () => linux.mediaManager(async () => { throw new Error('spawn dbus-send ENOENT'); }), volume: async () => ({ success: true }) });
  const failure = await unavailable.control('play');
  assert.equal(failure.success, false);
  assert.doesNotMatch(failure.error, /Windows/);
});

test('startup uses an autostart entry and respects one disabled in desktop settings', async t => {
  const file = path.join(temporary(t), 'autostart', 'cortana-electron.desktop');
  const create = () => createStartup({ isPackaged: true, ...linux.loginItems('cortana', file) },
    { platform: 'linux', name: 'cortana', executable: '/opt/Cortana Electron/cortana-electron' });
  assert.equal(create().status().state, 'unregistered');
  assert.equal((await create().change(true, async () => ({ success: true }))).state, 'enabled');
  const written = fs.readFileSync(file, 'utf8');
  assert.match(written, /^Exec="\/opt\/Cortana Electron\/cortana-electron" --hidden$/m);
  assert.match(written, /^TryExec=\/opt\/Cortana Electron\/cortana-electron$/m);
  assert.match(written, /^Icon=cortana-electron$/m);
  assert.deepEqual(linux.parseDesktopEntry(written), { name: 'Cortana Electron' });

  fs.appendFileSync(file, 'Hidden=true\n');
  assert.equal(create().reconcile(true).state, 'disabled');
  assert.equal(fs.readFileSync(file, 'utf8').includes('Hidden=true'), true);

  // A failed preference save puts the disabled entry back rather than leaving it enabled.
  const failed = await create().change(true, async () => ({ success: false }));
  assert.equal(failed.state, 'disabled');
  assert.equal((await create().change(true, async () => ({ success: true }))).enabled, true);
  assert.equal(create().set(false).state, 'unregistered');
  assert.equal(fs.existsSync(file), false);
});

test('development runs never write an autostart entry', async t => {
  const file = path.join(temporary(t), 'autostart', 'cortana-electron.desktop');
  const startup = createStartup({ isPackaged: false, ...linux.loginItems('cortana', file) }, { platform: 'linux', name: 'cortana' });
  assert.equal((await startup.change(true, () => assert.fail('Unexpected save'))).supported, false);
  assert.equal(fs.existsSync(file), false);
});

test('launching an installed build retargets an old portable startup entry and keeps its enabled state', t => {
  const folder = temporary(t);
  const executable = '/opt/Cortana Electron/cortana-electron';
  // A null preference comes from settings that could not be read.
  for (const [enabled, preference] of [[true, true], [false, true], [true, null], [false, null]]) {
    const file = path.join(folder, enabled + '-' + preference + '.desktop');
    fs.writeFileSync(file, '[Desktop Entry]\nName=Cortana Electron\nExec="/home/test/Old.AppImage" --hidden\n' +
      (enabled ? '' : 'X-GNOME-Autostart-enabled=false\n'));
    const startup = createStartup({ isPackaged: true, ...linux.loginItems('cortana', file) },
      { platform: 'linux', name: 'cortana', executable });
    assert.equal(startup.status().targetChanged, true);
    assert.equal(startup.reconcile(preference).enabled, enabled);
    assert.equal(startup.status().targetChanged, undefined);
    const written = fs.readFileSync(file, 'utf8');
    assert.match(written, /^TryExec=\/opt\/Cortana Electron\/cortana-electron$/m);
    assert.match(written, /^Exec="\/opt\/Cortana Electron\/cortana-electron" --hidden$/m);
    assert.equal(written.includes('Hidden=true'), !enabled);
  }
});

test('parseX11WorkArea handles single-desktop, multi-desktop, missing desktop, and malformed outputs', () => {
  assert.deepEqual(linux.parseX11WorkArea('_NET_WORKAREA = 0, 0, 1280, 754\n_NET_CURRENT_DESKTOP = 0\n'),
    { x: 0, y: 0, width: 1280, height: 754 });
  assert.deepEqual(linux.parseX11WorkArea('_NET_WORKAREA = 0, 0, 1280, 754, 0, 32, 1280, 722\n_NET_CURRENT_DESKTOP = 1\n'),
    { x: 0, y: 32, width: 1280, height: 722 });
  assert.deepEqual(linux.parseX11WorkArea('_NET_WORKAREA(CARDINAL) = 0, 0, 4480, 1406\n_NET_CURRENT_DESKTOP:  not found.\n'),
    { x: 0, y: 0, width: 4480, height: 1406 });
  for (const bad of ['', '_NET_WORKAREA: not found.', '_NET_WORKAREA = 0, 0, 0, 100', '_NET_WORKAREA = 0, 0, bad, 100']) {
    assert.equal(linux.parseX11WorkArea(bad), null);
  }
});

test('effectiveWorkArea clips unclipped X11 displays against _NET_WORKAREA and preserves existing insets', () => {
  const alreadyInset = { bounds: { x: 0, y: 0, width: 1280, height: 800 }, workArea: { x: 0, y: 0, width: 1280, height: 754 }, scaleFactor: 1 };
  assert.deepEqual(linux.effectiveWorkArea(alreadyInset, { backend: 'x11', readRootProperties: () => assert.fail('Unexpected xprop call') }),
    alreadyInset.workArea);

  const wayland = { bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, workArea: { x: 1920, y: 0, width: 2560, height: 1440 }, scaleFactor: 1 };
  assert.deepEqual(linux.effectiveWorkArea(wayland, { backend: 'wayland', displayEnv: ':0', readRootProperties: () => assert.fail('Unexpected xprop call') }),
    wayland.workArea);
  assert.deepEqual(linux.effectiveWorkArea(wayland, { backend: '', displayEnv: '', readRootProperties: () => assert.fail('Unexpected xprop call') }),
    wayland.workArea);

  const mixedPrimary = { bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, workArea: { x: 1920, y: 0, width: 2560, height: 1440 }, scaleFactor: 1 };
  assert.deepEqual(linux.effectiveWorkArea(mixedPrimary, { backend: 'x11', isPrimary: true, displayEnv: ':0', readRootProperties: () => '_NET_WORKAREA = 0, 0, 4480, 1406\n' }),
    { x: 1920, y: 0, width: 2560, height: 1406 });

  const secondary = { bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, workArea: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 };
  assert.deepEqual(linux.effectiveWorkArea(secondary, { backend: 'x11', isPrimary: false, displayEnv: ':0', readRootProperties: () => assert.fail('Unexpected xprop call') }),
    secondary.workArea);

  const topLeftPanels = { bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 };
  assert.deepEqual(linux.effectiveWorkArea(topLeftPanels, { backend: 'x11', isPrimary: true, displayEnv: ':0', readRootProperties: () => '_NET_WORKAREA = 48, 32, 1872, 1048\n' }),
    { x: 48, y: 32, width: 1872, height: 1048 });

  const fractional = { bounds: { x: 0, y: 0, width: 1536, height: 864 }, workArea: { x: 0, y: 0, width: 1536, height: 864 }, scaleFactor: 1.25 };
  assert.deepEqual(linux.effectiveWorkArea(fractional, { backend: 'x11', isPrimary: true, displayEnv: ':0', readRootProperties: () => '_NET_WORKAREA = 0, 0, 1920, 1039\n' }),
    { x: 0, y: 0, width: 1536, height: 831 });

  assert.deepEqual(linux.effectiveWorkArea(mixedPrimary, { backend: 'x11', isPrimary: true, displayEnv: ':0', readRootProperties: () => { throw new Error('ENOENT'); } }),
    mixedPrimary.workArea);
});

test('classicDisplay uses primary display on Wayland to avoid stale XWayland cursor coordinates', () => {
  const primary = { id: 1 };
  const secondary = { id: 2 };
  const screenWayland = {
    getPrimaryDisplay: () => primary,
    getCursorScreenPoint: () => assert.fail('Unexpected getCursorScreenPoint call'),
    getDisplayNearestPoint: () => assert.fail('Unexpected getDisplayNearestPoint call'),
  };
  assert.equal(linux.classicDisplay(screenWayland, { WAYLAND_DISPLAY: 'wayland-0' }), primary);

  const screenX11 = {
    getPrimaryDisplay: () => primary,
    getCursorScreenPoint: () => ({ x: 10, y: 20 }),
    getDisplayNearestPoint: point => (point.x === 10 && point.y === 20 ? secondary : primary),
  };
  assert.equal(linux.classicDisplay(screenX11, {}), secondary);
});
