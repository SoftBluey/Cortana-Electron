const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../renderer.js'), 'utf8');
const temporal = source.slice(source.indexOf('const temporalNumberWords ='), source.indexOf('let savingReminder ='));
const fixed = new Date(2026, 9, 9, 12, 0, 0, 0).getTime();
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : [fixed])); }
  static now() { return fixed; }
}
function parse(text) { return vm.runInNewContext(temporal + ';parseDateTime(input)', { Date: FixedDate, input: text }); }

test('reminder clocks validate the entire time and reject rolled-over dates', () => {
  for (const text of ['25:00', '24:01', '12:75 pm', '0 pm', '13 pm', '100 pm', '3 pm junk', 'tomorrow at 29:00', '-3 pm', 'in 0 minutes']) {
    assert.equal(parse(text), null, text);
  }
});
test('reminder day, AM/PM and relative-duration semantics survive parsing', () => {
  for (const [text, expected] of [
    ['tomorrow at 3 pm', new Date(2026, 9, 10, 15)],
    ['at 12 am', new Date(2026, 9, 10, 0)],
    ['12 pm', new Date(2026, 9, 10, 12)],
    ['tomorrow', new Date(2026, 9, 10, 9)],
    ['tonight', new Date(2026, 9, 9, 21)],
    ['on Monday at 7 am', new Date(2026, 9, 12, 7)],
    ['in twenty-five minutes', new Date(fixed + 25 * 60000)],
    ['in two days', new Date(fixed + 2 * 86400000)],
    ['in ninety minutes', new Date(fixed + 90 * 60000)],
    ['in seventy-five minutes', new Date(fixed + 75 * 60000)],
    ['today at 9 am', new Date(2026, 9, 9, 9)],
  ]) assert.equal(parse(text)?.getTime(), expected.getTime(), text);
});
test('reminder text retains capitalization and internal prepositions', () => {
  const context = vm.createContext({ Date: FixedDate });
  vm.runInContext(temporal, context);
  const result = vm.runInContext("parseReminderRequest('Check in at the hotel tomorrow at 3 pm')", context);
  assert.equal(result.reminderText, 'Check in at the hotel');
  assert.equal(result.timeText, '2026-10-10T15:00');
});
test('calculator rejects malformed decimals while retaining valid decimal math', () => {
  const code = source.slice(source.indexOf('function calculateResponse('), source.indexOf('async function getWeather('));
  const calculate = input => vm.runInNewContext(code + ';calculateResponse(input)', {
    input, createAssistantResponse: (text, options = {}) => ({ text, ...options }),
  });
  for (const value of ['1.2.3 + 4', '2..5', '.', '1 / 0']) assert.equal(calculate(value).isError, true, value);
  for (const [value, expected] of [['.5 + .5', '1'], ['2. * 3', '6'], ['(2+3)*4', '20'], ['-40 + 4', '-36']]) {
    assert.equal(calculate(value).text, `The answer is ${expected}.`);
  }
});
test('unit labels preserve SI abbreviations and irregular plurals', () => {
  const code = source.slice(source.indexOf('const UNIT_CONVERSIONS ='), source.indexOf('let assistantRequestGeneration ='));
  const context = vm.createContext({}); vm.runInContext(code, context);
  for (const unit of ['m', 'km', 'g', 'kg', 'ml', 'l', 'lb', 'oz']) {
    assert.equal(vm.runInContext(`formatUnitLabel(2000, '${unit}')`, context), unit);
  }
  assert.equal(vm.runInContext("formatUnitLabel(2,'foot')", context), 'feet');
  assert.equal(vm.runInContext("convertUnit(2,'kg','m')", context), null);
});
test('city-time questions select the location and leave time-complexity queries alone', () => {
  const code = source.slice(source.indexOf('function matchCalculation('), source.indexOf('async function executeAssistantSkill('));
  const context = vm.createContext({ priorityCommands: [] }); vm.runInContext(code, context);
  vm.runInContext(temporal, context);
  for (const value of ['what time is it in Tokyo?', 'what is the time in Tokyo', "what's the time for Tokyo", 'tell me the time in Tokyo']) {
    context.input = value;
    assert.equal(vm.runInContext('matchAssistantSkill(input).context.kind', context), 'location');
  }
  assert.equal(vm.runInContext("matchAssistantSkill('tell me the time right now').context.kind", context), 'local');
  assert.equal(vm.runInContext("matchAssistantSkill('what is the time complexity of sorting')", context), null);
});

test('spoken calculations reach the existing calculator without consuming unrelated phrases', () => {
  const code = source.slice(source.indexOf('function matchCalculation('), source.indexOf('const assistantSkills ='));
  const evaluator = source.slice(source.indexOf('function calculateResponse('), source.indexOf('async function getWeather('));
  const context = vm.createContext({ createAssistantResponse: (text, options) => ({ text, ...options }) });
  vm.runInContext(temporal + code + evaluator, context);
  for (const [input, answer] of [['4 plus 4', 8], ['What is four plus four?', 8], ['twenty four divided by six', 4],
    ['seven times eight.', 56], ['negative 4 minus two', -6], ['How much is 2.5 multiplied by four?', 10]]) {
    context.input = input;
    assert.equal(vm.runInContext('calculateResponse(matchCalculation(input)).text', context), 'The answer is ' + answer + '.', input);
  }
  for (const input of ['plus size clothing', 'four plus four lyrics', 'four five plus six', 'times square', 'remind me to calculate four plus four']) {
    context.input = input;
    assert.equal(vm.runInContext('matchCalculation(input)', context), null, input);
  }
});

test('number words up to ninety reach snooze and the calculator', () => {
  const context = vm.createContext({}); vm.runInContext(temporal, context);
  for (const [words, value] of [['seventy', 70], ['eighty', 80], ['ninety', 90], ['ninety-five', 95]]) {
    context.input = words;
    assert.equal(vm.runInContext('parseTemporalNumberWords(input)', context), value, words);
  }
  const code = source.slice(source.indexOf('function matchCalculation('), source.indexOf('const assistantSkills ='));
  vm.runInContext(code, context);
  assert.equal(vm.runInContext("matchCalculation('ninety plus eighty five')", context), '90 + 85');
});

test('spoken and Enter-selected questions prefer enabled AI over web search, like typed queries', async () => {
  const code = source.slice(source.indexOf('async function generateCategorizedResults('), source.indexOf('function generateWebSuggestions('));
  const { isLoopback } = require('../lib/ai-endpoint');
  const context = vm.createContext({
    activeAlert: null, customActions: [], matchBuiltIn: text => ({ text, matchedCommand: /^open (.+)$/i.test(text) ? {} : undefined }),
    navigator: { onLine: true }, aiEnabled: true, aiApiUrl: 'http://127.0.0.1:11434', isLoopback, PANEL_ICONS: {},
    WINDOWS_SETTINGS: [], ipcRenderer: { invoke: async () => [] }, generateWebSuggestions: async () => [],
  });
  vm.runInContext(code, context);
  const titles = async query => [...(await context.generateCategorizedResults(query)).find(c => c.name === 'Cortana').items].map(i => i.title);
  assert.deepEqual(await titles('why is the sky blue'), ['Ask AI about "why is the sky blue"', 'Search for "why is the sky blue"']);
  assert.deepEqual(await titles('open notepad'), ['Run "open notepad"', 'Ask AI about "open notepad"', 'Search for "open notepad"']);
  context.aiEnabled = false;
  assert.deepEqual(await titles('why is the sky blue'), ['Search for "why is the sky blue"']);
  context.aiEnabled = true; context.navigator.onLine = false;
  assert.deepEqual(await titles('why is the sky blue'), ['Ask AI about "why is the sky blue"']);
});

test('explicit web-search wording runs a web search even when AI is enabled', () => {
  const start = source.indexOf('const commands = [');
  const searches = [];
  const context = vm.createContext({ priorityCommands: [], timerCommand: { regex: /^$/ }, performWebSearch: query => searches.push(query) });
  vm.runInContext(source.slice(start, source.indexOf('\n];', start) + 3) + ';this.commands = commands;', context);
  // matchBuiltIn hands commands the normalized phrase.
  const run = query => { const text = require('../lib/command-phrases').normalize(query, () => null); const command = context.commands.find(c => c.regex.test(text)); if (command) command.handler(text.match(command.regex), text); return command; };
  for (const [query, term] of [['search for cats', 'cats'], ['Search the web for pizza near me.', 'pizza near me'],
    ['search online for cheap flights', 'cheap flights'], ['look up flights to paris?', 'flights to paris'],
    ['google cortana', 'google cortana'], ['google maps', 'google maps'], ['google chrome extensions', 'google chrome extensions'], ['search for what day is it', 'what day is it'],
    ['Hey Cortana, search for cats please', 'cats'], ['could you look up flights to paris?', 'flights to paris']]) {
    searches.length = 0;
    assert.ok(run(query), query);
    assert.deepEqual(searches, [term], query);
  }
  searches.length = 0;
  for (const query of ['why is the sky blue', 'google', 'look up', 'searching for meaning', 'research for my essay',
    'google chrome', 'Google Drive', 'google earth.', 'Google Earth Pro', 'google play games', 'Google Chrome, please']) assert.equal(run(query), undefined, query);
  assert.equal(searches.length, 0);
});

function timerCommandFixture() {
  const code = source.slice(source.indexOf('const timerNumberPattern ='), source.indexOf('const commands ='));
  const calls = [];
  const context = vm.createContext({ startTimer: (...args) => calls.push(args) });
  vm.runInContext(temporal + code, context);
  return { calls, run(query) {
    context.input = query;
    return vm.runInContext('(() => { const match = input.match(timerCommand.regex); if (!match) return false; timerCommand.handler(match); return true; })()', context);
  } };
}

test('timer duration can come before or after timer without losing units or names', () => {
  const fixture = timerCommandFixture();
  for (const [query, expected] of [
    ['set a timer for 15 min', [15, 'min', 900000, '']],
    ['set a 15 min timer', [15, 'min', 900000, '']],
    ['start a fifteen minute timer named Tea', [15, 'minute', 900000, 'Tea']],
    ['set a timer for twenty-five minutes called Fresh Bread', [25, 'minute', 1500000, 'Fresh Bread']],
    ['start a 30 sec timer called Rest', [30, 'sec', 30000, 'Rest']],
    ['SET A TWO HOUR TIMER', [2, 'hour', 7200000, '']],
    ['set a timer about 2 hrs', [2, 'hr', 7200000, '']],
    ['  start a timer for 5 seconds  ', [5, 'second', 5000, '']],
    ['Set timer for five minutes.', [5, 'minute', 300000, '']],
    ['Start five minute timer called Tea', [5, 'minute', 300000, 'Tea']],
    ['set a timer for ninety minutes', [90, 'minute', 5400000, '']],
    ['start a timer for seventy five minutes', [75, 'minute', 4500000, '']],
    ['set a 15-minute timer', [15, 'minute', 900000, '']],
    ['start a fifteen-minute timer', [15, 'minute', 900000, '']],
    ['start a twenty-five-minute timer', [25, 'minute', 1500000, '']],
    ['set a timer for an hour', [1, 'hour', 3600000, '']],
    ['set a timer for a minute', [1, 'minute', 60000, '']],
    ['start an hour timer', [1, 'hour', 3600000, '']],
  ]) {
    assert.equal(fixture.run(query), true, query);
    assert.deepEqual(fixture.calls.at(-1), expected, query);
  }
});

test('timer phrasing does not consume other commands or malformed durations', () => {
  const fixture = timerCommandFixture();
  for (const query of ['what is a 15 min timer', 'cancel my timer', 'set a timer for weather',
    'remind me to set a timer for 15 min', 'set a -5 min timer', 'set a 1.5.2 min timer',
    'set a 15 minute timer for my oven', 'set a 5 day timer', 'set a timer for any minutes', 'set an 15 minute timer', 'set a 5 minute timer named ' + 'a'.repeat(129)]) {
    assert.equal(fixture.run(query), false, query);
  }
  assert.equal(fixture.calls.length, 0);
});

test('a timer confirmation still returns the orb to idle when the timer fires during it', async () => {
  const code = source.slice(source.indexOf('async function startTimer('), source.indexOf('const UNIT_CONVERSIONS ='));
  const spoken = [];
  let finished = 0;
  const element = () => ({ style: {} });
  const context = vm.createContext({
    activeTimerId: null, timerCountdownInterval: null, timerEndTime: null, timerDuration: null, activeTimerLabel: null,
    stopTimerPanelInterval() {}, anim: { goToState() {} }, AnimationState: {},
    ipcRenderer: { invoke: async channel => channel === 'start-timer' ? { success: true, id: 1, endTime: 1000 } : { active: false } },
    speak: (text, callback) => spoken.push(callback), onActionFinished: () => finished++,
    resultsDisplay: { appendChild() {} }, searchBar: {}, windowVisible: false,
    document: { hidden: true, createElement: element, getElementById: element },
    setInterval: () => 0, clearInterval() {},
  });
  vm.runInContext(code, context);
  await vm.runInContext("startTimer(1, 'second', 1000)", context);
  // A ring-until-dismissed or hidden 'timer-fired' clears the timer without speaking.
  vm.runInContext('timerEndTime = null; activeTimerId = null', context);
  spoken[0]();
  assert.equal(finished, 1);
});
