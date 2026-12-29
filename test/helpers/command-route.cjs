// Routes a query through the real renderer.js grammar and describes the handler it reaches,
// without running any side effects. Handlers run against recording stubs instead of IPC and DOM.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const CortanaI18n = require('../../lib/i18n');
const CortanaCommandLanguage = require('../../lib/command-language');
const CortanaEasterEggs = require('../../lib/easter-eggs');
const CortanaPhrases = require('../../lib/command-phrases');
const CortanaAlerts = require('../../lib/alerts');
const CortanaLists = require('../../lib/lists');
const CortanaCollections = require('../../lib/collections');
const CortanaWeather = require('../../lib/weather-command');
const CortanaAirQuality = require('../../lib/air-quality-command');

const source = fs.readFileSync(path.join(__dirname, '../../renderer.js'), 'utf8');
function between(from, to) {
  const start = source.indexOf(from), end = source.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error(`renderer.js no longer contains ${from} ... ${to}`);
  return source.slice(start, end);
}

// Friday 9 October 2026, 12:00 local time, the same clock as test/commands.test.cjs.
const DEFAULT_NOW = new Date(2026, 9, 9, 12, 0, 0, 0).getTime();
let now = DEFAULT_NOW;
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
}

const calls = [];
const record = name => (...args) => { calls.push([name, ...args]); };
const context = vm.createContext({
  isLinux: true, useWindowsClock: true,
  Date: FixedDate, CortanaI18n, CortanaCommandLanguage, CortanaEasterEggs, localize: CortanaI18n.localize, plural: CortanaI18n.plural, CortanaPhrases, CortanaAlerts, CortanaLists, CortanaCollections, CortanaWeather, CortanaAirQuality,
  activeAlert: null, actOnAlert: command => { calls.push(['alert', command]); return Promise.resolve(); }, setAlertListening() {},
  // Never settles, so async handlers stop at their first IPC call.
  ipcRenderer: { invoke: (...args) => { calls.push(['invoke', ...args]); return new Promise(() => {}); }, send: record('send') },
  displayAndSpeak: record('say'), onActionFinished() {}, speak() {}, playCue() {}, drumrollSound: {},
  notebookData: { profile: { name: '', weatherCity: '' } }, isBusy: false, assistantRequestGeneration: 0, activeTimerId: null,
  handleListCommand: record('list'), handleCollectionCommand: record('collection'), showMyDay: record('my-day'),
  rememberName: record('name'), openNotebook: record('notebook'), selectNotebookPage: record('page'),
  requestItemReminder: record('item-reminder'), showReminders: record('reminders'), showReminderUI: record('reminder-ui'), getWeather: record('weather'), getAirQuality: record('air-quality'),
  getDate: record('date'), getJoke: () => '', getAppVersion: record('version'), startTimer: record('timer'),
  cancelNamedTimer: record('cancel-timer'), showTimersPanel: record('timers'), handleOpenApplication: record('open'),
  performWebSearch: record('web'), formatDateTimeOptions: () => ({}),
  navigator: { onLine: true }, anim: { goToState() {} }, AnimationState: {}, unclearPlaceReply: 'unclear-place',
  resultsDisplay: { appendChild() {}, replaceChildren() {} }, document: { createElement: () => ({ style: {} }) },
});
vm.runInContext([
  between('function matchCalculation(', 'async function executeAssistantSkill('),
  between('const temporalNumberWords =', 'let savingReminder ='),
  between('function parseRecurringRequest(', 'async function showMyDay('),
  between('const priorityCommands =', 'async function startTimer('),
  between('const UNIT_CONVERSIONS =', 'let assistantRequestGeneration ='),
  between('function handleAlertQuery(', 'function validateAndApplyActionFormState('),
  ';this.grammar = { priorityCommands, commands, assistantSkills };',
].join('\n'), context);
const { priorityCommands, commands, assistantSkills } = context.grammar;

// Each id names the command its probe reaches. A probe that stops reaching a distinct command fails at load.
const probes = [
  ['volume-set', 'set volume to 50'], ['volume-status', 'volume status'], ['list', 'add milk to my shopping list'],
  ['collection', 'create a recipes collection'], ['my-day', 'my day'], ['name:ask', "what's my name"], ['name:set', 'call me Sam'],
  ['open-folder', 'open documents'], ['notebook', 'notebook'], ['notebook:page', 'show notes'], ['drum-roll', 'drum roll'],
  ['reminders:show', 'show reminders'], ['reminder', 'remind me to stretch'], ['reminder:ask', 'remind me'], ['air-quality', 'air quality in Chicago'], ['weather', 'my weather'],
  ['date', 'what is the date'], ['joke', 'tell me a joke'], ['retiled', 'retiled'], ['version', 'app version'],
  ['who-are-you', 'who are you'], ['are-you-official', 'are you official'], ['help', 'help'], ['marry-me', 'marry me'],
  ['hide-a-body', 'hide a body'], ['easter-egg', 'what are you wearing'], ['timer', 'set a timer for 5 minutes'], ['timer:cancel', 'cancel timer'],
  ['alarm:dismiss', 'dismiss the alarm'],
  ['timer:number', 'stop timer two'], ['timer:ringing', 'which timer is ringing'],
  ['timers:show', 'show timers'], ['alarm', 'set an alarm for 7 am'], ['mute', 'mute'], ['volume-up', 'volume up'],
  ['volume-down', 'volume down'], ['media-play', 'play'], ['media-next', 'next track'], ['media-previous', 'previous track'],
  ['now-playing', 'what song is playing'], ['media-stop', 'stop'], ['lock', 'lock computer'], ['shutdown', 'shut down computer'], ['shutdown:confirm', 'yes, shut down'],
  ['restart', 'restart computer'], ['restart:confirm', 'yes, restart'], ['sign-out', 'sign out'],
  ['convert-temperature', '100 c to f'], ['convert-unit', '5 km to miles'],
  ['calendar-upcoming', 'show my calendar'], ['google-sync', 'sync my google account'], ['google-backup', 'back up my settings'],
  ['calendar-event', 'schedule meeting for 3 pm'],
  ['calendar-delete', 'remove calendar event dentist'],
  ['open-app', 'open notepad'], ['wikipedia', 'who is Ada Lovelace'], ['how-are-you', 'how are you'], ['thanks', 'thanks'],
  ['goodbye', 'bye'], ['hello-world', 'hello world'], ['hello', 'hello'],
];
const ids = new Map();
for (const [id, probe] of probes) {
  const command = commands.find(c => c.regex.test(CortanaPhrases.normalize(probe, context.parseTemporalNumberWords)));
  if (!command || ids.has(command)) throw new Error(`Probe for ${id} no longer reaches its own command: ${probe}`);
  ids.set(command, id);
}

const called = name => calls.find(call => call[0] === name)?.slice(1);
const invoked = channel => calls.find(call => call[0] === 'invoke' && call[1] === channel)?.[2];
const local = iso => context.formatDateTimeForInput(new FixedDate(iso));
const said = () => called('say')?.[0];
const describe = {
  'volume-set': () => ({ args: { level: invoked('media-control').level } }),
  list: () => {
    const { action, name, text } = CortanaLists.parse(called('list')[0]);
    return { name: 'list:' + action, args: { list: name, ...(text !== undefined && { item: text }) } };
  },
  collection: () => {
    const { action, name, text } = CortanaCollections.parse(called('collection')[0]);
    return { name: 'collection:' + action, args: { ...(name !== undefined && { collection: name }), ...(text !== undefined && { item: text }) } };
  },
  'name:set': () => ({ args: { name: called('name')[0] } }),
  'open-folder': () => ({ args: { folder: invoked('open-local-folder') } }),
  'notebook:page': () => ({ args: { page: called('page')[0] } }),
  reminder: () => {
    if (called('item-reminder')) {
      const [item, collection, when] = called('item-reminder');
      return { name: 'item-reminder', args: { item, collection, when } };
    }
    const { initialText, initialTime, initialRecurrence } = called('reminder-ui')[0];
    return { args: { text: initialText, when: initialTime || null, ...(initialRecurrence && { recurrence: initialRecurrence }) } };
  },
  weather: text => ({ args: CortanaWeather.parse(text) }),
  'air-quality': text => ({ args: CortanaAirQuality.parse(text) }),
  timer: () => { const [, , ms, label] = called('timer'); return { args: { ms, label: label || null } }; },
  'timer:cancel': () => ({ args: { label: called('cancel-timer')[0] || null } }),
  alarm: () => { const alarm = invoked('set-reminder'); return { args: { when: alarm ? local(alarm.reminderTime) : null } }; },
  mute: () => ({ name: invoked('media-control') }),
  'media-play': () => ({ name: 'media-' + invoked('media-control') }),
  'convert-temperature': () => ({ args: { answer: said() } }),
  'convert-unit': () => ({ args: { answer: said() } }),
  'calendar-event': () => {
    const event = invoked('create-calendar-event');
    return { args: event ? { title: event.title, when: local(event.dateTime) } : { title: null, when: null } };
  },
  'open-app': () => ({ args: { app: called('open')[0] } }),
  wikipedia: () => ({ args: { topic: invoked('wikipedia-lookup') } }),
};

// options.now: the clock for relative times (Date, ms or date string). options.activeAlert: an alert is ringing.
// language: route as if the app ran in that language (translations are not loaded; replies stay English).
function route(query, { now: at = DEFAULT_NOW, activeAlert = false, language = 'en' } = {}) {
  CortanaI18n.use({}, language);
  try { return routeIn(query, at, activeAlert); } finally { CortanaI18n.use({}, 'en'); }
}

function routeIn(query, at, activeAlert) {
  now = new Date(at).getTime();
  calls.length = 0;
  context.activeAlert = activeAlert ? { id: 1 } : null;
  if (context.handleAlertQuery(query)) {
    const { action, minutes } = called('alert')[0];
    return { kind: 'alert', name: 'alert:' + action, args: action === 'snooze' ? { minutes } : {} };
  }
  const { text, matchedSkill, matchedCommand } = context.matchBuiltIn(query);
  if (matchedSkill) {
    const { skill, context: found } = matchedSkill;
    if (skill === assistantSkills[1]) return { kind: 'skill', name: 'calculator', args: { expression: found.expression } };
    return found.kind === 'location' ? { kind: 'skill', name: 'time-in', args: { location: found.location } } : { kind: 'skill', name: 'time', args: {} };
  }
  if (!matchedCommand) return { kind: 'none', name: null, args: {} };
  const id = ids.get(matchedCommand);
  if (!id) throw new Error(`Unnamed command matched ${JSON.stringify(text)}; add a probe for it`);
  matchedCommand.handler(text.match(matchedCommand.regex), text);
  const result = describe[id]?.(text) || {};
  return { kind: priorityCommands.includes(matchedCommand) ? 'priority' : 'command', name: result.name || id, args: result.args || {} };
}

module.exports = { route, DEFAULT_NOW };
