(function(root, factory) {
  const language = factory();
  if (typeof module === 'object' && module.exports) module.exports = language;
  else (root.CortanaCommandLanguages = root.CortanaCommandLanguages || {})[language.code] = language;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  // German (Germany), informal "du" as in Microsoft's German Cortana. Rewrites the command frame into the
  // canonical English of the built-in grammar and keeps user content (names, items, titles, cities) as typed.

  // Frame words also match when typed without umlauts or ß ("fuer", "fur", "schliessen").
  const fold = source => source.replace(/ä/g, '(?:ä|ae|a)').replace(/ö/g, '(?:ö|oe|o)').replace(/ü/g, '(?:ü|ue|u)').replace(/ß/g, '(?:ß|ss)');
  // Lowercase ASCII spelling for number and time words: "Fünf", "fuenf" and "funf" all become "funf".
  const plain = text => String(text).toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss').replace(/([aou])e/g, '$1');
  const pad = value => String(value).padStart(2, '0');

  // Numbers: digits or German words up to 999 ("einundzwanzig", "zweihundertfünfzig", "zwo").
  const SMALL = { null: 0, ein: 1, eins: 1, eine: 1, einen: 1, einem: 1, einer: 1, eines: 1, zwei: 2, zwo: 2, drei: 3, vier: 4, funf: 5,
    sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwolf: 12, dreizehn: 13, vierzehn: 14, funfzehn: 15, sechzehn: 16,
    siebzehn: 17, achtzehn: 18, neunzehn: 19, zwanzig: 20, dreissig: 30, vierzig: 40, funfzig: 50, sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90 };
  const UNIT = 'ein|zwei|zwo|drei|vier|fünf|sechs|sieben|acht|neun';
  const TEN = 'zwanzig|dreißig|vierzig|fünfzig|sechzig|siebzig|achtzig|neunzig';
  const BELOW = `(?:${UNIT})und(?:${TEN})|${TEN}|zehn|elf|zwölf|dreizehn|vierzehn|fünfzehn|sechzehn|siebzehn|achtzehn|neunzehn|eins|eine[mnrs]?|${UNIT}|null`;
  const NUM = `(?:\\d+|(?:${UNIT})?hundert(?:und)?(?:${BELOW})?|${BELOW})`;
  function below100(word) {
    if (Object.hasOwn(SMALL, word)) return SMALL[word];
    const m = word.match(/^([a-z]+?)und([a-z]+)$/);
    const unit = m && SMALL[m[1]], ten = m && SMALL[m[2]];
    return m && unit >= 1 && unit <= 9 && ten >= 20 && ten % 10 === 0 ? unit + ten : null;
  }
  function number(text) {
    const word = plain(text).replace(/[\s-]+/g, '');
    if (/^\d+$/.test(word)) return Number(word);
    const m = word.match(/^(?:([a-z]*?)hundert(?:und)?)?([a-z]*)$/);
    if (!m || !word) return null;
    if (!word.includes('hundert')) return below100(word);
    const hundreds = m[1] ? below100(m[1]) : 1, rest = m[2] ? below100(m[2]) : 0;
    return hundreds >= 1 && hundreds <= 9 && rest !== null ? hundreds * 100 + rest : null;
  }
  // Digits with a German decimal comma, "minus 4", or number words; returns an English digit string.
  function decimal(text) {
    const value = String(text).trim();
    const negative = /^(?:-|minus )/i.test(value), body = value.replace(/^(?:-|minus )\s*/i, '');
    let digits;
    if (/^\d{1,3}(?:\.\d{3})+$/.test(body)) digits = body.replace(/\./g, '');
    else if (/^\d+(?:[.,]\d+)?$/.test(body)) digits = body.replace(',', '.');
    else { const n = number(body); if (n === null) return null; digits = String(n); }
    return (negative ? '-' : '') + digits;
  }

  // Durations: "5 Minuten", "einer halben Stunde", "anderthalb Stunden", "1 Stunde und 30 Minuten".
  const UNIT_SECONDS = [[/^sek/, 1], [/^min/, 60], [/^st/, 3600], [/^tag/, 86400], [/^woch/, 604800]];
  const PIECE = /(?:eine[rn]? |ne[rn]? )?(halben?|viertel|dreiviertel) ?stunde|(anderthalb|[a-z]*einhalb) (stunden?|minuten?)|(\d+(?:[.,]\d+)?|[a-z]+)[ -](sekunden?|sek|minuten?|min|stunden?|std|tagen?|tage?|wochen?)/y;
  function seconds(text) {
    const t = plain(text).replace(/\b(std|min|sek)\./g, '$1').replace(/(?:,? und|,) /g, ' ').replace(/\s+/g, ' ').trim();
    let total = 0, index = 0;
    while (index < t.length) {
      PIECE.lastIndex = index;
      const m = PIECE.exec(t);
      if (!m || (t[PIECE.lastIndex] && t[PIECE.lastIndex] !== ' ')) return null;
      if (m[1]) total += { halbe: 1800, halben: 1800, viertel: 900, dreiviertel: 2700 }[m[1]];
      else if (m[2]) {
        const whole = m[2] === 'anderthalb' || m[2] === 'einhalb' ? 1 : number(m[2].replace(/einhalb$/, ''));
        if (whole === null) return null;
        total += (whole + 0.5) * (m[3].startsWith('min') ? 60 : 3600);
      } else {
        const amount = /^\d/.test(m[4]) ? Number(m[4].replace(',', '.')) : number(m[4]);
        if (amount === null) return null;
        total += amount * UNIT_SECONDS.find(([pattern]) => pattern.test(m[5]))[1];
      }
      index = PIECE.lastIndex + 1;
    }
    return total > 0 && Number.isInteger(total) ? total : null;
  }
  function amount(total, units = [[86400, 'day'], [3600, 'hour'], [60, 'minute'], [1, 'second']]) {
    const [size, name] = units.find(([unit]) => total % unit === 0);
    return `${total / size} ${name}${total === size ? '' : 's'}`;
  }

  // Days and clock times. when() reads a whole phrase ("morgen um halb acht", "am Montag um 7 Uhr abends",
  // "in 20 Minuten", "jeden Tag um 8") or returns null.
  const WEEKDAYS = { montag: 'monday', dienstag: 'tuesday', mittwoch: 'wednesday', donnerstag: 'thursday', freitag: 'friday', samstag: 'saturday', sonnabend: 'saturday', sonntag: 'sunday' };
  // Parts of the day without a clock follow the app's defaults: 09:00 for a day, 21:00 for tonight.
  const PART_HOURS = { fruh: 9, morgen: 9, morgens: 9, vormittag: 10, vormittags: 10, mittag: 12, mittags: 12, nachmittag: 15, nachmittags: 15, abend: 21, abends: 21, nacht: 21, nachts: 21 };
  const WD = Object.keys(WEEKDAYS).join('|'), PARTS = Object.keys(PART_HOURS).join('|');
  const DAY = new RegExp(`^(?:(?:am|diesen|kommenden|nachsten|nachste woche) (${WD})|(heute|heut|ubermorgen|morgen|${WD}))(${PARTS})?(?= |$)`);
  const PART = new RegExp(`^(?:in der |am |gegen )?(${PARTS})(?= |$)`);
  const RECURRENCE = new RegExp(`^(?:jeden (tag|werktag|wochentag|morgen|mittag|abend|${WD})|jede woche am (${WD})|(taglich)|(werktags|an (?:werktagen|wochentagen)|(?:von )?montags? bis freitags?)|(${WD})s)(?= |$)`);
  const H = '(\\d{1,2}|[a-z]+)';
  const earlier = hour => hour - 1 || 12;
  const CLOCKS = [
    [/^(\d{1,2})[:.](\d{2})(?: uhr)?/, m => [+m[1], +m[2]]],
    [new RegExp(`^${H} uhr ${H}`), m => /^ein[emnrs]?$/.test(m[2]) && m[2] !== 'eins' ? null : [number(m[1]), number(m[2])]],
    [new RegExp(`^${H} uhr`), m => [number(m[1]), 0]],
    [/^mitternacht/, () => [0, 0]],
    [new RegExp(`^halb ${H}`), m => [earlier(number(m[1])), 30]],
    [new RegExp(`^viertel nach ${H}`), m => [number(m[1]), 15]],
    [new RegExp(`^(?:viertel vor|dreiviertel) ${H}`), m => [earlier(number(m[1])), 45]],
    [new RegExp(`^viertel ${H}`), m => [earlier(number(m[1])), 15]],
    [new RegExp(`^${H} (?:minuten )?(nach|vor) (halb )?${H}`), m => {
      const minutes = number(m[1]), hour = number(m[4]);
      if (m[3]) return [earlier(hour), m[2] === 'nach' ? 30 + minutes : 30 - minutes];
      return m[2] === 'nach' ? [hour, minutes] : [earlier(hour), 60 - minutes];
    }],
  ];
  const BARE = [[new RegExp(`^${H} ${H}`), m => [number(m[1]), number(m[2])]], [new RegExp(`^${H}`), m => [number(m[1]), 0]]];
  function clockAt(text, bare) {
    const lead = text.match(/^(?:(?:um|gegen|ab) )?(?:punkt )?/)[0], rest = text.slice(lead.length);
    for (const [pattern, read] of lead || bare ? [...CLOCKS, ...BARE] : CLOCKS) {
      const m = rest.match(new RegExp(pattern.source + '(?: uhr)?(?= |$)'));
      const value = m && read(m);
      if (value && value.every(part => Number.isInteger(part) && part >= 0) && value[1] < 60) return { length: lead.length + m[0].length, value };
    }
    return null;
  }
  function when(text, { bare = false } = {}) {
    let t = plain(text).replace(/:|,(?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) return null;
    const relative = t.match(/^in (.+)$/);
    if (relative) { const total = seconds(relative[1]); return total ? { relative: total } : null; }
    const w = {};
    while (t) {
      let m, length;
      if (!w.day && !w.recurrence && (m = t.match(DAY))) { w.day = m[1] || m[2]; w.part = m[3]; length = m[0].length; }
      else if (!w.part && (m = t.match(PART))) { w.part = m[1]; length = m[0].length; }
      else if (!w.day && !w.recurrence && (m = t.match(RECURRENCE))) {
        const every = m[1] || m[2] || m[5];
        w.recurrence = m[3] || /^(?:tag|morgen|mittag|abend)$/.test(every) ? 'day' : m[4] || /^(?:werk|woche)/.test(every) ? 'weekday' : every;
        if (/^(?:morgen|mittag|abend)$/.test(m[1])) w.part = m[1];
        length = m[0].length;
      } else if (!w.clock && (m = clockAt(t, bare))) { w.clock = m.value; length = m.length; }
      else return null;
      t = t.slice(length).trim();
    }
    let [hour, minute] = w.clock || [PART_HOURS[w.part] ?? 9, 0];
    if (w.clock && w.part) {
      if (/^(?:nachmittag|abend)/.test(w.part) && hour < 12) hour += 12;
      else if (/^nacht/.test(w.part)) hour = hour === 12 ? 0 : hour >= 6 && hour < 12 ? hour + 12 : hour;
      else if (/^mittag/.test(w.part) && hour >= 1 && hour <= 5) hour += 12;
    }
    const at = `at ${pad(hour)}:${pad(minute)}`;
    if (w.recurrence) return { recurrence: w.recurrence === 'day' ? 'every day' : w.recurrence === 'weekday' ? 'every weekday' : 'every ' + WEEKDAYS[w.recurrence], at };
    // "übermorgen" is never today, so the weekday two days ahead names it exactly.
    const weekday = w.day === 'ubermorgen' ? ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][(new Date().getDay() + 2) % 7] : WEEKDAYS[w.day];
    const day = /^heut/.test(w.day) || (!w.day && !w.clock) ? 'today' : w.day === 'morgen' ? 'tomorrow' : w.day ? 'on ' + weekday : '';
    return { at: (day ? day + ' ' : '') + at };
  }
  const english = w => w.relative ? 'in ' + amount(w.relative) : w.at;
  // Finds the longest time phrase anywhere in a sentence: "daran, morgen um 9 die Bank anzurufen".
  function findWhen(text, options) {
    const words = text.split(' ');
    for (let size = Math.min(words.length, 9); size >= 1; size--) {
      for (let start = 0; start + size <= words.length; start++) {
        const w = when(words.slice(start, start + size).join(' '), options);
        if (w) return { w, rest: [...words.slice(0, start), ...words.slice(start + size)].join(' ').replace(/\s*,\s*$/, '').trim() };
      }
    }
    return { w: null, rest: text };
  }

  // "daran, die Bank anzurufen" → "die Bank anrufen"; "dass ich Milch kaufen muss" → "Milch kaufen".
  const SEPARABLE = 'ab|an|auf|aus|raus|rein|runter|rauf|hoch|bei|ein|fest|fort|frei|her|heraus|herein|hin|hinein|los|mit|nach|nieder|um|vor|vorbei|weg|weiter|wieder|zu|zurück|zusammen|durch';
  function infinitive(text) {
    return text.trim().replace(/^[,:]\s*|\s*[,:]$/g, '').replace(/^(?:daran|dran)\b,?\s*|,?\s*\b(?:daran|dran)$/giu, '').trim()
      .replace(/^dass (?:ich|wir) (.+?)(?: (?:muss|müssen|soll|sollte|sollen|will|wollen|möchte|darf|kann))?$/iu, '$1')
      .replace(/ zu (\p{L}+n)$/u, ' $1')
      .replace(new RegExp(`(^| )(${SEPARABLE})zu(\\p{L}+n)$`, 'iu'), '$1$2$3')
      .replace(/^zu (\p{L}+n)$/u, '$1').trim();
  }

  function listName(ref) {
    const r = ref.trim().replace(/^(?:meine[mnrs]?|mein|die|der|den|dem|das|unsere[mnrs]?|deine[mnrs]?) /iu, '').replace(/^[„"“](.+)[“"”]$/u, '$1');
    if (/^(?:aufgaben(?:liste)?|to-?do(?:-?liste)?s?|todo-?liste|todos)$/iu.test(r)) return 'tasks';
    const named = r.match(/^liste (?:namens |mit (?:dem )?namen |genannt )?[„"“]?(.+?)[“"”]?$/iu);
    if (named) return /^(?:mit|für|fuer|fur|von|über|ueber|uber|der|die|das|aller|zu|zum|zur|ohne|aus)\b/iu.test(named[1]) ? null : named[1];
    return /^\p{L}[\p{L}\d-]*liste$/iu.test(r) ? r : null;
  }
  function collectionName(ref) {
    const r = ref.trim().replace(/^(?:meine[mnrs]?|mein|die|der|den|dem|das|unsere[mnrs]?) /iu, '');
    const named = r.match(/^sammlung:? (?:namens |mit (?:dem )?namen |genannt )?[„"“]?(.+?)[“"”]?$/iu);
    if (named) return { name: named[1], called: true };
    return /^\p{L}[\p{L}\d-]*sammlung$/iu.test(r) ? { name: r } : null;
  }
  const APPS = { editor: 'notepad', texteditor: 'notepad', rechner: 'calculator', taschenrechner: 'calculator', einstellungen: 'settings',
    'windows-einstellungen': 'settings', systemsteuerung: 'control panel', 'task-manager': 'task manager', taskmanager: 'task manager',
    'datei-explorer': 'file explorer', dateiexplorer: 'file explorer', eingabeaufforderung: 'command prompt', 'snipping tool': 'snipping tool' };
  const APP_NAMES = Object.fromEntries(Object.entries(APPS).map(([name, app]) => [plain(name), app]));
  const FOLDERS = { dokumente: 'documents', downloads: 'downloads', bilder: 'pictures', musik: 'music', videos: 'videos', desktop: 'desktop',
    schreibtisch: 'desktop', 'personlicher ordner': 'home', 'personlichen ordner': 'home', 'personliche ordner': 'home', benutzerordner: 'home', home: 'home', 'home-ordner': 'home', homeordner: 'home', 'eigene dateien': 'home' };
  const FOLDER = 'dokumente|downloads|bilder|musik|videos|desktop|schreibtisch|persönliche[nr]? ordner|benutzerordner|home|eigene dateien';
  const UNIT_NAMES = [[/^(?:grad(?: celsius)?|°c?|c|celsius)$/, 'celsius'], [/^(?:grad fahrenheit|°f|f|fahrenheit)$/, 'fahrenheit'], [/^(?:k|kelvin|grad kelvin)$/, 'kelvin'],
    [/^(?:mm|millimetern?)$/, 'millimeters'], [/^(?:cm|zentimetern?)$/, 'centimeters'], [/^(?:km|kilometern?)$/, 'kilometers'], [/^(?:m|metern?)$/, 'meters'],
    [/^(?:zoll|inch(?:es)?)$/, 'inches'], [/^(?:fuss|feet|foot|ft)$/, 'feet'], [/^(?:yards?|yd)$/, 'yards'], [/^(?:meilen?|miles?|mi)$/, 'miles'],
    [/^(?:mg|milligramm)$/, 'milligrams'], [/^(?:kg|kilo|kilogramm)$/, 'kilograms'], [/^(?:g|gramm)$/, 'grams'], [/^(?:oz|unzen?)$/, 'ounces'],
    [/^(?:lbs?|pfund)$/, 'pounds'], [/^(?:ml|millilitern?)$/, 'milliliters'], [/^(?:l|litern?)$/, 'liters'], [/^(?:gal|gallonen?)$/, 'gallons']];
  const UNITS = 'grad celsius|grad fahrenheit|grad kelvin|grad|°c|°f|°|celsius|fahrenheit|kelvin|millimetern?|mm|zentimetern?|cm|kilometern?|km|metern?|m|zoll|inch|inches|fuß|fuss|feet|foot|ft|yards?|yd|meilen?|miles?|mi|milligramm|mg|kilogramm|kilo|kg|gramm|g|unzen?|oz|pfund|lbs?|millilitern?|ml|litern?|l|gallonen?|gal|c|f|k';
  const unitName = raw => (UNIT_NAMES.find(([pattern]) => pattern.test(plain(raw))) || [])[1];
  const TEMPERATURES = ['celsius', 'fahrenheit', 'kelvin'];
  function convert(value, from, to) {
    const n = decimal(value), a = unitName(from), b = unitName(to);
    if (n === null || !a || !b) return null;
    if (TEMPERATURES.includes(a) && TEMPERATURES.includes(b)) return `convert ${n} ${a} to ${b}`;
    return TEMPERATURES.includes(a) || TEMPERATURES.includes(b) || n.startsWith('-') ? null : `${n} ${a} to ${b}`;
  }
  const OPERATORS = [[/^(?:plus|\+)$/, 'plus'], [/^(?:minus|weniger|-)$/, 'minus'], [/^(?:mal|x|×|\*|multipliziert mit|malgenommen mit)$/, 'times'],
    [/^(?:geteilt durch|dividiert durch|durch|\/|:|÷)$/, 'divided by']];
  const TOKEN = /\s*(geteilt durch|dividiert durch|multipliziert mit|malgenommen mit|\d+(?:[.,]\d+)*|\p{L}+|[-+*/:×÷()])/uy;
  function calculation(expression) {
    const tokens = [];
    TOKEN.lastIndex = 0;
    let m;
    while (TOKEN.lastIndex < expression.length && (m = TOKEN.exec(expression))) tokens.push(m[1]);
    if (TOKEN.lastIndex < expression.trim().length || !tokens.length) return null;
    // Plain digits and symbols already work in English; only German words and decimal commas need rewriting.
    if (tokens.every(token => /^(?:\d+(?:\.\d+)?|[-+*/()])$/.test(token))) return expression.trim();
    if (tokens.includes('(') || tokens.includes(')')) {
      const symbols = tokens.map(token => /^[()]$/.test(token) ? token : decimal(token) ?? { plus: '+', minus: '-', times: '*', 'divided by': '/' }[(OPERATORS.find(([p]) => p.test(plain(token))) || [])[1]]);
      return symbols.every(Boolean) ? symbols.join(' ') : null;
    }
    const words = [];
    let expectNumber = true, numbers = 0;
    for (const token of tokens) {
      const operator = (OPERATORS.find(([pattern]) => pattern.test(plain(token))) || [])[1];
      if (expectNumber && operator === 'minus') { words.push('negative'); continue; }
      if (expectNumber) {
        const value = decimal(token);
        if (value === null) return null;
        words.push(value); numbers++; expectNumber = false;
      } else {
        if (!operator) return null;
        words.push(operator); expectNumber = true;
      }
    }
    return numbers >= 2 && !expectNumber ? words.join(' ') : null;
  }

  function reminder(body, ask) {
    const text = body.trim().replace(/^[,:]\s*/, '');
    if (!text || /^(?:an )?(?:etwas|was)$/iu.test(text)) return ask;
    const { w, rest } = findWhen(text);
    const what = infinitive(rest).replace(/^(?:an|ans) /iu, '');
    if (w && w.recurrence) return what ? `remind me to ${what} ${w.recurrence} ${w.at}` : null;
    if (!w) return what ? `remind me to ${what}` : ask;
    return what ? `remind me ${english(w)} to ${what}` : `remind me ${english(w)}`;
  }
  function calendar(type, body) {
    const types = { meeting: 'a meeting', besprechung: 'a meeting', termin: 'an appointment', kalendereintrag: 'an appointment', eintrag: 'an appointment',
      ereignis: 'an event', veranstaltung: 'an event', event: 'an event', anruf: 'a call', telefonat: 'a call' };
    const kind = types[plain(type)] || 'an appointment';
    const { w, rest } = findWhen((body || '').trim().replace(/^:\s*/, '').replace(/ (?:ein|eintragen)(?=:)/iu, ''));
    if (w && w.recurrence) return null;
    let title = rest.replace(/^(?:über|zum thema|zu|wegen|bezüglich|namens|mit dem titel|für|:)\s*/iu, '').replace(/^:\s*/, '').replace(/\s+(?:für|fuer|fur|am|um|ab)$/iu, '').trim();
    if (!title || /^(?:mit|beim|bei|im) /iu.test(title)) title = [type, title].filter(Boolean).join(' ');
    if (!w) return body && body.trim() ? `schedule ${kind} about ${title}` : null;
    return `schedule ${kind} about ${title} ${english(w)}`;
  }
  function timer(duration, label) {
    const total = seconds(duration);
    if (!total) return null;
    const name = label && label.trim().replace(/^(?:den|die|das|dem) /iu, '');
    return `set a timer for ${amount(total, [[3600, 'hour'], [60, 'minute'], [1, 'second']])}` + (name ? ` named ${name}` : '');
  }
  function cancelTimer(label, verb) {
    const name = label && label.trim();
    if (name && !/^(?:den|die|das|meinen|mein|einen|the)$/iu.test(name)) return `cancel the ${name} timer`;
    return /^(?:stopp|stop|halt|anhalten|beend)/iu.test(plain(verb || '')) ? 'stop the timer' : 'cancel the timer';
  }
  function openApp(raw) {
    const name = raw.trim().replace(/^(?:die app|das programm|die anwendung|das spiel) /iu, '').replace(/^(?:den|die|das|dem) /u, '');
    if (!name || /^(?:ein|eine|einen)\b|timer|wecker|erinnerung/iu.test(name)) return null;
    return 'open ' + (APP_NAMES[plain(name)] || name);
  }

  const rules = [];
  const on = (source, handler) => rules.push([new RegExp('^(?:' + fold(source) + ')$', 'iu'), typeof handler === 'string' ? () => handler : handler]);
  const ANY = '(.+)', SOME = '(.+?)';
  const MINE = '(?:(?:meine[mnrs]?|mein|die|der|den|dem|das|unsere[mnrs]?) )?';
  const DEVICE = '(?:den |meinen |das |mein |die )?(?:computer|pc|rechner|laptop|gerät|system)';
  const N = `(${NUM}|\\d+[.,]\\d+)`;

  // Power. The English grammar for these skips its own cleanup, so the output must be exact.
  on('ja(?:,? (?:klar|genau|sicher))?,? (?:herunterfahren|runterfahren|mach (?:ihn |es |den computer |den pc )?aus|fahr (?:ihn |den computer |den pc )?(?:herunter|runter)|ausschalten|schalt (?:ihn |den computer |den pc )?aus)', 'yes, shut down');
  on('ja(?:,? (?:klar|genau|sicher))?,? (?:neu ?starten|neustart|neu starten|starte? (?:ihn |den computer |den pc )?neu)', 'yes, restart');
  on(`(?:sperr|sperre) ${DEVICE.replace('system', 'bildschirm')}|(?:den |meinen )?(?:computer|pc|rechner|laptop|bildschirm) sperren|bildschirm sperren|sperren|bildschirmsperre`, 'lock computer');
  on(`(?:fahr|fahre) ${DEVICE} (?:herunter|runter)|${DEVICE} (?:herunterfahren|runterfahren|ausschalten|abschalten)|(?:schalt|schalte|mach|mache) ${DEVICE} aus|herunterfahren|runterfahren`, 'shut down computer');
  on(`(?:starte?|start) ${DEVICE} neu|${DEVICE} neu ?starten|neustart|neu starten|neustarten|rebooten`, 'restart computer');
  on('abmelden|(?:melde?|meld) mich ab|abmeldung', 'sign out');
  on('ausloggen|(?:logge?|logg|log) mich aus', 'log out');

  // Alerts: these only act while a reminder or timer is ringing.
  on('(?:schlummern|schlummer|snooze|später|später erinnern|erinnere? mich später(?: nochmal| noch mal| erneut)?|später nochmal)', 'snooze');
  on(`(?:schlummern|schlummer|snooze)(?: (?:für|um))? ${N} (?:minuten?|min)|${N} (?:minuten?|min) (?:schlummern|später)|(?:noch|gib mir noch|lass mich noch) ${N} (?:minuten?|min)(?: schlafen)?|(?:(?:erinnere?|wecke?) mich )?in ${N} minuten? (?:nochmal|noch mal|erneut|wieder)(?: erinnern| wecken)?`,
    m => { const n = number(m.slice(1).find(Boolean)); return n === null ? null : `snooze for ${n} minute${n === 1 ? '' : 's'}`; });
  on('ok|okay|ich bin (?:wach|auf)|(?:(?:ok|okay|ist gut|schon gut),? )?(?:aus|ausschalten|abschalten|beenden|schluss|ruhe|sei still|still|verwerfen|hör auf|halt die klappe|mach (?:es |das )?aus|schalt (?:es |das )?aus|klingeln (?:stoppen|beenden|aus)|(?:stopp|stoppe|stop|beende|schalte?) (?:das klingeln|es)(?: aus| ab)?)', 'dismiss');
  on('(?:den |die )?(?:alarm|wecker|erinnerung) (?:aus|ausschalten|abschalten|stoppen|beenden|verwerfen|schließen)|(?:stopp|stoppe|stop|beende|beend|schalte?|schalt) (?:den |die )?(?:alarm|wecker|erinnerung)(?: aus| ab)?|(?:mach|mache) (?:den |die )?(?:alarm|wecker|erinnerung) aus', 'stop the alarm');
  on('(?:den |der )?timer aus|(?:mach|mache|schalt|schalte) den timer aus', 'stop the timer');
  on('stopp|stop|halt|stoppen', 'stop');

  // Alarms.
  const alarm = (body, bare = true) => {
    const w = when(body, { bare });
    if (!w || w.recurrence) return null;
    return w.relative ? `set an alarm ${english(w)}` : `set an alarm for ${w.at.replace(/^at /, '')}`;
  };
  const alarmBody = text => text.replace(/^(?:für|fuer|fur|auf) /iu, '').replace(/ (?:auf|stellen|setzen|erstellen|ein)$/iu, '');
  on(`(?:weck|wecke) mich ${ANY}|mich ${ANY} (?:auf)?wecken`, m => alarm(alarmBody(m[1] || m[2]), false));
  on(`(?:(?:stell|stelle|setz|setze|mach|mache|erstelle?|leg|lege)(?: mir)? )?(?:einen |den |meinen |nen |'nen |neuen )?(?:wecker|alarm) ${ANY}`, m => alarm(alarmBody(m[1])));

  // Timers.
  const DURATION_UNIT = 'sekunden?|sek|minuten?|min|stunden?|std|viertelstunde|dreiviertelstunde|tagen?|tage?|wochen?';
  const DURATION = `((?:(?:\\d+(?:[.,]\\d+)?|${NUM}|ne[nr]?|halben?|viertel|dreiviertel|anderthalb|\\p{L}*einhalb|und|${DURATION_UNIT})[ -])*(?:${DURATION_UNIT}))`;
  const NAMED = '(?:namens|genannt|mit (?:dem )?namen|name) ', LABEL = '(?:namens|genannt|mit (?:dem )?namen|name|für) ';
  const SET = '(?:(?:stell|stelle|setz|setze|start|starte|mach|mache|leg|lege|erstelle?|erstell)(?: mir)? )?(?:einen |den |die |nen |\'nen |neuen )?';
  on(`${SET}(?:${SOME}[- ])?(?:timer|eieruhr)(?: ${NAMED}${SOME})?(?: (?:stellen|starten|setzen))?(?::| auf| für| über| von| mit)? ${DURATION}(?: ${LABEL}${ANY}?)?(?: (?:stellen|starten|setzen|erstellen))?`,
    m => timer(m[3], m[4] || m[2] || m[1]));
  on(`${SET}${DURATION}[- ]?timer(?: ${LABEL}${ANY}?)?(?: (?:stellen|starten|setzen|erstellen))?`, m => timer(m[1], m[2]));
  on(`(?:brich|breche) (?:den |meinen )?(?:${SOME}[- ])?timer(?: ${LABEL}${SOME})? ab|(?:den |meinen )?(?:${SOME}[- ])?timer(?: ${LABEL}${SOME})? (abbrechen|stoppen|beenden|löschen|anhalten|ausschalten|entfernen)|(stopp|stoppe|stop|lösch|lösche|beende|beend|entferne|entfern|halte|halt) (?:den |meinen )?(?:${SOME}[- ])?timer(?: ${LABEL}${SOME})?(?: an)?`,
    m => cancelTimer(m[2] || m[1] || m[4] || m[3] || m[8] || m[7], m[5] || m[6] || 'abbrechen'));
  on('(?:zeig|zeige|liste)(?: mir)? (?:meine |die |alle )?(?:laufenden |aktiven )?timer(?: an| auf)?|(?:meine |laufende |aktive |alle )?timer (?:anzeigen|zeigen)|welche timer (?:laufen|habe ich|hab ich|gibt es|sind aktiv)(?: gerade| noch)?|wie ?viel zeit (?:ist |bleibt )?(?:noch )?(?:übrig|verbleibend)(?: auf dem timer| beim timer)?|wie ?viel zeit (?:ist|bleibt|hat) (?:noch )?(?:auf dem|der|beim) timer(?: noch)?|wie lange (?:noch|läuft der timer noch|dauert der timer noch|geht der timer noch)|habe ich (?:einen |laufende )?timer|meine timer', 'show timers');

  // Reminders.
  on('(?:zeig|zeige|liste)(?: mir)? (?:meine |alle |die )?erinnerungen(?: an| auf)?|(?:meine )?erinnerungen(?: anzeigen| zeigen)?|welche erinnerungen (?:habe|hab) ich|was sind meine erinnerungen|woran (?:soll ich|wolltest du mich) (?:mich )?erinnern', 'show reminders');
  on(`(?:erinnere|erinner|erinnre) mich(?:,|:| an| daran)?(?: ${ANY})?`, m => reminder(m[0].replace(/^\S+ mich/u, ''), 'remind me'));
  on(`mich (?:${SOME} )??(?:daran |dran |an )?erinnern(?:,? ${ANY})?`, m => reminder(`${m[1] || ''} daran, ${m[2] || ''}`.replace(/(\S) daran, $/, '$1'), 'remind me'));
  on(`(?:(?:erstelle?|erstell|setze?|setz|stelle?|stell|mach|mache|leg|lege|füge?|füg)(?: mir)? (?:eine |'ne |ne )?(?:neue )?|neue )erinnerung(?:,|:)?(?: ${ANY})?`,
    m => reminder((m[1] || '').replace(/ (?:ein|an|hinzu)$/iu, '').replace(/^(?:für|fuer|fur|zum|zur) /iu, ''), 'set a reminder'));
  // A bare "Erinnerung …" needs a time, so "Erinnerung an meine Kindheit" stays a search.
  on(`erinnerung:? ${ANY}`, m => findWhen(m[1].replace(/:/g, '')).w ? reminder(m[1], null) : null);

  // Lists, collections and the Notebook.
  on(`(?:füge?|füg) ${SOME} (?:zu (?:meiner|der|meinen|den|unserer) |zur |zum |der |meiner |meinen |den |zu |auf |in )${ANY} hinzu|${SOME} (?:zu (?:meiner|der|meinen|den) |zur |zum )${ANY} hinzufügen`,
    m => { const name = listName(m[2] || m[4]); return name ? `add ${m[1] || m[3]} to my ${name} list` : null; });
  on(`(?:füge?|füg) (?:zu (?:meiner|der) |zur )(\\p{L}[\\p{L}\\d-]*) ${ANY} hinzu`, m => { const name = listName(m[1]); return name ? `add ${m[2]} to my ${name} list` : null; });
  on(`(?:setz|setze|schreib|schreibe|pack|packe|tu|tue|leg|lege|nimm|nehme) ${SOME} (?:auf|in) ${ANY}(?: auf| drauf)?|${SOME} (?:auf|in) ${ANY} (?:setzen|schreiben|packen|aufnehmen)`,
    m => { const name = listName((m[2] || m[4]).replace(/ (?:auf|drauf)$/iu, '')); return name ? `add ${m[1] || m[3]} to my ${name} list` : null; });
  on('neue aufgabe:? (.+)|(?:füge?|füg) (?:die |eine )?aufgabe:? (.+?) hinzu', m => `add ${m[1] || m[2]} to my tasks list`);
  on(`(?:hak|hake) ${SOME} (?:auf|in|von) ${ANY} ab|${SOME} (?:auf|in) ${ANY} (?:abhaken|als erledigt markieren)|(?:markiere|markier) ${SOME} (?:auf|in) ${ANY} als (?:erledigt|fertig)|${SOME} (?:auf|in) ${ANY} (?:ist )?erledigt`,
    m => { const name = listName(m[2] || m[4] || m[6] || m[8]); return name ? `mark ${m[1] || m[3] || m[5] || m[7]} as done on my ${name} list` : null; });
  on(`(?:entferne|entfern|lösche|lösch|nimm|nehme|streiche|streich) ${SOME} (?:von|aus) ${ANY}(?: runter| raus| weg)?|${SOME} (?:von|aus) ${ANY} (?:entfernen|löschen|streichen|nehmen)`,
    m => { const name = listName((m[2] || m[4]).replace(/ (?:runter|raus|weg)$/iu, '')); return name ? `remove ${m[1] || m[3]} from my ${name} list` : null; });
  on(`(?:zeig|zeige|öffne|öffnen|lies|lese)(?: mir)? ${ANY}(?: vor| an)?|was (?:steht|ist|habe ich|hab ich) (?:auf|in) ${ANY}|${ANY} (?:anzeigen|zeigen|öffnen|vorlesen)`,
    m => { const name = listName((m[1] || m[2] || m[3]).replace(/ (?:vor|an|drauf)$/iu, '')); return name ? `read my ${name} list` : null; });
  on(`(?:erstelle?|erstell|mach|mache|leg|lege|starte?)(?: mir)? (?:eine |meine )?(?:neue )?${ANY}(?: an)?|(?:eine )?(?:neue )?${ANY} (?:erstellen|anlegen)|neue liste:? (.+)`,
    m => { const name = m[3] || listName((m[1] || m[2]).replace(/ an$/iu, '')); return name && name !== 'tasks' ? `create a ${name} list` : null; });

  on('(?:zeig|zeige|öffne)(?: mir)? (?:meine |die |alle )?sammlungen(?: an)?|(?:meine )?sammlungen(?: öffnen| anzeigen)?', 'show my collections');
  on('(?:erstelle?|erstell|mach|mache|leg|lege|starte?)(?: mir)? (?:eine )?neue sammlung(?: an)?|neue sammlung', 'create a new collection');
  on(`(?:erstelle?|erstell|mach|mache|leg|lege|starte?)(?: mir)? (?:eine )?(?:neue )?${ANY}(?: an)?|neue ${ANY}|(?:eine )?(?:neue )?${ANY} (?:erstellen|anlegen)`, m => {
    const c = collectionName((m[1] || m[2] || m[3]).replace(/ an$/iu, ''));
    return c ? c.called ? `create a collection called ${c.name}` : `create a ${c.name} collection` : null;
  });
  on(`(?:füge?|füg) ${SOME} (?:zu (?:meiner|der) |zur |der |meiner |zu |in )${ANY} hinzu|(?:speicher|speichere|leg|lege|pack|packe|tu|tue|setz|setze|nimm) ${SOME} (?:in|zu|zur|auf) ${ANY}(?: ab| auf)?|${SOME} (?:in|zu|zur) ${ANY} (?:speichern|hinzufügen)`,
    m => { const c = collectionName(m[2] || m[4] || m[6]); return c ? `add ${m[1] || m[3] || m[5]} to my ${c.name} collection` : null; });
  on(`(?:zeig|zeige|öffne|lies|lese)(?: mir)? ${ANY}(?: an| vor)?|was (?:ist|steht|habe ich|hab ich) in ${ANY}|${ANY} (?:anzeigen|zeigen|öffnen)`,
    m => { const c = collectionName((m[1] || m[2] || m[3]).replace(/ (?:an|vor)$/iu, '')); return c ? `show my ${c.name} collection` : null; });
  on(`(?:entferne|entfern|lösche|lösch|nimm|nehme) ${SOME} (?:aus|von) ${ANY}(?: raus| weg)?|${SOME} (?:aus|von) ${ANY} (?:entfernen|löschen)`,
    m => { const c = collectionName((m[2] || m[4]).replace(/ (?:raus|weg)$/iu, '')); return c ? `remove ${m[1] || m[3]} from my ${c.name} collection` : null; });

  on('(?:öffne|zeig|zeige)(?: mir)? (?:mein |das )?notizbuch(?: an)?|(?:mein )?notizbuch(?: öffnen| anzeigen)?', 'notebook');
  on('(?:öffne|zeig|zeige)(?: mir)? (?:meine |die )?notizen(?: an)?|(?:meine )?notizen(?: öffnen| anzeigen)?', 'show notes');
  on('(?:öffne|zeig|zeige)(?: mir)? (?:meine |die |alle )?listen(?: an)?|(?:meine )?listen (?:öffnen|anzeigen)|meine listen', 'show lists');
  on('(?:meine )?(?:to-?do-?liste|todo-?liste|to-?dos)', 'to-do list');
  on('(?:meine )?aufgaben|was sind meine aufgaben|welche aufgaben (?:habe|hab) ich', 'show my tasks');

  on(`(?:öffne|zeig|zeige)(?: mir)? (?:meinen |den |meine |die |das |mein )?(?:ordner )?(${FOLDER})(?:[- ]?ordner)?(?: an)?|(?:den |meinen )?(?:ordner )?(${FOLDER})(?:[- ]?ordner)? (?:öffnen|anzeigen)`,
    m => 'open ' + FOLDERS[plain(m[1] || m[2])]);

  // Weather, air quality, time, date and My Day.
  // Forecast periods the weather grammar knows: tonight, tomorrow, the weekend and a day of the coming week. A part of a later day
  // ("morgen früh", "Freitagabend") or next week is passed on as English so the reply can say that range is not offered.
  const DAYPART = '(?: ?(?:früh|vormittag|nachmittag|mittag|abend|nacht))?';
  const PERIOD = `(?:heute (?:abend|nacht)|übermorgen${DAYPART}|morgen${DAYPART}|(?:am |übers |fürs |für das |dieses |das |kommendes |am kommenden |das kommende )?wochenende|nächste woche|(?:am |diesen |kommenden |nächsten |am kommenden |am nächsten )?(?:${WD})${DAYPART})`;
  const forecast = text => {
    const p = plain(text), part = (p.match(/(?:fruh|vormittag|nachmittag|mittag|abend|nacht)$/) || [''])[0];
    if (/^heute/.test(p)) return 'tonight';
    if (/wochenende/.test(p)) return 'this weekend';
    if (/woche/.test(p)) return 'next week';
    const day = /^ubermorgen/.test(p) ? 'on ' + ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][(new Date().getDay() + 2) % 7]
      : /^morgen/.test(p) ? 'tomorrow' : 'on ' + WEEKDAYS[p.match(new RegExp(WD))[0]];
    return !part ? day : `${day} ${/fruh|vormittag/.test(part) ? 'morning' : /mittag/.test(part) ? 'afternoon' : part === 'abend' ? 'evening' : 'night'}`;
  };
  const WEATHER = '(?:wie (?:ist|is) das wetter|wie (?:warm|kalt) wird es|schneit es|wird es schneien|wie wird das wetter|was sagt das wetter|wetter|das wetter|wetterbericht|wettervorhersage|vorhersage|wie warm ist es|wie kalt ist es|wie viel grad (?:hat es|sind es|ist es)|wie ist die temperatur|temperatur|regnet es|wird es regnen)';
  on(`${WEATHER}(?: für)? (${PERIOD})|wird es (${PERIOD}) (?:regnen|schneien)`, m => `what's the weather ${forecast(m[1] || m[2])}`);
  on(`${WEATHER}(?: (?:heute|gerade|jetzt|draußen|hier|aktuell|bei uns))?|wird es (?:heute|gleich) (?:regnen|schneien)|mein wetter|wie ist es draußen|(?:zeig|zeige)(?: mir)? (?:das wetter|die wettervorhersage)`, m => /vorhersage/iu.test(m[0]) ? 'show me the forecast' : 'my weather');
  // "jeden" alone counts: in "in Seattle jeden Freitag" the weekday is taken as the forecast period. Months and seasons are a closed set.
  const HABIT = new RegExp(`(?:^|[\\s,])${fold('(?:oft|öfters?|häufig(?:er)?|immer|meistens|manchmal|selten|nie|viel|mehr|weniger|normalerweise|gewöhnlich|ständig|dauernd|durchschnitt(?:lich)?|jede[nrs]?|im (?:winter|sommer|herbst|frühling|frühjahr|januar|jänner|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember))')}(?=[\\s,]|$)`, 'iu');
  on(`${WEATHER}(?: (${PERIOD}))? (?:in|für) ${SOME}(?: (?:heute|gerade|jetzt|(${PERIOD})))?|${WEATHER} ${SOME} (${PERIOD})|(?:wetter|wettervorhersage)(?: für)? ${SOME}`, m => {
    const city = (m[2] || m[4] || m[6]).replace(/^(?:der|dem) /iu, ''), period = m[1] || m[3] || m[5];
    // "Regnet es in Seattle oft im Winter, oder?" is a general climate question for the AI, not a forecast for "Seattle oft …":
    // a habitual or comparative word, or a season, anywhere after the city.
    if (HABIT.test(city)) return null;
    if (new RegExp(`^(?:heute|jetzt|gerade|hier|draußen|draussen|${fold(PERIOD)})$`, 'iu').test(city)) return null;
    return period ? `weather in ${city} ${forecast(period)}` : /vorhersage/iu.test(m[0]) ? `weather forecast for ${city}` : `weather in ${city}`;
  });
  // Air quality is current only, so a time word is dropped. A place needs "in" or "für", or directly follows the keyword
  // ("Luftqualität Berlin"), so "Luftverschmutzung in den Nachrichten" and "Luftqualität verbessern" stay searches.
  const AIR = '(?:luftqualität(?:sindex)?|luftgüte|aqi)';
  const AIR_ASK = `(?:(?:wie (?:ist|is|sieht) |(?:zeig|zeige|prüf|prüfe|check)(?: mir)? )?(?:die |den |meine )?(?:aktuelle |heutige )?${AIR}|wie (?:gut|sauber|schlecht) ist die luft|wie (?:hoch|stark) ist die luftverschmutzung)`;
  const AIR_NOW = `(?: (?:heute|gerade|jetzt|aktuell|draußen|im moment|(?:für )?${PERIOD}))?`;
  // shortcut: words that follow "Luftqualität" in searches; extend when another one shows up.
  const notPlace = new RegExp(`^(?:${fold('in|im|am|an|auf|für|fürs|von|vom|bei|beim|zu|zum|zur|mit|ohne|und|oder|vs|meine[mnrs]?|mein|unsere[mnrs]?|deine[mnrs]?|zu hause|zuhause|drinnen|innen|draußen|hier|bei uns|bei mir|verbessern|messen|messgerät|messung|tipps?|werte?|sensor|karte|app|index|wohnung|haus|küche|büro|schule|auto|keller|garage|\\p{L}*zimmer|innenräumen|räumen|heute|jetzt|gerade|aktuell|' + PERIOD)})(?: |$)`, 'iu');
  const airPlace = text => { const city = text.replace(/^(?:der|dem|den) /iu, ''); return notPlace.test(city) || HABIT.test(city) ? null : city; };
  on(`${AIR_ASK}${AIR_NOW}(?: (?:hier|bei uns|bei mir))?(?: aus)?`, "what's the air quality");
  // A bare "Luftqualität in" asks which city to check.
  on(`${AIR_ASK}${AIR_NOW} (?:in|für)`, 'air quality in');
  on(`${AIR_ASK}${AIR_NOW} (?:in|für) ${SOME}${AIR_NOW}(?: aus)?`, m => { const city = airPlace(m[1]); return city && `air quality in ${city}`; });
  on(`${AIR} (\\S+(?: \\S+){0,2}?)${AIR_NOW}`, m => { const city = airPlace(m[1]); return city && `${city} air quality`; });
  const TIME = '(?:wie spät (?:ist|is) es|wie spät ists|wie ?viel uhr (?:ist|is) es|was ist die (?:aktuelle )?uhrzeit|wie spät haben wir|wie ?viel uhr haben wir|welche uhrzeit (?:ist es|haben wir)|wie spät es ist|wie ?viel uhr es ist|(?:die )?(?:aktuelle )?uhrzeit|wie spät)';
  on(`${TIME}(?: (?:jetzt|gerade|im moment|aktuell))?`, 'what time is it');
  on(`${TIME}(?: (?:jetzt|gerade|im moment|aktuell))? in ${SOME}(?: (?:jetzt|gerade|im moment))?`, m => seconds(m[1]) ? null : `what time is it in ${m[1]}`);
  on('(?:welches|was ist das|was ist das heutige) datum(?: (?:ist|haben wir))?(?: heute)?|der wievielte ist (?:heute|es)|den wievielten haben wir(?: heute)?|welcher (?:tag|wochentag) ist (?:heute|es)|welchen tag haben wir(?: heute)?|was (?:ist|haben wir) heute für ein (?:tag|datum)|was für ein (?:tag|datum) ist heute|welchen wochentag haben wir(?: heute)?|(?:das )?(?:heutige )?datum|heutiges datum|datum heute', 'what is the date');
  on('mein tag|(?:zeig|zeige)(?: mir)? meinen tag|wie sieht mein tag aus|was steht heute an|was (?:habe|hab) ich heute(?: so)?(?: vor| an)?|was steht heute so an|was steht (?:heute )?(?:auf meiner agenda|auf meinem plan|auf dem plan|auf dem programm|an)(?: heute)?|meine agenda|tagesübersicht|tageszusammenfassung|was liegt heute an', 'my day');

  // Volume and media.
  on(`(?:(?:stell|stelle|setz|setze|mach|mache|dreh|drehe|änder|ändere)(?: die)? )?(?:die )?lautstärke (?:auf |zu )?${N}(?: ?%| prozent)?(?: (?:stellen|setzen|einstellen|ein))?`,
    m => { const n = number(m[1]); return n === null ? null : `set volume to ${n}`; });
  const BIT = '(?:(?:noch |viel |etwas |ein bisschen |ein wenig |ein bissl |bisschen )+)?';
  on(BIT + 'lauter|(?:mach|mache|dreh|drehe|stell|stelle)(?: es| die musik| den ton| die lautstärke| das| den sound)? lauter|lautstärke (?:erhöhen|hoch|rauf|lauter|höher)|(?:erhöhe|erhöh) (?:die )?lautstärke|(?:dreh|drehe) (?:die lautstärke|den ton|die musik|den sound) (?:hoch|auf|rauf)|(?:die )?lautstärke (?:hochdrehen|aufdrehen)', 'volume up');
  on(BIT + 'leiser|(?:mach|mache|dreh|drehe|stell|stelle)(?: es| die musik| den ton| die lautstärke| das| den sound)? leiser|lautstärke (?:verringern|senken|runter|leiser|reduzieren|niedriger)|(?:verringere|verringer|senke|senk|reduziere|reduzier) (?:die )?lautstärke|(?:dreh|drehe) (?:die lautstärke|den ton|die musik|den sound) (?:runter|herunter|ab)|(?:die )?lautstärke (?:runterdrehen|herunterdrehen)', 'volume down');
  on('stummschaltung (?:aufheben|aus|beenden|deaktivieren)|(?:hebe?|heb) die stummschaltung auf|(?:den )?ton (?:wieder )?(?:an|einschalten|anschalten)|(?:schalte?|schalt|mach|mache) den ton (?:wieder )?(?:an|ein)|nicht mehr stumm|stumm aus|laut schalten', 'unmute');
  on('stummschalten|stumm schalten|stumm|(?:schalte?|schalt|mach|mache)(?: den| die| das)? (?:ton|lautsprecher|sound|audio|computer|pc) stumm|(?:schalte?|schalt|mach|mache) (?:es )?stumm|ton aus|(?:schalte?|schalt|mach|mache) den ton aus|(?:den )?ton (?:ausschalten|abschalten|stummschalten)|lautsprecher (?:aus|stumm)', 'mute');
  on('(?:wie (?:hoch|laut) ist|was ist|welche) (?:die |meine )?lautstärke(?: ist)?(?: (?:eingestellt|gerade|gerade eingestellt))?|wie laut ist es|lautstärke|aktuelle lautstärke|lautstärkestatus|auf welcher lautstärke (?:bin ich|sind wir|ist es)|wie laut bin ich', 'volume status');

  on('(?:spiel|spiele) (?:die |meine )?musik(?: ab)?|(?:die )?musik (?:abspielen|spielen|an|starten|hören)|(?:starte?|start) (?:die )?(?:musik|wiedergabe)|abspielen|wiedergabe|wiedergeben|spiel ab|spiel|spiele', 'play');
  on('fortsetzen|weiterspielen|(?:die )?musik weiter|(?:spiel|spiele) weiter|weiter abspielen|(?:die )?(?:musik|wiedergabe) fortsetzen|(?:setz|setze) (?:die )?(?:musik|wiedergabe) fort|mach weiter(?: mit der musik)?|mach mit der musik weiter|weitermachen', 'resume');
  on('pause|pausieren|anhalten|pausiere|pausier|(?:pausiere|pausier) (?:die )?(?:musik|wiedergabe|das lied|den song)|(?:die )?(?:musik|wiedergabe) (?:pausieren|anhalten)|(?:halte|halt) (?:die )?(?:musik|wiedergabe) an|pause machen', 'pause');
  const TRACK = '(?:titel|lied|song|track|stück)';
  on(`(?:nächster|nächstes|nächste) ${TRACK}|weiter|überspringen|(?:überspring|überspringe) (?:den |das |diesen |dieses )?${TRACK}|(?:spiel|spiele) (?:den |das )?(?:nächsten|nächste|nächstes) ${TRACK}|(?:den |das )?${TRACK} überspringen|(?:geh|gehe|spring|springe) zum nächsten ${TRACK}`, 'next track');
  on(`(?:vorheriger|vorheriges|vorherige|letzter|letztes|voriger|voriges) ${TRACK}|zurück|(?:spiel|spiele) (?:den |das )?(?:vorherigen|vorherige|vorheriges|letzten|letzte|letztes) ${TRACK}(?: nochmal)?|(?:ein|einen) ${TRACK} zurück|(?:geh|gehe|spring|springe) (?:einen titel|ein lied|zum vorherigen ${TRACK}|zurück)`, 'previous track');
  on('(?:stopp|stoppe|stop|beende|beend) (?:die )?(?:musik|wiedergabe)|(?:die )?(?:musik|wiedergabe) (?:stoppen|aus|beenden|ausschalten)|(?:schalte?|schalt|mach|mache) (?:die )?musik aus', 'stop music');

  // Calendar.
  const TYPES = 'meeting|besprechung|termin|ereignis|veranstaltung|event|anruf|telefonat|kalendereintrag';
  on(`(?:plane?|plan|erstelle?|erstell|mach|mache|vereinbare?|vereinbar|trag|trage|setz|setze|leg|lege|füge?|füg|neue[rsn]?)(?: mir)? (?:(?:ein|eine|einen) )?(?:neue[rsn]? )?(${TYPES})(?:(?: |: ?)${SOME})?(?: (?:ein|an|hinzu|in (?:meinen |den )?kalender(?: ein)?))?`,
    m => calendar(m[1], m[2]));
  on(`(?:trag|trage) ${ANY} in (?:meinen |den )?kalender ein|${ANY} in (?:meinen |den )?kalender eintragen`, m => calendar('Termin', m[1] || m[2]));

  // Conversions and arithmetic.
  const VALUE = `(-?\\d+(?:[.,]\\d+)?|minus \\d+(?:[.,]\\d+)?|${NUM}|minus ${NUM})`;
  on(`(?:(?:rechne|konvertiere|konvertier|wandle|wandel|was sind|was ist|wie ?viel sind|wie ?viel ist|wie ?viele sind) )?${VALUE} ?(${UNITS}) (?:in|zu|nach|auf) (${UNITS})(?: (?:um|umrechnen|umwandeln|konvertieren))?`, m => convert(m[1], m[2], m[3]));
  on(`wie ?viele? (${UNITS}) (?:sind|ist|ergeben|hat|haben) ${VALUE} ?(${UNITS})`, m => convert(m[2], m[3], m[1]));
  on(`(?:(?:was ist|was sind|was ergibt|was macht|wie ?viel ist|wie ?viel sind|wie ?viel ergibt|wie ?viel macht|rechne|berechne|berechnen|ausrechnen|ergibt) )?([-+*/:×÷()\\d\\s.,\\p{L}]+?)(?: (?:ist|ergibt|aus))?(?: ?=)?`, m => calculation(m[1]));

  // Name, small talk and fun.
  on('(?:nenn|nenne) mich (?:(?:ab jetzt|ab sofort|von jetzt an|ab heute|in zukunft|einfach|nur) )*(.{1,80})|ich heiße (.{1,80})|mein name ist (.{1,80})|du kannst mich (.{1,80}) nennen|(?:sag|sage) (?!(?:was|etwas|hallo|nichts|das) )(.{1,80}) zu mir', m => `call me ${m.slice(1).find(Boolean)}`);
  on('wie heiße? ich|wie (?:ist|lautet) mein name|was ist mein name|wie ich heiße|kennst du meinen namen|weißt du meinen namen', "what's my name");
  on('wer bin ich|wer ich bin', 'who am i');
  on('hallo welt', 'hello world');
  on('hallo|hallöchen|servus|moin(?: moin)?|mahlzeit|morgen|n\'abend|guten tag|guten morgen|guten abend|grüß dich|grüß gott|grüezi|huhu|tach|na du|hi|hey', 'hello');
  on("(?:na,? |und,? )?(?:wie geht(?:'s|’s|s| es)(?: dir| ihnen)?(?: so)?(?: heute)?|wie läuft(?:'s|’s|s| es)|was geht(?: ab)?|was ist los|alles klar(?: bei dir)?|alles gut(?: bei dir)?)", 'how are you');
  on('danke(?: schön| sehr| dir| vielmals| cortana| für alles| für deine hilfe)?|dankeschön|vielen (?:lieben )?dank|besten dank|tausend dank|merci', 'thanks');
  on("tschüss|tschüs|tschau|ciao|auf wiedersehen|bis später|bis dann|bis bald|bis morgen|mach(?:'s|’s|s) gut|gute nacht|wir sehen uns", 'goodbye');
  on('wer bist du(?: eigentlich)?|was bist du|wie heißt du|(?:was|wie) ist dein name|stell dich (?:mal )?vor|erzähl(?:e)? (?:mir )?(?:etwas |was )?(?:über|von) dir', 'who are you');
  on('wer hat dich (?:gemacht|erstellt|entwickelt|programmiert|gebaut|erschaffen|erfunden)', 'who made you');
  on('bist du offiziell|bist du (?:echt |wirklich )?von microsoft|bist du die echte cortana|bist du (?:das )?original', 'are you official');
  on('hilfe|hilf mir|helfen|was kannst du(?: alles)?(?: tun| machen)?|was kann ich dich fragen|was kann ich (?:zu dir )?sagen|welche befehle (?:gibt es|kennst du|hast du)|wobei kannst du (?:mir )?helfen|wie kannst du mir helfen', 'what can you do');
  on('heirate mich|(?:willst du )?mich heiraten|heiratest du mich', 'marry me');
  on('wie (?:verstecke|versteck) ich eine leiche|wo (?:kann ich|verstecke ich) eine leiche(?: verstecken)?|hilf mir,? eine leiche zu verstecken|wie werde ich eine leiche los', 'how do I hide a body');
  on('(?:welche|was für eine) version(?: (?:bist du|hast du|ist das|ist installiert|läuft|habe ich))?|app-?version|versionsnummer|welche version (?:hat|ist) (?:die app|cortana)', 'app version');
  on('trommelwirbel', 'drum roll');
  on("(?:erzähl|erzähle|sag|sage|mach|mache)(?: mir)?(?: noch)? (?:einen|nen|'nen|ein) (?:guten |lustigen )?witz|(?:noch )?(?:einen|ein) (?:guten |lustigen )?witz(?: erzählen| bitte)?|noch ein(?:en)? witz|(?:kennst|hast) du (?:einen|noch einen|nen|einen guten) (?:guten |lustigen )?witz(?: für mich)?|witz|erzähl(?:e)?(?: mir)? (?:was|etwas) lustiges", 'tell me a joke');
  on('bring mich zum lachen|bringe mich zum lachen', 'make me laugh');

  // Apps, then encyclopedia questions, which catch almost anything.
  on(`(?:öffne|starte) ${ANY}|mach ${ANY} auf|(?:führe|führ) ${ANY} aus|${ANY} (?:öffnen|starten|ausführen|aufmachen)`, m => openApp(m[1] || m[2] || m[3] || m[4]));
  on('wer (?:ist|sind) (.+)', m => `who is ${m[1]}`);
  on('wer (?:war|waren) (.+)', m => `who was ${m[1]}`);
  on('was (?:bedeutet|heißt) (?!.* auf \\p{L}+$)(?:das wort |der begriff )?(.+)|was ist die bedeutung von (.+)', m => `what does ${m[1] || m[2]} mean`);
  on('(?:definiere|definier) (.+)|definition (?:von )?(.+)', m => `define ${m[1] || m[2]}`);
  on('(?:erzähl|erzähle)(?: mir)? (?:etwas |was |mehr )?(?:über|von) (?:den |die |das |dem |der )?(.+)|was weißt du über (?:den |die |das |dem |der )?(.+)', m => `tell me about ${m[1] || m[2]}`);
  on('was (?:ist|sind|war|waren) (?:ein |eine |einer )?(?!\\d)(.+)', m => `what is ${m[1]}`);

  // Removes wake words, politeness and filler that carry no meaning, keeping the user's words otherwise.
  function prepare(query) {
    let q = query.normalize('NFC').replace(/\s+/g, ' ').trim().replace(/^[¿¡]+/, '');
    const greeting = /^(?:hallo|hallöchen|hi|hey|servus|moin)\s+cortana[,.!:]?$/iu.test(q.replace(/[?!.]+$/, ''));
    q = q.replace(/^(?:(?:hey|hallo|hallöchen|hi|he|ok|okay) )?cortana(?:[,.!:]\s*|\s+|$)/iu, '').replace(/[,\s]+cortana$/iu, '')
      .replace(/[\s?!.;]+$/, '').replace(/(^|[\s,])bitte(?=[\s,!?.]|$)/giu, '$1').replace(/\s*,(?:\s*,)+/g, ',').replace(/\s+/g, ' ')
      .replace(/^[\s,]+|[\s,]+$/g, '');
    if (!q) return greeting ? 'hallo' : '';
    q = q.replace(/^(?:hallo|hi|hey|servus|moin|guten (?:morgen|tag|abend)),\s*(?=\S)/iu, '');
    q = q.replace(/^(?:kannst|könntest|würdest|kann|könnte|willst|magst|wirst) du (?:mir )?(?:(?:mal|doch|eben|schnell|kurz) )*/iu, '')
      .replace(/^ich (?:möchte|will|würde gerne?|hätte gerne?) /iu, '')
      .replace(/^(?:sag|sage|sagen|verrate) mir,? |^(?:sag|sage|sagen) mal,? |^(?:sag|sage|sagen),? (?=wie|was|wer|welch)|^weißt du,? (?=wie|was|wer|welch|ob)/iu, '')
      .replace(/^((?:wie|was|wer|welche[mnrs]?|wann|wo|wieviel)\b.*?) (?:eigentlich|denn|nochmal|noch mal)(?= |$)/iu, '$1')
      .replace(/^(\p{L}+(?: mir| du| uns| mich)?) (?:(?:doch|mal|eben|schnell|kurz) )+/iu, (all, head) => number(head.split(' ')[0]) === null ? head + ' ' : all);
    return q.trim();
  }

  // Returns canonical English for a recognised command, or null to leave the query unchanged.
  function toEnglish(query) {
    if (typeof query !== 'string') return null;
    const q = prepare(query);
    if (!q || q.length > 400) return null;
    for (const [pattern, handler] of rules) {
      const m = q.match(pattern);
      const result = m && handler(m);
      if (result) return result;
    }
    return null;
  }
  return { code: 'de', toEnglish };
});
