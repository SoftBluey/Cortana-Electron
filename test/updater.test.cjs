const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUpdater, fetchLatestRelease } = require('../lib/updater');
const { openReleasePage } = require('../lib/linux');

const url = 'https://github.com/SoftBluey/Cortana-Electron/releases/tag/v9.1.0';
const result = { available: true, currentVersion: '9.0.0', remoteVersion: '9.1.0', releaseUrl: url };

test('checks coalesce, back off after failure, catch up on resume and cancel on quit', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000000 });
  let calls = 0;
  const events = [];
  const updater = createUpdater('9.0.0', status => events.push(status), async () => {
    calls++;
    if (calls === 2 || calls === 3) throw Error('Offline');
    return { result };
  });
  updater.start();
  assert.equal(updater.check(), updater.check());
  await updater.check();
  assert.equal(updater.releaseUrl, url);
  t.mock.timers.tick(5001);
  assert.equal(calls, 1);
  t.mock.timers.setTime(Date.now() + 7 * 3600000);
  updater.resume();
  t.mock.timers.tick(1000);
  assert.equal(calls, 2);
  await updater.check();
  assert.equal(updater.releaseUrl, null);
  assert.equal(updater.status.retryAt - Date.now(), 300000);
  t.mock.timers.tick(300000);
  assert.equal(calls, 3);
  await updater.check();
  assert.equal(updater.status.retryAt - Date.now(), 600000);
  t.mock.timers.tick(600000);
  assert.equal(calls, 4);
  await updater.check();
  assert.equal(updater.releaseUrl, url);
  updater.stop();
  t.mock.timers.tick(7 * 3600000);
  assert.equal(calls, 4);
  assert.equal(events.length, 4);
});

test('GitHub cache hits require a previously verified release and rate limits delay manual retries', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000000 });
  const seen = [];
  const client = { get(endpoint, { headers }, callback) {
    seen.push(headers['If-None-Match']);
    const req = new EventEmitter();
    req.setTimeout = () => {};
    queueMicrotask(() => {
      const statusCode = [304, 200, 304, 429, 200][seen.length - 1];
      const res = Object.assign(new EventEmitter(), { statusCode, resume() {}, setEncoding() {},
        headers: { etag: '"a"', 'retry-after': '600' } });
      callback(res);
      if (statusCode === 200) {
        res.emit('data', JSON.stringify({ tag_name: 'v9.1.0', html_url: url }));
        res.emit('end');
      }
    });
    return req;
  } };
  const updater = createUpdater('9.0.0', () => {}, (v, cache) => fetchLatestRelease(v, cache, client));
  assert.equal((await updater.check()).available, false);
  assert.equal((await updater.check()).releaseUrl, url);
  assert.equal((await updater.check()).releaseUrl, url);
  assert.equal((await updater.check()).available, false);
  assert.equal((await updater.check()).available, false);
  assert.deepEqual(seen, [undefined, undefined, '"a"', '"a"']);
  t.mock.timers.tick(600000);
  assert.equal((await updater.check()).releaseUrl, url);
  assert.equal(seen[4], undefined);
  updater.stop();
});

test('Linux waits for GIO and only falls back to Electron when the handoff fails', async () => {
  const opened = [];
  const shell = { openExternal: value => opened.push(value) };
  await openReleasePage(url, shell, async (file, args) => {
    assert.deepEqual([file, ...args], ['gio', 'open', url]);
  });
  assert.deepEqual(opened, []);
  const fail = async () => { throw Error('No browser'); };
  await openReleasePage(url, shell, fail);
  assert.deepEqual(opened, [url]);
  await assert.rejects(openReleasePage(url, { openExternal: fail }, fail), /No browser/);
});
