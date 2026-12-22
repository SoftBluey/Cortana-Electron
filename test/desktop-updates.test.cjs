const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { windowsInstaller, installUpdate } = require('../lib/windows-update');
const { searchFiles } = require('../lib/file-search');
const { route } = require('./helpers/command-route.cjs');
const { migrateFirstRunSettings } = require('../lib/preferences');

test('classic panel follows the measured desktop sizes and stays in the work area', () => {
  const { classicDefaultSize, clampClassicSize, classicWindowBounds } = require('../lib/classic-bounds');
  for (const [width, height, w, h] of [
    [800, 600, 368, 480], [1024, 768, 368, 668], [1152, 864, 368, 680], [1280, 720, 392, 620],
    [1366, 768, 392, 668], [1920, 1080, 392, 680], [320, 480, 320, 440],
  ]) {
    const area = { x: -width, y: 10, width, height: height - 40 };
    assert.deepEqual(classicDefaultSize({ bounds: { width, height }, workArea: area }), { width: w, height: h });
    assert.deepEqual(classicWindowBounds({ bounds: { width, height }, workArea: area }),
      { x: -width, y: area.y + area.height - h, width: w, height: h });
  }
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const bounds = { width: 1920, height: 1080 };
  // Never shrink below the default classic panel size.
  assert.deepEqual(classicWindowBounds({ bounds, workArea: area, customSize: { width: 200, height: 300 } }),
    { x: 0, y: 1040 - 680, width: 392, height: 680 });
  // Remember larger custom sizes while staying docked bottom-left.
  assert.deepEqual(classicWindowBounds({ bounds, workArea: area, customSize: { width: 640, height: 860 } }),
    { x: 0, y: 1040 - 860, width: 640, height: 860 });
  // Clamp oversized saved sizes proportionally to the display work area.
  assert.deepEqual(clampClassicSize({ bounds, workArea: area, customSize: { width: 3000, height: 2000 } }),
    { width: 960, height: 957, minWidth: 392, minHeight: 680, maxWidth: 960, maxHeight: 957 });
  // Larger displays get proportionally higher maximum limits.
  assert.deepEqual(clampClassicSize({ bounds: { width: 2560, height: 1440 }, workArea: { x: 0, y: 0, width: 2560, height: 1392 }, customSize: { width: 3000, height: 2000 } }),
    { width: 1280, height: 1281, minWidth: 392, minHeight: 680, maxWidth: 1280, maxHeight: 1281 });
});

test('media filters apply before the result cap and ignore folders with media extensions', async t => {
  const dir = await scratch(t);
  for (let i = 0; i < 14; i++) await fs.writeFile(path.join(dir, 'Trip' + i + '.txt'), '');
  await fs.mkdir(path.join(dir, 'Trip.mp3'));
  for (const [filter, name] of [['music', 'TripZ.flac'], ['video', 'TripZ.MP4'], ['photo', 'TripZ.jpeg']]) {
    await fs.writeFile(path.join(dir, name), '');
    const hits = await searchFiles('trip', [dir], undefined, filter);
    assert.deepEqual(hits.map(item => item.name), [name]);
  }
  const docs = await searchFiles('trip', [dir], undefined, 'file');
  assert.equal(docs.length, 10);
  assert.ok(docs.every(item => item.name.endsWith('.txt')));
});

const name = 'Cortana-Electron-Setup-9.2.0.exe';
const base = 'https://github.com/SoftBluey/Cortana-Electron/releases';
const data = Buffer.from('fixture only');
const asset = { name, state: 'uploaded', size: data.length, browser_download_url: base + '/download/v9.2.0/' + name,
  digest: 'sha256:' + createHash('sha256').update(data).digest('hex') };
const release = { tag_name: 'v9.2.0', html_url: base + '/tag/v9.2.0', assets: [asset] };
const installer = windowsInstaller(release, '9.1.0');

async function scratch(t) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-tests-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  return temp;
}

test('only the exact Windows Setup asset of a newer release is eligible', () => {
  assert.equal(installer.name, name);
  assert.equal(windowsInstaller(release, '9.2.0'), null);
  for (const patch of [{ name: 'other.exe' }, { size: 1e12 }, { digest: null }, { state: 'new' },
    { browser_download_url: 'https://example.com/' + name }]) {
    assert.equal(windowsInstaller({ ...release, assets: [{ ...asset, ...patch }] }, '9.1.0'), null);
  }
  assert.equal(windowsInstaller({ ...release, assets: [asset, asset] }, '9.1.0'), null);
});

test('download rejects a changed release, corrupt data, excessive bytes and off-site redirects before launch', async t => {
  const temp = await scratch(t);
  const launched = [];
  const launch = async file => { launched.push(file); return ''; };
  for (const value of [Buffer.alloc(data.length), 'short', 'too much data for the installer', data, null]) {
    const fetchFile = async () => value ? new Response(value) : Response.redirect('https://example.com/bad');
    await assert.rejects(installUpdate(installer, { temp, launch, fetchFile, current: () => value !== data }));
    assert.deepEqual(await fs.readdir(temp), []);
  }
  assert.deepEqual(launched, []);
  const fetchFile = async url => url === asset.browser_download_url ?
    Response.redirect('https://release-assets.githubusercontent.com/file') : new Response(data);
  await installUpdate(installer, { temp, launch, fetchFile, current: () => true });
  assert.equal(launched.length, 1);
  assert.equal(path.basename(launched[0]), name);
  assert.deepEqual(await fs.readFile(launched[0]), data);
});

test('known folders and nested matches are distinct from files and stale scans stop', async t => {
  const temp = await scratch(t);
  const root = path.join(temp, 'Recipes');
  await fs.mkdir(path.join(root, 'Baking', 'Bread'), { recursive: true });
  await fs.writeFile(path.join(root, 'bread.txt'), '');
  await fs.mkdir(path.join(root, '.private-bread'));
  const hits = await searchFiles('BREAD', [root, root]);
  assert.deepEqual(hits.map(entry => [entry.name, entry.folder]), [['Bread', true], ['bread.txt', false]]);
  assert.equal((await searchFiles('recipes', [root]))[0].path, root);
  assert.deepEqual(await searchFiles('bread', [root], () => false), []);
  assert.deepEqual(await searchFiles('missing', [path.join(root, 'missing')]), []);
});

test('completed or skipped 8.1 tours get only new steps until they finish', () => {
  const upgrade = migrateFirstRunSettings({ firstRunRelease: '8.1.0', firstRunComplete: true, heyCortana: false });
  assert.deepEqual(upgrade, { firstRunRelease: 'tour-v2-pending', firstRunComplete: false, heyCortana: false });
  assert.deepEqual(migrateFirstRunSettings(upgrade), upgrade);
});

test('all suggested questions route locally in every language', () => {
  for (const language of ['en', 'es', 'fr', 'nl', 'pl', 'de']) {
    const messages = require('../locales/' + language + '.json');
    for (const key of ['What can you do?', 'Tell me a joke', 'Who are you?', 'What song is playing?',
      'What time is it?', 'Show me my day', 'Drumroll please']) {
      assert.equal(route(messages[key], { language }).name, route(key).name, messages[key]);
    }
  }
  assert.equal(route('Quelles chansons passent en ce moment', { language: 'fr' }).name, 'now-playing');
  assert.equal(route('Jak i utwór teraz gra', { language: 'pl' }).name, 'now-playing');
  const item = route('remind me about banana bread in my recipes collection tomorrow at 5 pm');
  assert.equal(item.name, 'item-reminder');
  assert.deepEqual(item.args, { item: 'banana bread', collection: 'recipes', when: '2026-10-10T17:00' });
});
