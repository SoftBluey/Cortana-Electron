const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSettingsSaver } = require('../lib/preferences');
const { releaseInfo } = require('../lib/release');
const { formatShortcut, parseShortcut, captureShortcut } = require('../lib/shortcuts');
const { createStartup } = require('../lib/startup');

test('failed settings writes leave committed data intact and later patches retain unrelated preferences', async () => {
  let current = { rate: 1, preferredVoice: 'Microsoft Eva Mobile', unknown: 'keep' };
  let fail = true;
  const saved = [];
  const save = createSettingsSaver({ read: () => current, commit: value => { current = value; },
    write: async value => { if (fail) { fail = false; throw Error('Permission denied'); } saved.push(value); } });
  assert.equal((await save({ rate: 1.2 })).success, false);
  assert.equal(current.rate, 1);
  await Promise.all([save({ rate: 1.3 }), save({ pitch: 1.4 })]);
  assert.deepEqual(current, { rate: 1.3, preferredVoice: 'Microsoft Eva Mobile', unknown: 'keep', pitch: 1.4 });
  assert.equal(saved.length, 2);
});

test('unreadable settings cannot overwrite the original file', async () => {
  const save = createSettingsSaver({ writable: () => false, read: () => ({}),
    write: () => assert.fail('Unexpected write'), commit: () => assert.fail('Unexpected commit') });
  assert.equal((await save({ rate: 1 })).success, false);
});

test('update comparison handles equal, older and newer versions and requires the exact stable release page', () => {
  const release = tag => ({ tag_name: tag, html_url: 'https://github.com/SoftBluey/Cortana-Electron/releases/tag/' + tag });
  assert.equal(releaseInfo(release('v8.0.0'), '8.0.0').available, false);
  assert.equal(releaseInfo(release('v7.2.1'), '8.0.0').available, false);
  assert.equal(releaseInfo(release('v8.10.0'), '8.2.0').available, true);
  for (const value of [{ ...release('v9.0.0'), prerelease: true }, { ...release('v9.0.0'), draft: true },
    release('v9.0.0-beta'), { ...release('v9.0.0'), html_url: 'https://example.com/download' }, {}]) {
    assert.throws(() => releaseInfo(value, '8.0.0'));
  }
});

test('cross-platform release assets leave update notifications on the stable release page', () => {
  const html_url = 'https://github.com/SoftBluey/Cortana-Electron/releases/tag/v8.4.0';
  const assets = [
    'Cortana-Electron-8.4.0.AppImage', 'cortana-electron_8.4.0_amd64.deb',
    'cortana-electron-8.4.0.x86_64.rpm', 'Cortana-Electron-Setup-8.4.0.exe', 'SHA256SUMS.txt',
  ].map(name => ({ name, browser_download_url: html_url.replace('/tag/', '/download/') + '/' + name }));
  assert.deepEqual(releaseInfo({ tag_name: 'v8.4.0', html_url, assets }, '8.3.0'), {
    available: true, currentVersion: '8.3.0', remoteVersion: '8.4.0', releaseUrl: html_url,
  });
});

test('Windows shortcut names round-trip while existing Electron accelerators remain compatible', () => {
  assert.equal(formatShortcut('CommandOrControl+Shift+C'), 'Ctrl+Shift+C');
  assert.equal(parseShortcut(' ctrl + shift + C '), 'Control+Shift+C');
  assert.equal(parseShortcut('Windows+Enter'), 'Super+Return');
  assert.equal(parseShortcut('CommandOrControl+Shift+C'), 'CommandOrControl+Shift+C');
  assert.equal(parseShortcut(''), '');
});

test('shortcut recording translates key events and ignores incomplete chords', () => {
  assert.equal(captureShortcut({ key: 'C', ctrlKey: true, shiftKey: true }), 'Control+Shift+C');
  assert.equal(captureShortcut({ key: 'Enter', altKey: true }), 'Alt+Return');
  assert.equal(captureShortcut({ key: 'ArrowRight', metaKey: true }), 'Super+Right');
  assert.equal(captureShortcut({ key: 'F12' }), 'F12');
  assert.equal(captureShortcut({ key: '!', code: 'Digit1', keyCode: 49, ctrlKey: true, shiftKey: true }), 'Control+Shift+1');
  assert.equal(captureShortcut({ key: '&', code: 'Digit1', keyCode: 49, ctrlKey: true }), 'Control+1');
  assert.equal(captureShortcut({ key: 'a', code: 'KeyQ', keyCode: 65, ctrlKey: true }), 'Control+A');
  assert.equal(captureShortcut({ key: 'ф', code: 'KeyA', keyCode: 65, ctrlKey: true }), 'Control+A');
  assert.equal(captureShortcut({ key: ',', code: 'KeyM', keyCode: 188, ctrlKey: true }), '');
  assert.equal(captureShortcut({ key: ';', code: 'KeyZ', keyCode: 186, ctrlKey: true }), '');
  // Keys whose virtual key is not a letter or digit (Hungarian ö, BÉPO é) must not record the US-position key.
  assert.equal(captureShortcut({ key: 'ö', code: 'Digit0', keyCode: 192, ctrlKey: true }), '');
  assert.equal(captureShortcut({ key: 'é', code: 'KeyW', keyCode: 222, ctrlKey: true }), '');
  assert.equal(captureShortcut({ key: '+', code: 'Equal', keyCode: 187, ctrlKey: true, shiftKey: true }), 'Control+Shift+Plus');
  // Swiss Shift+1 and Czech 1 type "+"; Plus would register the OEM plus key instead of the 1 key.
  assert.equal(captureShortcut({ key: '+', code: 'Digit1', keyCode: 49, ctrlKey: true, shiftKey: true }), 'Control+Shift+1');
  assert.equal(captureShortcut({ key: '+', code: 'NumpadAdd', keyCode: 107, ctrlKey: true }), 'Control+Plus');
  for (const event of [{ key: 'c' }, { key: 'Shift', ctrlKey: true }, { key: 'C', ctrlKey: true, repeat: true },
    { key: 'e', ctrlKey: true, isComposing: true }, { key: 'e', ctrlKey: true, altKey: true, getModifierState: () => true }]) {
    assert.equal(captureShortcut(event), '');
  }
});

test('startup uses Cortana own current-user entry and detects silent Windows rejection', () => {
  const app = { isPackaged: true, setLoginItemSettings() {},
    getLoginItemSettings: () => ({ openAtLogin: false, executableWillLaunchAtLogin: true,
      launchItems: [{ name: 'another-entry', scope: 'user', enabled: true },
        { name: 'com.blueysoft.cortana-electron', scope: 'machine', enabled: true },
        { name: 'com.blueysoft.cortana-electron', scope: 'user', enabled: false }] }) };
  const startup = createStartup(app, { platform: 'win32', executable: 'C:\\Program Files\\Cortana Electron.exe', store: false });
  assert.equal(startup.status().registered, true);
  assert.equal(startup.status().enabled, false);
  assert.match(startup.set(true).error, /Windows did not change/);
});

test('Windows console tools open through the shell, GUI tools through a detached spawn', async () => {
  const source = require('node:fs').readFileSync(require.resolve('../main.js'), 'utf8');
  const handler = source.slice(source.indexOf('ipcMain.on("run-special-command"'), source.indexOf('const showDialogOperations'));
  const EventEmitter = require('node:events');
  const spawned = [], opened = [];
  let run, openError = '';
  require('node:vm').runInNewContext(handler, {
    ipcMain: { on: (_name, fn) => { run = fn; } }, localize: require('../lib/i18n').localize, isLinux: false, MS_SETTINGS_URI_WHITELIST: new Set(), console: { warn() {}, error() {} },
    path: require('node:path').win32, process: { env: { SystemRoot: 'C:\\Windows' } },
    shell: { openPath: async (target) => { opened.push(target); return openError; } },
    spawn: (command, args, options) => { const child = new EventEmitter(); child.unref = () => { child.unrefed = true; }; spawned.push({ command, args, options, child }); return child; },
  });
  const failed = [];
  const event = { sender: { isDestroyed: () => false, send: (...args) => failed.push(args) } };
  run(event, 'cmd'); run(event, 'PowerShell -c calc'); run(event, 'notepad'); run(event, 'format c:');
  await new Promise(setImmediate);
  // A detached spawn would start a console tool with DETACHED_PROCESS and no console window.
  assert.deepEqual(opened, ['C:\\Windows\\System32\\cmd.exe', 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe']);
  assert.deepEqual(spawned.map(item => item.command), ['notepad']);
  const [{ args, options, child }] = spawned;
  assert.equal(args.length, 0);
  assert.deepEqual({ ...options }, { windowsHide: false, detached: true, stdio: 'ignore', shell: false });
  child.emit('spawn'); assert.equal(child.unrefed, true);
  assert.equal(failed.length, 0);
  child.emit('error', new Error('missing'));
  openError = 'not found'; run(event, 'cmd'); await new Promise(setImmediate);
  assert.equal(JSON.stringify(failed), JSON.stringify([['command-failed', { command: 'open-application' }], ['command-failed', { command: 'open-application' }]]));
});

test('copy speech diagnostics uses main-process clipboard IPC instead of preload clipboard', () => {
  const fs = require('node:fs');
  const preload = fs.readFileSync(require.resolve('../preload.js'), 'utf8');
  const main = fs.readFileSync(require.resolve('../main.js'), 'utf8');
  assert.doesNotMatch(preload, /require\(['"]electron['"]\)/s.test(preload) ? /const\s*\{[^}]*\bclipboard\b[^}]*\}\s*=\s*require\(['"]electron['"]\)/ : /$^/);
  assert.match(preload, /api\.copySpeechDiagnostics\s*=\s*\(\)\s*=>\s*ipcRenderer\.invoke\(['"]copy-speech-diagnostics['"]\)/);
  const handler = main.slice(main.indexOf("ipcMain.handle('copy-speech-diagnostics'"), main.indexOf("ipcMain.handle('headset-rfcomm-setup'"));
  assert.match(handler, /trustedSender\(event\)/);
  assert.match(handler, /clipboard\.writeText\(/);
});
