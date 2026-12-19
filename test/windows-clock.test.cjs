const { test } = require('node:test');
const assert = require('node:assert/strict');
const { windowsClock, creationArgs } = require('../lib/windows-clock');

test('only next-occurrence alarms at minute precision go to Clock', () => {
  const now = new Date(2026, 4, 8, 20, 30);
  const args = (day, hour, second = 0) => creationArgs({
    kind: 'alarm', at: new Date(2026, 4, day, hour, 1, second).getTime(),
  }, now);
  assert.equal(args(9, 7)[3], '07:01');
  assert.equal(args(8, 23)[3], '23:01');
  assert.equal(args(9, 23), 'local');
  assert.equal(args(8, 23, 12), 'local');
  assert.equal(args(8, 7), 'failed');
});

test('timer labels are data and invalid Clock requests never run a script', async () => {
  const label = 'Thé "test" & $x';
  const args = creationArgs({ kind: 'timer', ms: 3723000, label });
  assert.equal(args[3], '01:02:03');
  assert.equal(Buffer.from(args.at(-1), 'base64').toString(), label);
  const clock = windowsClock('.', assert.fail, 'win32');
  for (const ms of [-1, Infinity, 0, '30000']) assert.equal(await clock.create({ kind: 'timer', ms }), 'failed');
  assert.equal(await clock.create({ kind: 'timer', ms: 86400000 }), 'local');
  assert.equal(await clock.dismiss('other'), 'failed');
  assert.equal(await windowsClock('.', assert.fail, 'linux').create({ kind: 'timer', ms: 5000 }), 'local');
});

test('Clock serializes saves and distinguishes missing package from uncertain result', async () => {
  let finish;
  const clock = windowsClock('.', (_exe, _args, _opts, cb) => { finish = cb; }, 'win32');
  const timer = { kind: 'timer', ms: 5000 };
  const pending = clock.create(timer);
  assert.equal(await clock.create(timer), 'busy');
  finish(null, 'missing\r\n');
  assert.equal(await pending, 'missing');
  const retry = clock.create(timer);
  finish(Error('timeout'), 'missing');
  assert.equal(await retry, 'failed');
});
