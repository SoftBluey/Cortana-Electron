const phrases = require('./eva-phrases.json');

// Only accept complete phrases. Keep apostrophes, digits and word boundaries.
// In particular a phone-equivalent alternate take isn't a substitute for 3100000120.
function key(text) {
  return text.trim().toLowerCase().replace(/’/g, "'").replace(/[.!?]+$/, '')
    .replace(/,/g, ' ').replace(/\s+/g, ' ').replace(/\bokay\b/g, 'ok').replace(/\bcanceled\b/g, 'cancelled');
}
const recordings = new Map(Object.entries(phrases).map(([id, text]) => [key(text), Number(id)]));
const clip = (id, end, start = 0) => ({ id, start, end });

// All cuts are milliseconds in the pinned 16 kHz source. Stop before the
// first phone of the sample value (Tuesday, Camera, dinner date, etc.).
function promptParts(text, prompt) {
  // Alternate spoken wording is only for the corresponding built-in action.
  // Never paraphrase an AI reply, a custom action or a search excerpt.
  if (prompt === 'offline') return [clip(3100000119), clip(3100000120)];
  if (prompt === 'reminder') return [clip(3100000316)];
  if (prompt === 'next') return [clip(3100000261)];
  if (prompt === 'prev') return [clip(3100000262)];
  if (prompt === 'playMusic') return [clip(3100000260)];
  if (prompt === 'noMusic') return [clip(9200000730)];
  if (prompt === 'mute') return [clip(9310000102)];
  if (prompt === 'cancelTimer') return [clip(3100000019)];
  if (prompt === 'updateReminder') return [clip(3100000493)];
  if (prompt === 'myDayEmpty') return [clip(3700000020)];
  if (prompt === 'confirmShutdown') return [clip(9310000077)];
  if (prompt === 'restarting') return [clip(9310000134)];

  if (prompt === 'timer') return [clip(3100000162), { text }];
  if (prompt === 'results') return [clip(3100000058), { text }];
  if (prompt === 'myDay') return [clip(3100000081), { text }];

  const full = recordings.get(key(text));
  if (full) return [clip(full)];

  // The example 12 PM is between the "s" and "r" phones. Reuse both sides.
  const clock = /^It['’]s (\d{1,2}(?::\d\d|(?: (?:oh )?\d{1,2})? [AP] M)) right now[.!]?$/i.exec(text);
  if (clock) return [clip(3100000513, 485), { text: clock[1], join: true }, { ...clip(3100000513, undefined, 1655), join: true }];

  const prefixes = [
    [/^The time is (.+)$/i, clip(3100000516, 1190)],
    [/^Today['’]s date is (.+)$/i, clip(3100000519, 1440)],
    [/^Today is (.+)$/i, clip(3100000517, 1140)],
    [/^I['’]ve set your alarm for (.+)$/i, clip(3100000024, 1625)],
    [/^Your alarm is set for (.+)$/i, clip(3100000021, 2640, 985)],
    [/^OK(?:ay)?[.,]? I['’]ll remind you to (.+)$/i, clip(3100000311, 2040)],
    [/^OK(?:ay)?,? opening (.+)$/i, clip(3100000373, 1440)],
    [/^Opening (.+)$/i, clip(3100000373, 1440, 750)],
    [/^Searching for (.+)$/i, clip(3100000508, 1220)],
    [/^I['’]ve set the volume to (.+)$/i, clip(9300000179, 2110)],
  ];
  if (prompt === 'volume') prefixes.push([/^Volume set to (\d+ percent\.)$/, clip(9300000179, 2110)]);
  if (prompt === 'clock') prefixes.push([/^The local time is (.+)$/, clip(3100000516, 1190)]);
  if (prompt === 'alarmSet') prefixes.push([/^Alarm set for (.+)$/i, clip(3100000021, 2640, 985)]);
  for (const [pattern, prefix] of prefixes) {
    const value = pattern.exec(text)?.[1];
    if (value && /[\p{L}\p{N}]/u.test(value)) return [prefix, { text: value, join: true }];
  }

  // Keep one continuous native synthesis for the unknown middle, even with
  // several sentences. Never split a decimal, URL or abbreviation into words.
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z])/);
  if (sentences.length > 1 && sentences.length <= 8) {
    const before = [], after = [];
    while (sentences.length && recordings.has(key(sentences[0]))) before.push(clip(recordings.get(key(sentences.shift()))));
    while (sentences.length && recordings.has(key(sentences.at(-1)))) after.unshift(clip(recordings.get(key(sentences.pop()))));
    if (before.length || after.length) {
      return [...before, ...(sentences.length ? [{ text: sentences.join(' ') }] : []), ...after];
    }
  }
  return [];
}

module.exports = { promptParts };
