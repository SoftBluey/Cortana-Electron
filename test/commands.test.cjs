const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { localize, plural } = require('../lib/i18n');
const source = fs.readFileSync(require.resolve('../renderer.js'), 'utf8');
const CortanaI18n = require('../lib/i18n');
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
test('tonight, "on <day>" and spoken clock times resolve to the intended time', () => {
  for (const [text, expected] of [
    ['tonight at 9', new Date(2026, 9, 9, 21)],
    ['tonight at 9 pm', new Date(2026, 9, 9, 21)],
    ['3 pm on friday', new Date(2026, 9, 16, 15)],
    ['7 am on monday', new Date(2026, 9, 12, 7)],
    ['seven am', new Date(2026, 9, 10, 7)],
    ['seven a m', new Date(2026, 9, 10, 7)],
    ["seven o'clock", new Date(2026, 9, 10, 7)],
    ['tomorrow at seven pm', new Date(2026, 9, 10, 19)],
    ['seven thirty pm', new Date(2026, 9, 9, 19, 30)],
    ['in an hour', new Date(fixed + 3600000)],
  ]) assert.equal(parse(text)?.getTime(), expected.getTime(), text);
  for (const text of ['seven sixty pm', 'thirteen pm', 'seven junk']) assert.equal(parse(text), null, text);
});

test('reminder text keeps its own prepositions and the time is found wherever it is said', () => {
  const context = vm.createContext({ Date: FixedDate });
  vm.runInContext(temporal, context);
  for (const [input, reminderText, timeText] of [
    ['put the chicken in the oven at 6 pm', 'put the chicken in the oven', '2026-10-09T18:00'],
    ['turn in homework at 5 pm', 'turn in homework', '2026-10-09T17:00'],
    ['check in at the hotel at 3 pm', 'check in at the hotel', '2026-10-09T15:00'],
    ['check in at 3 pm', 'check in', '2026-10-09T15:00'],
    ['move in on saturday', 'move in', '2026-10-10T09:00'],
    ['log on at 9 am', 'log on', '2026-10-10T09:00'],
    ['check in at 3 pm on friday', 'check in', '2026-10-16T15:00'],
    ['pay rent on friday at 9 am', 'pay rent', '2026-10-16T09:00'],
    ['tomorrow at 9 am to call mom', 'call mom', '2026-10-10T09:00'],
    ['call mom at 3 pm on friday', 'call mom', '2026-10-16T15:00'],
    ['call mom at seven pm', 'call mom', '2026-10-09T19:00'],
    ['take out the trash tonight at 9', 'take out the trash', '2026-10-09T21:00'],
    ['go to the gym at 5 pm', 'go to the gym', '2026-10-09T17:00'],
    ['one to one with Sam at 3 pm', 'one to one with Sam', '2026-10-09T15:00'],
    ['1 to 1 with Sam at 3 pm', '1 to 1 with Sam', '2026-10-09T15:00'],
    ['nine to five shift tomorrow at 8 am', 'nine to five shift', '2026-10-10T08:00'],
    ['friday to pay rent', 'pay rent', '2026-10-16T09:00'],
    ['in 2 hours to call mom', 'call mom', '2026-10-09T14:00'],
    ['tomorrow to call mom at 3 pm', 'call mom', '2026-10-10T15:00'],
    ['tonight to take my meds at 10', 'take my meds', '2026-10-09T22:00'],
    ['on friday to pay rent at 9 am', 'pay rent', '2026-10-16T09:00'],
    ['tomorrow at 9 am to meet Sam at the station', 'meet Sam at the station', '2026-10-10T09:00'],
    ['one on one', 'one on one', ''],
    ['call mom in 5', 'call mom in 5', ''],
    ['meet Sam on two', 'meet Sam on two', ''],
    ['call mom next monday at 9 am', 'call mom', '2026-10-12T09:00'],
    ['pay rent on next friday at 9 am', 'pay rent', '2026-10-16T09:00'],
    ['next monday at 9 am', '', '2026-10-12T09:00'],
    ['read what comes next tomorrow at 9', 'read what comes next', '2026-10-10T09:00'],
  ]) {
    context.input = input;
    assert.deepEqual({ ...vm.runInContext('parseReminderRequest(input)', context) }, { reminderText, timeText }, input);
  }
});

function commandFixture(regexStart, globals) {
  const start = source.lastIndexOf('{', source.indexOf('regex: ' + regexStart));
  const context = vm.createContext({ Date: FixedDate, localize, plural, CortanaI18n, ...globals });
  vm.runInContext(temporal, context);
  return { context, command: vm.runInContext('(' + source.slice(start, source.indexOf('\n    }', start) + 6) + ')', context) };
}

test('calendar events keep the title and the whole date', async () => {
  const calls = [], replies = [];
  const { command } = commandFixture('/^(?:schedule|create|add|make) (?:an? |a )?(', {
    assistantRequestGeneration: 0, onActionFinished() {}, formatDateTimeOptions: () => ({}),
    displayAndSpeak: text => replies.push(text),
    ipcRenderer: { invoke: async (channel, data) => { calls.push({ ...data }); return { success: true }; } },
  });
  for (const [query, title, date] of [
    ['schedule meeting for tomorrow at 3 pm', 'meeting', new Date(2026, 9, 10, 15)],
    ['schedule a meeting on friday at 2 pm', 'meeting', new Date(2026, 9, 16, 14)],
    ['add an event for friday at 2 pm', 'event', new Date(2026, 9, 16, 14)],
    ['schedule a call for 3 pm', 'call', new Date(2026, 9, 9, 15)],
    ['schedule a meeting at 3 pm', 'meeting', new Date(2026, 9, 9, 15)],
    ['schedule a meeting with Sam on friday at 2 pm', 'with Sam', new Date(2026, 9, 16, 14)],
    ['schedule a meeting for one to one with Sam at 3 pm', 'one to one with Sam', new Date(2026, 9, 9, 15)],
    ['schedule a meeting for tomorrow to discuss the budget at 3 pm', 'discuss the budget', new Date(2026, 9, 10, 15)],
    ['schedule meeting for next monday at 9 am', 'meeting', new Date(2026, 9, 12, 9)],
    ['schedule a meeting with Sam next friday at 2 pm', 'with Sam', new Date(2026, 9, 16, 14)],
  ]) {
    const match = query.match(command.regex);
    command.handler(match);
    await new Promise(setImmediate);
    assert.deepEqual(calls.at(-1), { title, dateTime: date.toISOString() }, query);
  }
  assert.deepEqual(replies.filter(text => text.startsWith('What time')), []);
  calls.length = 0;
  for (const query of ['schedule a call for one on one', 'schedule a call for 1 on 1', 'schedule a call for 3', 'schedule a call for one']) {
    command.handler(query.match(command.regex));
    await new Promise(setImmediate);
    assert.equal(replies.at(-1), 'What time should I schedule that for?', query);
  }
  assert.deepEqual(calls, []);
});
test('calculator rejects malformed decimals while retaining valid decimal math', () => {
  const code = source.slice(source.indexOf('function calculateResponse('), source.indexOf('async function getWeather('));
  const calculate = input => vm.runInNewContext(code + ';calculateResponse(input)', {
    input, localize, CortanaI18n, createAssistantResponse: (text, options = {}) => ({ text, ...options }),
  });
  for (const value of ['1.2.3 + 4', '2..5', '.', '1 / 0']) assert.equal(calculate(value).isError, true, value);
  for (const [value, expected] of [['.5 + .5', '1'], ['2. * 3', '6'], ['(2+3)*4', '20'], ['-40 + 4', '-36'],
    ['0.1 + 0.2', '0.3'], ['1.1 * 3', '3.3'], ['10 / 3', '3.33333333333333'], ['12 * 3', '36'],
    ['1234567890123 + 1', '1234567890124'], ['987654321 * 12345', '12192592592745'], ['1234567890123456 + 1', '1234567890123457']]) {
    assert.equal(calculate(value).text, `The answer is ${expected}.`);
  }
  const german = vm.runInNewContext(code + ';calculateResponse("0.1 + 0.2")', {
    localize, CortanaI18n: { current: () => 'de', locale: () => 'de' }, createAssistantResponse: text => ({ text }),
  });
  assert.equal(german.text, 'The answer is 0,3.');
});
test('unit labels preserve SI abbreviations and irregular plurals', () => {
  const code = source.slice(source.indexOf('const UNIT_CONVERSIONS ='), source.indexOf('let assistantRequestGeneration ='));
  const context = vm.createContext({ plural }); vm.runInContext(code, context);
  for (const unit of ['m', 'km', 'g', 'kg', 'ml', 'l', 'lb', 'oz']) {
    assert.equal(vm.runInContext(`formatUnitLabel(2000, '${unit}')`, context), unit);
  }
  assert.equal(vm.runInContext("formatUnitLabel(2,'foot')", context), 'feet');
  assert.equal(vm.runInContext("convertUnit(2,'kg','m')", context), null);
  context.CortanaI18n = CortanaI18n;
  assert.equal(vm.runInContext('formatNumber(0.5) + " " + formatNumber(2.345, 2)', context), '0.5 2.35');
  context.CortanaI18n = { current: () => 'de', locale: () => 'de' };
  assert.equal(vm.runInContext('formatNumber(0.5) + " " + formatNumber(2.345, 2)', context), '0,5 2,35');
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
  const context = vm.createContext({ localize, CortanaI18n, createAssistantResponse: (text, options) => ({ text, ...options }) });
  vm.runInContext(temporal + code + evaluator, context);
  for (const [input, answer] of [['4 plus 4', 8], ['What is four plus four?', 8], ['twenty four divided by six', 4],
    ['seven times eight.', 56], ['negative 4 minus two', -6], ['How much is 2.5 multiplied by four?', 10]]) {
    context.input = input;
    assert.equal(vm.runInContext('calculateResponse(matchCalculation(input)).text', context), 'The answer is ' + answer + '.', input);
  }
  for (const [input, answer] of [['12 * 3', 36], ['calculate (2+3)*4', 20], ['1,000 + 1', 1001], ['1 000 + 1', 1001], ['5 - -3', 8], ['what is 9/11', 0.818181818181818],
    ['2000-50-25', 1925], ['1500-20-10', 1470], ['1000/10/2', 50], ['2024-13-01', 2010], ['1899-12-31', 1856],
    ['calculate 10-5-25', -20], ['Compute 2024-12-13', 1999], ['how much is 555-123-4567', -4135], ['calculate 20/10/10', 0.2]]) {
    context.input = input;
    assert.equal(vm.runInContext('calculateResponse(matchCalculation(input)).text', context), 'The answer is ' + answer + '.', input);
  }
  for (const input of ['plus size clothing', 'four plus four lyrics', 'four five plus six', 'times square', 'remind me to calculate four plus four',
    'what is 1984', '2024-12-13', '2024-12-13.', '2024/12/13', '12/25/2024', '12-25-2024', '12/25/24', '25-12-2024', '31/12/99', '2024-1-5',
    '(555) 123-4567', '555-123-4567', '1-800-555-1234', '+1-800-555-1234', '+1 800-555-1234', '1,5 + 1', '2 (3)',
    '2024-12-13!', 'what is 2024-12-13!', '12/25/2024!', '555-123-4567!', '1-800-555-1234!', 'what is 10-5-25']) {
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
    currentAlertCommand: () => null, customActions: [], matchBuiltIn: text => ({ text, matchedCommand: /^open (.+)$/i.test(text) ? {} : undefined }),
    navigator: { onLine: true }, aiEnabled: true, aiApiUrl: 'http://127.0.0.1:11434', isLoopback, PANEL_ICONS: {},
    isLinux: false, webResults: () => [], WINDOWS_SETTINGS: [], ipcRenderer: { invoke: async () => [] }, generateWebSuggestions: async () => [], localize,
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
  const context = vm.createContext({ priorityCommands: [], timerNumberPattern: '[0-9]+', timerCommand: { regex: /^$/ }, CortanaEasterEggs: require('../lib/easter-eggs'), performWebSearch: query => searches.push(query) });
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
    localize, plural, activeTimerId: null, timerCountdownInterval: null, timerEndTime: null, timerDuration: null, activeTimerLabel: null,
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

function routeFixture() {
  const between = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
  const context = vm.createContext({
    CortanaPhrases: require('../lib/command-phrases'), CortanaCommandLanguage: require('../lib/command-language'), CortanaCollections: require('../lib/collections'),
    CortanaAirQuality: require('../lib/air-quality-command'), CortanaWeather: require('../lib/weather-command'), CortanaEasterEggs: require('../lib/easter-eggs'), showMyDay() {}, showTimersPanel() {}, showReminders() {},
  });
  vm.runInContext(temporal + between('function matchCalculation(', 'async function executeAssistantSkill(')
    + between('const priorityCommands =', 'async function startTimer('), context);
  // The same built-in match that typed, spoken and explicit built-in results use.
  return query => { context.input = query; const { matchedSkill, matchedCommand, text } = vm.runInContext('matchBuiltIn(input)', context); return matchedSkill || matchedCommand ? { handler: matchedCommand?.handler, match: matchedCommand?.regex.exec(text) } : null; };
}

test('everyday phrases are not captured by unrelated built-in replies', () => {
  const route = routeFixture();
  for (const query of ['typescript tutorial', 'thanksgiving recipes', 'tyre pressure', 'call me a taxi', 'call me back at 5', 'call me maybe',
    'what version of python should i use', 'who made you cry lyrics',
    'how to say marry me in french', 'retiled github issues', "what's today's news", 'what day is it in tokyo',
    'call me by your name', 'call me after work', 'call me please', "call me Mike when you're done",
    'call me right now', 'call me on skype', 'call me blondie lyrics', 'thank you next', 'thank you notes for teachers',
    'thank you sir lyrics', 'thanks bye lyrics', 'do you want to marry me lyrics', 'who are you again song',
    'thanks great lyrics', 'thank you my friend lyrics']) {
    assert.equal(route(query), null, query);
  }
  const handlerOf = query => route(query)?.handler.toString();
  for (const query of ['thanks', 'thank you so much!', 'ty', 'Thanks, Cortana.', 'thanks for the info', 'thanks a bunch',
    "thanks, that's helpful", 'thanks man', 'thank you kindly', 'thanks for the information',
    'thanks bye', 'thank you good night', 'thanks appreciate it', 'thank you sir', "thank you ma'am", 'thank you thank you',
    'thanks babe', 'thanks very much indeed', 'thank you cortana goodbye', 'thanks great', 'thanks ok', 'thanks you too',
    'thank you my friend', 'thanks thats all', 'thanks im good', 'thanks nevermind']) assert.match(handlerOf(query), /welcome/, query);
  for (const query of ['call me Bluey', 'call me Mary Jane', 'Call me Zoë.', 'call me In-su']) assert.match(handlerOf(query), /rememberName/, query);
  for (const query of ['call me Bluey.', 'call me Bluey, Cortana', 'call me Bluey please', 'call me Bluey now']) assert.equal(route(query).match[1], 'Bluey', query);
  assert.match(handlerOf('what is the date of easter'), /Wikipedia|wiki/i);
  for (const query of ["what is today's date", "what's the date today?", 'what day is it', "what's the date right now",
    "Cortana, what's the date?", 'what is the date and time']) assert.match(handlerOf(query), /getDate/, query);
  for (const query of ['what version are you?', 'app version', 'what is the app version', 'what version of cortana is this',
    "what's your app version", 'what version of the app is this', 'show app version', 'Cortana, what version are you?',
    'what version do you have', "what's your version number", 'what version you are']) assert.match(handlerOf(query), /getAppVersion/, query);
  for (const query of ['who are you?', 'who are you, Cortana?', 'who are you really', 'tell me who made you', 'hey cortana who are you',
    'who are you exactly', 'who are you again', 'Cortana, so who are you']) assert.match(handlerOf(query), /I'm Cortana/, query);
  for (const query of ['will you marry me?', 'cortana would you marry me', 'please marry me', 'will u marry me', 'marry me, Cortana', 'do you want to marry me']) assert.match(handlerOf(query), /flattered/, query);
  for (const query of ['retiled', 'what is retiled', 'tell me about retiled', 'have you heard of retiled']) assert.match(handlerOf(query), /Retiled\?/, query);
});
