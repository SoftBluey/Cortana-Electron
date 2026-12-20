const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { rfcommDropIn, hasRfcommConfig, applyRfcommSetup, restoreBluetoothStereo } = require('../lib/linux');

test('RFCOMM uses an absolute XDG config directory and falls back for empty or relative paths', () => {
  const home = path.resolve('home');
  const config = path.resolve('custom');
  const suffix = path.join('wireplumber', 'wireplumber.conf.d', '51-cortana-rfcomm.conf');
  assert.equal(rfcommDropIn(config, home), path.join(config, suffix));
  for (const value of ['', 'relative']) {
    assert.equal(rfcommDropIn(value, home), path.join(home, '.config', suffix));
  }
});

async function temporaryDropIn(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-rfcomm-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return rfcommDropIn(root);
}

test('a failed restart removes the new drop-in before recovery and never enables RFCOMM', async t => {
  const file = await temporaryDropIn(t);
  let restarts = 0;
  const result = await applyRfcommSetup(file, async () => {
    if (++restarts === 1) {
      assert.match(await fs.readFile(file, 'utf8'), /a2dp_sink/);
      return 'restart failed';
    }
    await assert.rejects(fs.stat(file), { code: 'ENOENT' });
    return '';
  }, () => assert.fail('unexpected save'));
  assert.deepEqual(result, { success: false, error: 'restart failed' });
  assert.equal(restarts, 2);
});

test('failed reapply restores the prior file even when recovery fails', async t => {
  const file = await temporaryDropIn(t);
  await applyRfcommSetup(file, async () => '', async () => ({ success: true }));
  const prior = await fs.readFile(file, 'utf8');
  let calls = 0;
  const result = await applyRfcommSetup(file, async () => ++calls === 1 ? 'first failure' : 'second failure',
    () => assert.fail('unexpected save'));
  assert.equal(result.success, false);
  assert.match(result.error, /first failure.*second failure/);
  assert.equal(await fs.readFile(file, 'utf8'), prior);
});

test('setup and undo leave custom WirePlumber configuration alone', async t => {
  const file = await temporaryDropIn(t);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, 'custom');
  await assert.rejects(hasRfcommConfig(file), /different configuration/);
  await assert.rejects(applyRfcommSetup(file, assert.fail, assert.fail), /different configuration/);
  assert.equal(await fs.readFile(file, 'utf8'), 'custom');
});

test('failed settings save rolls back the configuration and reloads WirePlumber', async t => {
  const file = await temporaryDropIn(t);
  let calls = 0;
  const result = await applyRfcommSetup(file, async () => { calls++; return ''; },
    async () => ({ success: false, error: 'save failed' }));
  assert.equal(result.error, 'save failed');
  assert.equal(calls, 2);
  await assert.rejects(fs.stat(file), { code: 'ENOENT' });
});

test('Undo visibility follows the drop-in and no stereo targets produce a neutral message', async t => {
  const file = await temporaryDropIn(t);
  const source = await fs.readFile(path.join(__dirname, '..', 'renderer.js'), 'utf8');
  const main = await fs.readFile(path.join(__dirname, '..', 'main.js'), 'utf8');
  const button = { hidden: false };
  let handler;
  vm.runInNewContext(main.slice(main.indexOf("ipcMain.handle('headset-rfcomm-setup'"), main.indexOf("ipcMain.handle('open-local-folder'")), {
    ipcMain: { handle: (_, callback) => { handler = callback; } },
    isLinux: true, fs, trustedSender: e => !e.foreign, localize: text => text, linux: { rfcommDropIn: () => file, hasRfcommConfig },
  });
  const context = vm.createContext({
    isLinux: true, localize: text => text,
    document: { getElementById: () => button },
    ipcRenderer: { invoke: async (channel, action) => {
      assert.equal(channel, 'headset-rfcomm-setup');
      assert.equal(action, 'linux-status');
      return handler({}, action);
    } },
  });
  vm.runInContext(source.slice(source.indexOf('async function refreshRfcommUndo()'), source.indexOf('async function showSettingsUI()')), context);
  assert.equal((await handler({ foreign: true }, 'linux-apply')).success, false);
  await context.refreshRfcommUndo();
  assert.equal(button.hidden, true);
  const result = await applyRfcommSetup(file, async () => '', async patch => {
    assert.deepEqual(patch, { headsetAssistantButton: true, headsetRfcommHfp: true });
    return { success: true };
  });
  assert.equal(result.rfcommEnabled, true);
  await context.refreshRfcommUndo();
  assert.equal(button.hidden, false);
  await fs.rm(file);
  await context.refreshRfcommUndo();
  assert.equal(button.hidden, true);
  const stereo = await restoreBluetoothStereo(new Map(), () => assert.fail('unexpected profile probe'));
  assert.equal(stereo, null);
  assert.equal(context.rfcommUndoMessage(stereo), 'Setup undone.');
  assert.match(context.rfcommUndoMessage(false), /reconnect/);
  assert.match(context.rfcommUndoMessage(true), /available/);
});
