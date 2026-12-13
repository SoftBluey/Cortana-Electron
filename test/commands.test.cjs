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

function routeFixture() {
  const between = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
  const context = vm.createContext({
    CortanaPhrases: require('../lib/command-phrases'), CortanaCollections: require('../lib/collections'),
    CortanaWeather: require('../lib/weather-command'), showMyDay() {}, showTimersPanel() {}, showReminders() {},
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
