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

test('Clock lists only valid names and rejects unsafe dismissal targets', async () => {
  const blocked = windowsClock('.', assert.fail, 'win32');
  for (const label of [null, '', ' ', 'a'.repeat(129), 'Tea\n', {}]) assert.equal(await blocked.dismiss('timer', label), 'failed');
  assert.equal(await blocked.dismiss('alarm', 'Tea'), 'failed');
  assert.deepEqual(await windowsClock('.', assert.fail, 'linux').ringingTimers(), []);
  let result = '["Tea [Cortana 0123abcd]","Timer (2)"]';
  const clock = windowsClock('.', (_, args, opts, cb) => {
    assert.equal(args.at(-1), '-ListTimers');
    cb(null, result);
  }, 'win32');
  assert.deepEqual(await clock.ringingTimers(), ['Tea', 'Timer (2)']);
  for (result of ['invalid', '{}', '["bad\\n"]', '[null]']) assert.equal(await clock.ringingTimers(), null);
});

test('only a confirmed dismissal of the exact owned timer can request cleanup, once', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 });
  const removals = [];
  const encode = name => Buffer.from(name).toString('base64');
  let name, reply;
  const clock = windowsClock('.', (_, args, opts, cb) => {
    if (args.includes('-RemoveFinished')) {
      removals.push(args);
      return cb(Error('card changed'), '');
    }
    if (args.includes('-TimerId')) {
      name = 'Tea [Cortana ' + args[args.indexOf('-TimerId') + 1] + ']';
      return cb(null, 'created:' + encode(name));
    }
    cb(null, reply);
  }, 'win32');
  assert.equal(await clock.create({ kind: 'timer', ms: 2000, label: 'Tea' }), 'created');
  t.mock.timers.tick(3000);
  for (reply of ['none', 'failed', 'alarm', 'timer', 'timer:' + encode('Tea'), 'timer:' + encode('Coffee' + name.slice(3))]) {
    await clock.dismiss('either');
    assert.equal(removals.length, 0);
  }
  reply = 'timer:' + encode(name);
  assert.equal(await clock.dismiss('timer'), 'timer');
  assert.equal(await clock.dismiss('timer'), 'timer');
  assert.equal(removals.length, 1);
  assert.equal(removals[0].at(-1), encode(name));
  assert.ok(removals[0].includes('00:00:02'));
});

test('stopping an active session-tracked Windows Clock timer deletes it cleanly and returns cancelled', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 500000 });
  const calls = [];
  const encode = name => Buffer.from(name).toString('base64');
  let createdName;
  const clock = windowsClock('.', (_, args, _opts, cb) => {
    calls.push(args);
    if (args.includes('-RemoveActive')) return cb(null, 'removed');
    if (args.includes('-TimerId')) {
      createdName = 'Pasta [Cortana ' + args[args.indexOf('-TimerId') + 1] + ']';
      return cb(null, 'created:' + encode(createdName));
    }
    cb(null, 'none');
  }, 'win32');
  assert.equal(await clock.create({ kind: 'timer', ms: 60000, label: 'Pasta' }), 'created');
  t.mock.timers.tick(5000);
  // Stop timer before it rings: dismiss banner returns none, then -RemoveActive deletes the verified tagged timer.
  assert.equal(await clock.dismiss('timer'), 'cancelled');
  const removeCall = calls.find(a => a.includes('-RemoveActive'));
  assert.ok(removeCall);
  assert.equal(removeCall.at(-1), encode(createdName));
  // Already removed from session tracking, so a second stop returns none (no repeat removal).
  assert.equal(await clock.dismiss('timer'), 'none');
  assert.equal(calls.filter(a => a.includes('-RemoveActive')).length, 1);
});

test('stopping a timer after its toast faded still cleans up the verified finished session card', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 900000 });
  const calls = [];
  const encode = name => Buffer.from(name).toString('base64');
  const clock = windowsClock('.', (_, args, _opts, cb) => {
    calls.push(args);
    if (args.includes('-RemoveFinished')) return cb(null, 'removed');
    if (args.includes('-TimerId')) {
      const name = 'Timer (1) [Cortana ' + args[args.indexOf('-TimerId') + 1] + ']';
      return cb(null, 'created:' + encode(name));
    }
    cb(null, 'none');
  }, 'win32');
  assert.equal(await clock.create({ kind: 'timer', ms: 5000 }), 'created');
  t.mock.timers.tick(10000);
  assert.equal(await clock.dismiss('timer'), 'timer');
  assert.equal(calls.filter(a => a.includes('-RemoveFinished')).length, 1);
});
