const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { localize, plural } = require('../lib/i18n');
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../renderer.js'), 'utf8');
const between = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

function fixture() {
  const calls = [];
  const save = name => (...args) => calls.push([name, ...args]);
  const context = vm.createContext({
    localize, plural, CortanaI18n: require('../lib/i18n'), CortanaPhrases: require('../lib/command-phrases'), CortanaCommandLanguage: require('../lib/command-language'), CortanaCollections: require('../lib/collections'),
    CortanaWeather: require('../lib/weather-command'), CortanaAirQuality: require('../lib/air-quality-command'), CortanaEasterEggs: require('../lib/easter-eggs'), CortanaCustomActions: require('../lib/custom-actions'), showMyDay: () => calls.push(['day']),
    startTimer: save('timer'), cancelNamedTimer: save('cancel'), showTimersPanel: save('timers'),
    handleCollectionCommand: save('collection'), handleListCommand: save('list'), showReminderUI: save('remind'),
    showReminders: save('reminders'), getWeather: save('weather'), getAirQuality: save('air'), notebookData: { profile: { weatherCity: 'Seattle' } },
    handleOpenApplication: save('open'), openNotebook: save('notebook'), getDate: save('date'),
    executeAssistantSkill: ({context}) => calls.push(['skill', context.location || context.expression || context.kind]),
    executeActionSequence: save('custom'), customActions: [], performWebSearch: save('web'),
    isLinux: true, useWindowsClock: true, handleAlertQuery: () => false, assistantRequestGeneration: 0, aiEnabled: false,
    webLinkContainer: {style:{}}, hideWebLink() {}, resultsDisplay: {}, isBusy: false,
  });
  vm.runInContext([
    between('function matchCalculation(', 'async function executeAssistantSkill('),
    between('const temporalNumberWords =', 'let savingReminder ='),
    between('function parseRecurringRequest(', 'async function showMyDay('),
    between('const priorityCommands =', 'async function startTimer('),
    between('function processQuery(', 'function requestAIAnswer('),
  ].join('\n'), context);
  context.controlMedia = (action, _, level) => calls.push(['media', action, level]);
  return { context, run(input) {
    calls.length = 0;
    context.processQuery(input);
    assert.equal(calls.length, 1, input);
    return calls[0];
  }};
}

test('natural timer requests keep units, labels and cancellation targets', () => {
  const { run } = fixture();
  for (const [query, ms, name = ''] of [
    ['Hey Cortana, could you please give me a ten minute timer called Tea?', 600000, 'Tea'],
    ['Timer for half an hour, please.', 1800000],
    ['set a timer for a quarter of an hour', 900000],
    ['start a timer for an hour and a half', 5400000],
    ['set a timer for one hour and twenty five minutes named Roast', 5100000, 'Roast'],
    ['set a timer for two minutes thirty seconds', 150000],
    ['set a timer for five minutes in Cortana', 300000],
    ['five-minute timer', 300000], ['can you start a 90-minute timer?', 5400000],
  ]) {
    const [action,,, duration, label] = run(query);
    assert.deepEqual([action, duration, label], ['timer', ms, name], query);
  }
  assert.deepEqual(run('Stop the timer called Tea, please.'), ['cancel', 'Tea']);
  assert.deepEqual(run('stop timer'), ['cancel', '']);
  assert.deepEqual(run('How much longer until my timer goes off?'), ['timers']);
});

test('spoken clocks and reminder phrasing preserve the user’s words', () => {
  const { run } = fixture();
  for (const [query, title, time] of [
    ['Please set a reminder to Call Jo tomorrow at seven thirty p m.', 'Call Jo', '19:30'],
    ['Could you remind me at seven am to Feed Pip?', 'Feed Pip', '07:00'],
    ['Make a reminder for noon to Pick Up Sam.', 'Pick Up Sam', '12:00'],
    ['remind me to check in at the hotel at four oh five p.m.', 'check in at the hotel', '16:05'],
    ['remind me to review my reminders at midnight', 'review my reminders', '00:00'],
    ['Schedule a reminder to Call Mom at 5 pm', 'Call Mom', '17:00'],
    ['schedule reminder for Pay Rent on friday at 9 am', 'Pay Rent', '09:00'],
  ]) {
    const [action, draft] = run(query);
    assert.deepEqual([action, draft.initialText, draft.initialTime.slice(-5)], ['remind', title, time], query);
  }
});

test('voice-friendly requests select the right built-in without re-routing original text', () => {
  const { run, context } = fixture();
  for (const [query, ...expected] of [
    ['Could you turn up the volume?', 'media', 'volup', undefined],
    ['make it a little quieter', 'media', 'voldown', undefined],
    ['turn the volume to seventy-five percent please', 'media', 'setvolume', 75],
    ['volume one hundred percent', 'media', 'setvolume', 100],
    ['please pause the music', 'media', 'pause', undefined],
    ['skip to the next song', 'media', 'next', undefined],
    ['Go back to the previous track', 'media', 'prev', undefined],
    ['Could you show me my day?', 'day'], ['what reminders do I have?', 'reminders'],
    ['How cold is it outside?', 'weather', 'Seattle', undefined, undefined],
    ['temperature in São Paulo?', 'weather', 'São Paulo', undefined, undefined],
    // "for" must survive the rewrite: "weather in tomorrow" would leave no place.
    ["What's the weather like for tomorrow?", 'weather', 'Seattle', 'tomorrow', undefined],
    ['what is the temperature for tonight', 'weather', 'Seattle', 'tonight', undefined],
    ['How is the weather for this weekend in London?', 'weather', 'London', 'weekend', undefined],
    ['What’s the weather for Friday Harbor on Saturday?', 'weather', 'Friday Harbor', 'saturday', true],
    ['Hey Cortana, what’s the air quality in Delhi?', 'air', 'Delhi', undefined], ['Cortana, air quality', 'air', 'Seattle', undefined],
    ['What’s the current time in New York?', 'skill', 'New York'],
    ['Can you tell me what time it is?', 'skill', 'local'], ['Please calculate six times seven.', 'skill', '6 * 7'],
    ['What time is it at the moment?', 'skill', 'local'], ['what is the time in my area', 'skill', 'local'],
    ['what time is it here?', 'skill', 'local'], ['What time is it in London now?', 'skill', 'London'],
    ["what's the time in London today", 'skill', 'London'],
    ['Tell me the date', 'date'], ['Could you open Notepad?', 'open', 'Notepad'],
    ['Put Fresh Milk on my Grocery list.', 'list', 'add Fresh Milk to my Grocery list'],
    ['add go to the gym to my to do list', 'list', 'add go to the gym to my to do list'],
    ["What's on my shopping list?", 'list', 'read my shopping list'],
    ['What’s in my Sci Fi collection?', 'collection', 'read my Sci Fi collection'],
    ['Please save Dune to my Books collection.', 'collection', 'save Dune to my Books collection'],
  ]) assert.deepEqual(run(query), expected, query);
  context.customActions = [{trigger:'turn up the volume', actions:['custom']}];
  assert.equal(run('please turn up the volume')[0], 'custom');
  for (const query of ['Could you explain time complexity?', 'how to turn up the volume', 'turn up the volume of a cylinder',
    'write a story about a five minute timer', 'can you sign out?', 'please yes restart', 'please lock my pc',
    'volume five five percent', 'explain garbage collection', 'show me the Louvre collection']) {
    assert.deepEqual(fixture().run(query), ['web', query], query);
  }
});

test('Linux skips Windows Clock commands when no Cortana alert is ringing', () => {
  const { context } = fixture();
  for (const query of ['dismiss', 'dismiss the alarm', 'dismiss timer']) {
    assert.equal(context.matchBuiltIn(query).matchedCommand, undefined, query);
  }
});

test('standalone dismiss and alarm requests invoke Clock and stale replies stay silent', async () => {
  const { context, run } = fixture();
  const replies = [];
  Object.assign(context, {
    isLinux: false, localize: text => text, onActionFinished() {},
    displayAndSpeak: message => replies.push(message),
    ipcRenderer: { invoke: async (...args) => {
      assert.equal(args[0], 'dismiss-clock-alert');
      return args[1] === 'timer' ? 'timer' : 'alarm';
    } },
  });
  for (const query of ['dismiss', 'Dismiss!', 'dismiss alarm', 'dismiss the alarm', 'Hey Cortana, please deactivate the alarm.', 'stop my alarm']) {
    const { matchedCommand, text } = context.matchBuiltIn(query);
    await matchedCommand.handler(text.match(matchedCommand.regex));
    assert.equal(replies.pop(), 'Alarm dismissed.');
  }
  for (const query of ['dismiss it', 'dismiss the notification', 'do not dismiss the alarm', 'stop my alarm tomorrow']) {
    assert.deepEqual(run(query), ['web', query]);
  }
  context.customActions = [{ trigger: 'dismiss the alarm', actions: [{ type: 'speak', value: 'custom' }] }];
  assert.equal(run('dismiss the alarm')[0], 'custom');
  const generation = context.assistantRequestGeneration;
  context.handleAlertQuery = () => true;
  context.processQuery('dismiss');
  assert.equal(context.assistantRequestGeneration, generation);
  const { matchedCommand } = context.matchBuiltIn('dismiss');
  context.ipcRenderer.invoke = async () => 'none';
  await matchedCommand.handler(['dismiss']);
  assert.match(replies.pop(), /can't see/);
  context.ipcRenderer.invoke = async () => { throw Error('unavailable'); };
  await matchedCommand.handler(['dismiss']);
  assert.match(replies.pop(), /couldn't dismiss/);
  const pending = matchedCommand.handler(['dismiss']);
  context.assistantRequestGeneration++;
  await pending;
  assert.deepEqual(replies, []);
});

test('Windows Clock is the default, with local override and safe fallback when absent', async () => {
  const { context, run } = fixture();
  const calls = [];
  let status = 'missing';
  Object.assign(context, {
    isLinux: false, anim: { goToState() {} }, AnimationState: {}, onActionFinished() {},
    formatDateTimeOptions: () => ({}), displayAndSpeak() {},
    ipcRenderer: { invoke: async (channel, item) => {
      calls.push([channel, item]);
      return channel === 'set-reminder' ? { success: true } : status;
    } },
  });
  assert.deepEqual(run('timer for two minutes and thirty seconds named Tea in Cortana').slice(-2), [150000, 'Tea']);
  assert.equal(calls.length, 0);
  context.processQuery('set an alarm for 7 am');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls.map(c => c[0]), ['create-clock-item', 'set-reminder']);
  assert.equal(calls[0][1].at, Date.parse(calls[1][1].reminderTime));
  calls.length = 0;
  context.processQuery('set an alarm for 7 am in Cortana');
  assert.equal(calls.shift()[0], 'set-reminder');
  const timers = [];
  context.startTimer = (...args) => timers.push(args);
  for (status of ['missing', 'failed', 'check', 'busy', 'duplicate', 'created']) {
    context.processQuery('set a 5 minute timer named Tea');
    await new Promise(resolve => setImmediate(resolve));
    const [channel, item] = calls.shift();
    assert.equal(channel, 'create-clock-item');
    assert.deepEqual({ ...item }, { kind: 'timer', label: 'Tea', ms: 300000 });
    assert.equal(timers.length, 1);
  }
  assert.deepEqual(timers[0].slice(-2), [300000, 'Tea']);
});

test('bare dismissal accepts either type and explicit dismissal targets only that type', async () => {
  const { context } = fixture();
  const calls = [];
  Object.assign(context, {
    isLinux: false, onActionFinished() {}, displayAndSpeak() {},
    ipcRenderer: { invoke: async (...args) => { calls.push(args); return 'timer'; } },
  });
  for (const [query, kind] of [['dismiss', 'either'], ['dismiss alarm', 'alarm'], ['dismiss timer', 'timer'],
    ['please deactivate the timer', 'timer'], ['silence my timer', 'timer']]) {
    const { matchedCommand, text } = context.matchBuiltIn(query);
    await matchedCommand.handler(text.match(matchedCommand.regex));
    assert.deepEqual(calls.shift(), ['dismiss-clock-alert', kind]);
  }
});

test('stop timer checks ringing timers before cancelling local ones, even with Clock creation off', async () => {
  const { context } = fixture();
  const calls = [];
  let status = 'timer';
  Object.assign(context, {
    isLinux: false, useWindowsClock: false, onActionFinished() {}, displayAndSpeak() {},
    cancelNamedTimer: name => calls.push(['local', name]),
    ipcRenderer: { invoke: async (...args) => { calls.push(args); return status; } },
  });
  const ask = query => {
    const { text, matchedCommand } = context.matchBuiltIn(query);
    return matchedCommand.handler(text.match(matchedCommand.regex));
  };
  for (const query of ['stop timer', 'Hey Cortana, stop the timer.', 'stop my timer']) {
    await ask(query);
    assert.deepEqual(calls.shift(), ['dismiss-clock-alert', 'timer']);
  }
  for (const query of ['stop timer two', 'stop timer (2)', 'dismiss timer number 2']) {
    await ask(query);
    assert.deepEqual(calls.shift(), ['dismiss-clock-alert', 'timer', 'Timer (2)']);
  }
  status = 'none';
  await ask('stop the Tea timer');
  assert.deepEqual(calls.splice(0), [['dismiss-clock-alert', 'timer', 'Tea'], ['local', 'Tea']]);
  await ask('stop timer');
  assert.deepEqual(calls.splice(0), [['dismiss-clock-alert', 'timer'], ['local', '']]);
  const pending = ask('stop timer');
  context.assistantRequestGeneration++;
  await pending;
  status = 'failed';
  await ask('stop timer');
  assert.deepEqual(calls, [['dismiss-clock-alert', 'timer'], ['dismiss-clock-alert', 'timer']]);
});

test('ringing questions read timer names and ignore stale lookups', async () => {
  const { context } = fixture();
  const replies = [];
  Object.assign(context, {
    isLinux: false, activeAlert: null, onActionFinished() {}, displayAndSpeak: text => replies.push(text),
    ipcRenderer: { invoke: async channel => {
      assert.equal(channel, 'get-ringing-clock-timers');
      return ['Tea', 'Timer (2)'];
    } },
  });
  for (const query of ['what timers are going off?', 'which timer is ringing?', 'what timer just went off?']) {
    const { matchedCommand } = context.matchBuiltIn(query);
    await matchedCommand.handler();
    assert.equal(replies.pop(), 'Tea is ringing. Timer (2) is ringing.');
    const pending = matchedCommand.handler();
    context.assistantRequestGeneration++;
    await pending;
    assert.equal(replies.length, 0);
  }
});

test('Clock shows thinking while a timer or alarm is pending and only speaks after confirmation', async () => {
  const { context } = fixture();
  for (const kind of ['timer', 'alarm']) {
    const events = [];
    let confirm;
    Object.assign(context, {
      AnimationState: { THINKING: 'thinking' },
      anim: { goToState: state => events.push(state) },
      ipcRenderer: { invoke: channel => {
        events.push(channel);
        return new Promise(resolve => { confirm = resolve; });
      } },
      formatDateTimeOptions: () => ({}),
      displayAndSpeak: () => events.push('reply'),
    });
    const item = kind === 'timer' ? { kind, ms: 60000 } : { kind, at: Date.now() + 3600000 };
    const pending = context.createClockItem(item, assert.fail);
    assert.deepEqual(events, ['thinking', 'create-clock-item']);
    confirm('created');
    await pending;
    assert.deepEqual(events, ['thinking', 'create-clock-item', 'reply']);
  }
});

test('Clock confirms the verified duration or alarm time before dismissing the classic panel', async () => {
  const { context } = fixture();
  const messages = [], events = [];
  let status = 'created';
  Object.assign(context, {
    isLinux: false, isMovableMode: false, formatDateTimeOptions: () => ({ hour: 'numeric', minute: '2-digit', hour12: false }),
    anim: { goToState() {} }, AnimationState: {},
    onActionFinished: () => events.push('finished'),
    displayAndSpeak: (text, done) => messages.push({ text, done }),
    ipcRenderer: { invoke: async () => status, send: name => events.push(name) },
  });
  const timer = { kind: 'timer', ms: 125000 };
  await context.createClockItem(timer, assert.fail);
  assert.match(messages[0].text, /2 minutes and 5 seconds/);
  assert.deepEqual(events, []);
  messages.shift().done(true);
  assert.deepEqual(events.splice(0), ['finished', 'close-app']);
  await context.createClockItem({ kind: 'alarm', at: new Date(2026, 11, 17, 17, 42).getTime() }, assert.fail);
  assert.match(messages[0].text, /17:42/);
  messages.shift().done(false);
  assert.deepEqual(events.splice(0), ['finished']);
  context.isMovableMode = true;
  await context.createClockItem(timer, assert.fail);
  messages.shift().done(true);
  assert.deepEqual(events.splice(0), ['finished']);
  context.isMovableMode = false;
  const pending = context.createClockItem(timer, assert.fail);
  context.assistantRequestGeneration++;
  await pending;
  assert.deepEqual(messages, []);
  status = 'check';
  await context.createClockItem(timer, assert.fail);
  assert.match(messages.shift().text, /couldn't confirm/);
});

test('turning off Use Windows Clock routes alarms and timers directly to Cortana local handlers', async () => {
  const { context, run } = fixture();
  const calls = [];
  Object.assign(context, {
    isLinux: false, useWindowsClock: false, anim: { goToState() {} }, AnimationState: {},
    onActionFinished() {}, formatDateTimeOptions: () => ({}), displayAndSpeak() {},
    ipcRenderer: { invoke: async (channel, item) => { calls.push([channel, item]); return { success: true }; } },
  });
  assert.deepEqual(run('set a 5 minute timer named Tea').slice(-2), [300000, 'Tea']);
  assert.equal(calls.length, 0);
  context.processQuery('set an alarm for 7 am');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls.map(c => c[0]), ['set-reminder']);
});

test('flexible conversational phrasing resolves built-in commands and easter eggs without hijacking power or search queries', () => {
  const { run, context } = fixture();
  for (const [query, ...expected] of [
    ['Hey, please skip to the next song', 'media', 'next', undefined],
    ['Hi, could you pause the music for me, thanks?', 'media', 'pause', undefined],
    ['Okay, turn the volume up a little bit', 'media', 'volup', undefined],
    ['Hey, go ahead and lower the volume a bit please', 'media', 'voldown', undefined],
    ['Hey, turn off the timer', 'cancel', ''],
    ['Hey, launch notepad for me', 'open', 'notepad'],
    ['Hey, check the weather in Seattle please', 'weather', 'Seattle', undefined, undefined],
    ['Hey, can you put on the next track?', 'media', 'next', undefined],
    ['Hey, go back a song please', 'media', 'prev', undefined],
  ]) {
    assert.deepEqual(run(query), expected, query);
  }
  const replies = [];
  context.displayAndSpeak = text => replies.push(text);
  context.onActionFinished = () => {};
  for (const query of ['Hey, do you like Clippy?', 'Please do a barrel roll!', 'Can you dance?', 'Dance for me', 'Hey Siri']) {
    const { matchedCommand, text } = context.matchBuiltIn(query);
    assert.ok(matchedCommand, `expected easter egg match for "${query}"`);
    matchedCommand.handler(text.match(matchedCommand.regex), text);
  }
  assert.equal(replies.length, 5);
  for (const query of ['Hey, please lock my pc', 'Hey, please turn off my computer', 'Hey, can you sign out?', 'Hey, how to skip a song in Spotify']) {
    assert.deepEqual(fixture().run(query), ['web', query], query);
  }
});
