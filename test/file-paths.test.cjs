const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const bridge = fs.readFileSync(require.resolve('../lib/ui-bridge.js'), 'utf8');
const main = fs.readFileSync(require.resolve('../main.js'), 'utf8').replace(/\r\n/g, '\n');

test('renderer path helper treats Windows drive and UNC paths as absolute', () => {
  const path = vm.runInNewContext(bridge.match(/^const path = .*$/m)[0] + ';path');
  for (const value of ['C:\\Users\\me\\Music\\ding.mp3', 'c:/x/ding.mp3', '\\\\server\\share\\ding.mp3', '/home/me/ding.ogg']) {
    assert.equal(path.isAbsolute(value), true, value);
  }
  for (const value of ['notify.wav', 'sounds\\notify.wav', 'C:notify.wav']) assert.equal(path.isAbsolute(value), false, value);
  assert.equal(path.basename('C:\\Users\\me\\Music\\ding.mp3'), 'ding.mp3');
  assert.equal(path.basename(path.join('C:\\app\\assets', 'Idle.gif')), 'Idle.gif');
  assert.equal(path.join('C:\\app\\assets', 'notify.wav'), 'C:\\app\\assets/notify.wav');
});

function validator() {
  const pick = (start, end) => main.slice(main.indexOf(start), main.indexOf(end, main.indexOf(start)));
  const code = [pick('function hasControlChars(', '\n}\n') + '\n}', pick('function isSafeFallbackAppName(', 'const AI_REQUEST_TIMEOUT_MS'),
    pick('const MAX_CUSTOM_ACTIONS =', '// A single user-defined custom action.')].join('\n');
  return vm.runInNewContext(code + ';validateActionStep', { URL });
}

test('custom action paths accept real file names and URL schemes in any case', () => {
  const valid = validator();
  for (const step of [
    { type: 'play_sound', value: 'C:\\Users\\me\\Music\\Simon & Garfunkel\\Boxer.mp3' },
    { type: 'play_sound', value: '/home/me/Music/100% Hits/intro.ogg' },
    { type: 'open_app', value: '/home/me/Docs/R&D plan.odt' },
    { type: 'open_app', value: 'C:\\' + 'long folder\\'.repeat(30) + 'notes.txt' },
    { type: 'open_url', value: 'HTTPS://example.com' },
    { type: 'open_url', value: 'http://localhost:8080/' },
  ]) assert.equal(valid(step), true, step.value);
  for (const step of [
    { type: 'play_sound', value: 'a\nb.mp3' }, { type: 'open_app', value: 'a\0b.exe' }, { type: 'open_app', value: 'a'.repeat(4097) },
    { type: 'open_url', value: 'javascript:alert(1)' }, { type: 'open_url', value: 'file:///etc/passwd' }, { type: 'open_url', value: 'not a url' },
    { type: 'open_app', value: '   ' }, { type: 'play_sound', value: 'x.mp3', extra: 1 }, { type: 'unknown', value: 'x' },
  ]) assert.equal(valid(step), false, JSON.stringify(step));
});

test('the custom action form keeps file paths intact for saving', () => {
  const renderer = fs.readFileSync(require.resolve('../renderer.js'), 'utf8');
  const code = renderer.slice(renderer.indexOf('function sanitizeActionValue('), renderer.indexOf('function getCurrentActionsFromForm('));
  const sanitize = vm.runInNewContext(code + ';sanitizeActionValue', { URL });
  const valid = validator();
  for (const [type, value] of [['open_app', '/home/me/Docs/R&D plan.odt'], ['play_sound', 'C:\\Users\\me\\Music\\100% Hits\\intro.mp3'],
    ['open_app', 'C:\\' + 'long folder\\'.repeat(30) + 'notes.txt']]) {
    assert.equal(sanitize(type, ` ${value} `), value);
    assert.equal(valid({ type, value: sanitize(type, value) }), true, value);
  }
  assert.equal(sanitize('open_url', 'HTTPS://example.com'), 'https://example.com/');
  assert.equal(sanitize('open_url', 'javascript:alert(1)'), '');
});

test('a calendar file outlives a slow calendar app, is private and is removed at the next start', async t => {
  const { join } = require('node:path');
  const dir = fs.mkdtempSync(join(require('node:os').tmpdir(), 'cortana-calendar-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const timers = [];
  let handler, now = 1;
  const handlerCode = main.slice(main.indexOf('ipcMain.handle("create-calendar-event"'), main.indexOf('\n}\n', main.indexOf('ipcMain.handle("create-calendar-event"')));
  vm.runInNewContext(handlerCode, {
    ipcMain: { handle: (_name, fn) => { handler = fn; } }, localize: require('../lib/i18n').localize, escapeIcsText: text => text, Date: class extends Date { static now() { return now; } }, Number, console,
    path: require('node:path'), os: { tmpdir: () => dir },
    // Delete synchronously so a timer-scheduled unlink has finished before the file is checked.
    fs: { ...fs.promises, unlink: async file => fs.unlinkSync(file) },
    shell: { openPath: async () => '' }, setTimeout: (fn, ms) => timers.push({ fn, ms }),
  });
  const add = () => handler({}, { title: 'Dentist', dateTime: new Date(2026, 11, 14, 15).toISOString() });
  assert.equal((await add()).success, true);
  const icsPath = join(dir, 'cortana-event-1.ics');
  for (const timer of timers) await timer.fn();
  assert.equal(fs.existsSync(icsPath), true, 'the calendar app may not have read the file yet');
  if (process.platform !== 'win32') assert.equal(fs.statSync(icsPath).mode & 0o777, 0o600, 'other local users must not read the event');
  // A file planted at the next name (for example by another user in a shared /tmp) is never written into.
  now = 2;
  fs.writeFileSync(join(dir, 'cortana-event-2.ics'), 'planted');
  assert.equal((await add()).success, false);
  assert.equal(fs.readFileSync(join(dir, 'cortana-event-2.ics'), 'utf8'), 'planted');

  const cleanup = main.slice(main.indexOf('  // Clean up generated speech'), main.indexOf('  SETTINGS_FILE ='));
  const temp = new Set(['cortana-event-1.ics', 'cortana-tts-' + '0'.repeat(36) + '.wav', 'other-cortana-event-2.ics', 'cortana-event-3.ics', 'notes.ics']);
  vm.runInNewContext(cleanup, { path: require('node:path'), os: { tmpdir: () => '/t' }, fssync: {
    readdirSync: () => [...temp],
    unlinkSync: file => { if (file.endsWith('event-1.ics')) throw Object.assign(Error('busy'), { code: 'EPERM' }); temp.delete(require('node:path').basename(file)); },
  } });
  assert.deepEqual([...temp], ['cortana-event-1.ics', 'other-cortana-event-2.ics', 'notes.ics']);
});
