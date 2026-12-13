const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAlerts, parseAlertCommand } = require('../lib/alerts');

test('alert phrases leave media and ordinary timer commands outside alert routing', () => {
  assert.deepEqual(parseAlertCommand('Please deactivate the alarm!'), { action: 'dismiss' });
  assert.deepEqual(parseAlertCommand('snooze the alarm ten minutes'), { action: 'snooze', minutes: 'ten' });
  assert.deepEqual(parseAlertCommand('give me five more minutes'), { action: 'snooze', minutes: 'five' });
  assert.deepEqual(parseAlertCommand('snooze for a minute'), { action: 'snooze', minutes: '1' });
  assert.equal(parseAlertCommand('set a timer for five more minutes'), null);
  assert.deepEqual(parseAlertCommand('snooze'), { action: 'snooze', minutes: '5' });
  assert.deepEqual(parseAlertCommand('snooze for twenty-five minutes'), { action: 'snooze', minutes: 'twenty-five' });
  assert.deepEqual(parseAlertCommand('snooze for whenever'), { action: 'snooze', minutes: '' });
  for (const query of ['stop music', 'cancel timer', 'set an alarm']) assert.equal(parseAlertCommand(query), null);
});

test('one-shot chimes advance in order and the shortcut stops only a ringing alert', () => {
  const alerts = createAlerts({ onChange() {} });
  alerts.add({ id: 'first', loop: false });
  alerts.add({ id: 'second', loop: false });
  assert.equal(alerts.state().waiting, 1);
  alerts.finishChime('first');
  assert.equal(alerts.state().alert.id, 'second');
  alerts.finishChime('first');
  assert.equal(alerts.state().alert.played, false);
  alerts.finishChime('second');
  assert.equal(alerts.state().alert.played, true);
  assert.equal(alerts.dismissRinging(), false);
  alerts.add({ id: 'third', loop: true });
  alerts.finishChime('third');
  assert.equal(alerts.state().alert.played, false);
  assert.equal(alerts.dismissRinging(), true);
  assert.equal(alerts.state().alert, null);
});

test('snooze retains the ringing alert until storage succeeds and preserves queued alerts', async () => {
  let save;
  const source = { id: 'reminder', kind: 'reminder', label: 'Call Nana', sound: 'notify.wav', loop: true };
  const alerts = createAlerts({ onChange() {}, snooze: (alert, minutes) => {
    assert.equal(alert.label, source.label);
    assert.equal(alert.sound, source.sound);
    assert.equal(minutes, 5);
    return new Promise(resolve => { save = resolve; });
  } });
  alerts.add(source);
  assert.equal((await alerts.act({ id: source.id, action: 'snooze', minutes: 0 })).success, false);
  const first = alerts.act({ id: source.id, action: 'snooze', minutes: 5 });
  alerts.add({ id: 'timer', kind: 'timer', loop: true });
  assert.equal((await alerts.act({ id: source.id, action: 'dismiss' })).success, false);
  assert.equal(alerts.dismissRinging(), true);
  save({ success: false, error: 'Could not write' });
  assert.equal((await first).success, false);
  assert.equal(alerts.state().alert.id, source.id);
  assert.equal(alerts.state().waiting, 1);
  const retry = alerts.act({ id: source.id, action: 'snooze', minutes: 5 });
  save({ success: true });
  assert.equal((await retry).success, true);
  assert.equal(alerts.state().alert.id, 'timer');
  assert.equal((await alerts.act({ id: source.id, action: 'dismiss' })).success, false);
});
