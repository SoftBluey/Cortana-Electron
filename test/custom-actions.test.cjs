const { test } = require('node:test');
const assert = require('node:assert/strict');
const CA = require('../lib/custom-actions');

test('custom action validation supports all step types, aliases, match modes, and aligned limits', () => {
  const validAction = {
    trigger: 'focus mode',
    aliases: ['start studying', 'work mode'],
    matchMode: 'exact',
    enabled: true,
    actions: [
      { type: 'speak', value: 'Starting focus mode.' },
      { type: 'cortana_command', value: 'mute' },
      { type: 'wait', value: '2.5' },
      { type: 'open_url', value: 'https://example.com/docs' },
      { type: 'speak', value: 'All set.' },
    ],
  };
  assert.equal(CA.validateAction(validAction).valid, true);
  assert.equal(CA.validateActions([validAction]).valid, true);

  // Rejects speak > 4096 chars (aligned between renderer & main)
  assert.equal(CA.validateStep({ type: 'speak', value: 'a'.repeat(4097) }).valid, false);
  assert.equal(CA.validateStep({ type: 'speak', value: 'a'.repeat(4096) }).valid, true);

  // Rejects bad wait durations and oversized cortana commands
  assert.equal(CA.validateStep({ type: 'wait', value: '0.1' }).valid, false);
  assert.equal(CA.validateStep({ type: 'wait', value: '61' }).valid, false);
  assert.equal(CA.validateStep({ type: 'wait', value: 'abc' }).valid, false);
  assert.equal(CA.validateStep({ type: 'wait', value: '10' }).valid, true);
  assert.equal(CA.validateStep({ type: 'cortana_command', value: 'a'.repeat(501) }).valid, false);
  assert.equal(CA.validateStep({ type: 'cortana_command', value: 'set timer for 25 minutes' }).valid, true);

  // Sanitization strips defaults and preserves enabled=false, aliases, and exact matchMode
  const cleaned = CA.sanitizeActionForSave({ ...validAction, enabled: false });
  assert.equal(cleaned.enabled, false);
  assert.equal(cleaned.matchMode, 'exact');
  assert.deepEqual(cleaned.aliases, ['start studying', 'work mode']);
});

test('trigger matching handles punctuation, aliases, exact mode, disabled actions, and word boundaries', () => {
  const actions = [
    { trigger: 'who made you?', actions: [{ type: 'speak', value: 'BlueySoft' }] },
    { trigger: 'work', actions: [{ type: 'speak', value: 'Work mode' }] },
    { trigger: 'deep work', aliases: ['focus time'], actions: [{ type: 'speak', value: 'Deep work' }] },
    { trigger: 'exact ping', matchMode: 'exact', actions: [{ type: 'speak', value: 'Pong' }] },
    { trigger: 'disabled action', enabled: false, actions: [{ type: 'speak', value: 'Off' }] },
  ];

  // Punctuation trigger matches both with and without trailing question mark and inside a phrase
  assert.equal(CA.matchCustomAction(actions, 'who made you?')?.trigger, 'who made you?');
  assert.equal(CA.matchCustomAction(actions, 'Hey Cortana, who made you?')?.trigger, 'who made you?');
  assert.equal(CA.matchCustomAction(actions, 'who made you')?.trigger, 'who made you?');

  // Word boundaries prevent partial-word false triggers
  assert.equal(CA.matchCustomAction(actions, 'help me with homework'), null);
  assert.equal(CA.matchCustomAction(actions, 'start work now')?.trigger, 'work');

  // Longer / more specific trigger wins over shorter overlapping trigger
  assert.equal(CA.matchCustomAction(actions, 'start deep work')?.trigger, 'deep work');
  assert.equal(CA.matchCustomAction(actions, 'begin focus time')?.trigger, 'deep work');

  // Exact mode only matches the full phrase
  assert.equal(CA.matchCustomAction(actions, 'exact ping')?.trigger, 'exact ping');
  assert.equal(CA.matchCustomAction(actions, 'please run exact ping'), null);

  // Disabled actions are ignored
  assert.equal(CA.matchCustomAction(actions, 'disabled action'), null);
});

test('desktop automation step parsers and validation accept safe inputs and reject malformed ones', () => {
  assert.deepEqual(CA.parseClickButton('Save'), { windowTitle: '', buttonName: 'Save' });
  assert.deepEqual(CA.parseClickButton('Calculator | Equals'), { windowTitle: 'Calculator', buttonName: 'Equals' });
  assert.equal(CA.parseClickButton('Window | '), null);

  assert.equal(CA.parseKeyCombo('ctrl+shift+m')?.normalized, 'Ctrl+Shift+M');
  assert.equal(CA.parseKeyCombo('space')?.normalized, 'Space');
  assert.equal(CA.parseKeyCombo('alt+f4')?.normalized, 'Alt+F4');
  assert.equal(CA.parseKeyCombo('ctrl+ctrl+a'), null);
  assert.equal(CA.parseKeyCombo('ctrl+'), null);
  assert.equal(CA.parseKeyCombo('invalidkey'), null);

  const macroAction = {
    trigger: 'pause game',
    actions: [
      { type: 'click_button', value: '  Notepad  |  Save  ' },
      { type: 'press_key', value: 'ctrl+s' },
    ],
  };
  assert.equal(CA.validateAction(macroAction).valid, true);
  const clean = CA.sanitizeActionForSave(macroAction);
  assert.deepEqual(clean.actions, [
    { type: 'click_button', value: 'Notepad | Save' },
    { type: 'press_key', value: 'Ctrl+S' },
  ]);
});

test('custom action conditions validate, sanitize, and evaluate reminders, tasks, days, and overnight time ranges', () => {
  const action = {
    trigger: 'is bob free today',
    condition: { type: 'reminders_today_contain', value: 'Bob', negate: true },
    elseSpeak: 'Bob looks busy today.',
    actions: [{ type: 'speak', value: 'Yes, Bob is free today!' }],
  };
  assert.equal(CA.validateAction(action).valid, true);
  const clean = CA.sanitizeActionForSave(action);
  assert.deepEqual(clean.condition, { type: 'reminders_today_contain', value: 'Bob', negate: true });
  assert.equal(clean.elseSpeak, 'Bob looks busy today.');

  assert.equal(CA.validateCondition({ type: 'time_between', value: '25:00-26:00' }).valid, false);
  assert.equal(CA.validateCondition({ type: 'day_of_week', value: 'funday' }).valid, false);

  const mondayAt10 = new Date(2026, 11, 28, 10, 0, 0); // Monday Dec 28 2026
  const saturdayAt23 = new Date(2026, 11, 26, 23, 30, 0); // Saturday Dec 26 2026
  const sundayAt02 = new Date(2026, 11, 27, 2, 0, 0); // Sunday Dec 27 2026

  // Day of week
  assert.equal(CA.evaluateCondition({ type: 'day_of_week', value: 'weekdays' }, { now: mondayAt10 }), true);
  assert.equal(CA.evaluateCondition({ type: 'day_of_week', value: 'weekend' }, { now: mondayAt10 }), false);
  assert.equal(CA.evaluateCondition({ type: 'day_of_week', value: 'weekend' }, { now: saturdayAt23 }), true);
  assert.equal(CA.evaluateCondition({ type: 'day_of_week', value: 'monday' }, { now: mondayAt10 }), true);

  // Time between (normal & overnight)
  assert.equal(CA.evaluateCondition({ type: 'time_between', value: '09:00-17:00' }, { now: mondayAt10 }), true);
  assert.equal(CA.evaluateCondition({ type: 'time_between', value: '11:00-17:00' }, { now: mondayAt10 }), false);
  assert.equal(CA.evaluateCondition({ type: 'time_between', value: '22:00-06:00' }, { now: saturdayAt23 }), true);
  assert.equal(CA.evaluateCondition({ type: 'time_between', value: '22:00-06:00' }, { now: sundayAt02 }), true);
  assert.equal(CA.evaluateCondition({ type: 'time_between', value: '22:00-06:00' }, { now: mondayAt10 }), false);

  // Reminders today (with and without negate)
  const reminders = [
    { text: 'Lunch with Bob', time: new Date(2026, 11, 28, 13, 0, 0).toISOString() },
    { text: 'Dentist tomorrow', time: new Date(2026, 11, 29, 9, 0, 0).toISOString() },
  ];
  assert.equal(CA.evaluateCondition({ type: 'reminders_today_contain', value: 'bob' }, { now: mondayAt10, reminders }), true);
  assert.equal(CA.evaluateCondition({ type: 'reminders_today_contain', value: 'bob', negate: true }, { now: mondayAt10, reminders }), false);
  assert.equal(CA.evaluateCondition({ type: 'reminders_today_contain', value: 'dentist' }, { now: mondayAt10, reminders }), false);

  // Tasks & lists (only unchecked items match)
  const notebook = {
    todos: [{ text: 'Call Alice', done: false }, { text: 'Finished Bob task', done: true }],
    lists: [{ name: 'Shopping', items: [{ text: 'Buy milk', done: false }] }],
  };
  assert.equal(CA.evaluateCondition({ type: 'tasks_contain', value: 'alice' }, { notebook }), true);
  assert.equal(CA.evaluateCondition({ type: 'tasks_contain', value: 'milk' }, { notebook }), true);
  assert.equal(CA.evaluateCondition({ type: 'tasks_contain', value: 'bob' }, { notebook }), false);
});
