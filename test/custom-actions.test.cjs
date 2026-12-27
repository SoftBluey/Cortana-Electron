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
