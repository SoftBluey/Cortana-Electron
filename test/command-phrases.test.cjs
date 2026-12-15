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
    CortanaWeather: require('../lib/weather-command'), CortanaAirQuality: require('../lib/air-quality-command'), showMyDay: () => calls.push(['day']),
    startTimer: save('timer'), cancelNamedTimer: save('cancel'), showTimersPanel: save('timers'),
    handleCollectionCommand: save('collection'), handleListCommand: save('list'), showReminderUI: save('remind'),
    showReminders: save('reminders'), getWeather: save('weather'), getAirQuality: save('air'), notebookData: { profile: { weatherCity: 'Seattle' } },
    handleOpenApplication: save('open'), openNotebook: save('notebook'), getDate: save('date'),
    executeAssistantSkill: ({context}) => calls.push(['skill', context.location || context.expression || context.kind]),
    executeActionSequence: save('custom'), customActions: [], performWebSearch: save('web'),
    handleAlertQuery: () => false, assistantRequestGeneration: 0, aiEnabled: false,
    webLinkContainer: {style:{}}, resultsDisplay: {}, isBusy: false,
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
    ['five-minute timer', 300000], ['can you start a 90-minute timer?', 5400000],
  ]) {
    const [action,,, duration, label] = run(query);
    assert.deepEqual([action, duration, label], ['timer', ms, name], query);
  }
  assert.deepEqual(run('Stop the timer called Tea, please.'), ['cancel', 'Tea']);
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
