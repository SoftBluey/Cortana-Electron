const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { applicationIcons, windowsIcon, linuxIcon } = require('../lib/application-icons');

test('app icons accept indexed names only and share pending lookups until the next scan', async () => {
  const apps = new Map([['Editor', 'editor.lnk']]);
  let requests = 0;
  const icons = applicationIcons(async file => {
    requests++;
    assert.equal(file, 'editor.lnk');
    if (requests > 1) throw Error('Missing shortcut');
    return 'image';
  });
  assert.equal(await icons.get(apps, 'editor.lnk'), null);
  assert.equal(await icons.get(apps, ['Editor']), null);
  const pending = icons.get(apps, 'Editor');
  assert.equal(icons.get(apps, 'Editor'), pending);
  assert.equal(await pending, 'image');
  assert.equal(requests, 1);
  icons.prune(new Set(['editor.lnk']));
  assert.equal(await icons.get(apps, 'Editor'), 'image');
  assert.equal(requests, 1);
  icons.prune(new Set(['other.lnk']));
  assert.equal(await icons.get(apps, 'Editor'), null);
  assert.equal(requests, 2);
});

test('Windows resolves shortcut artwork before the executable and skips network paths', async () => {
  const calls = [];
  const shell = { readShortcutLink: () => ({ icon: 'C:\\missing.ico', target: 'C:\\App.exe' }) };
  const app = { async getFileIcon(file) {
    if (file.endsWith('missing.exe')) return { toDataURL: () => 'generic' };
    calls.push(file);
    if (file.endsWith('.ico')) throw Error('Missing');
    return { isEmpty: () => false, toDataURL: () => 'data:image/png;base64,ok' };
  } };
  const nativeImage = { createThumbnailFromPath: app.getFileIcon };
  assert.ok(await windowsIcon('Editor.lnk', { app, shell, nativeImage }));
  assert.equal(await windowsIcon('\\\\server\\remote.exe', { app, shell }), null);
  assert.deepEqual(calls, ['C:\\missing.ico', 'C:\\App.exe']);
});

test('Linux uses the main desktop icon, skips missing artwork and ignores relative paths', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-icons-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const folder = path.join(root, 'applications');
  const dir = path.join(root, 'icons/hicolor/scalable/apps');
  const file = path.join(folder, 'Editor.desktop');
  await fs.mkdir(dir, { recursive: true });
  await fs.mkdir(folder);
  await fs.writeFile(path.join(dir, 'Editor.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const lookup = async icon => {
    await fs.writeFile(file, '[Desktop Entry]\nIcon=' + icon + '\n[Desktop Action Other]\nIcon=Other');
    return linuxIcon(file, [folder]);
  };
  assert.match(await lookup('Editor'), /^data:image\/svg\+xml;base64,/);
  assert.equal(await lookup('Missing'), null);
  assert.equal(await lookup('../apps/Editor'), null);
});
