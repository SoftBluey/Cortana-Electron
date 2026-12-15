(function(root, factory) {
  const language = factory();
  if (typeof module === 'object' && module.exports) module.exports = language;
  else (root.CortanaCommandLanguages = root.CortanaCommandLanguages || {})[language.code] = language;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  // Dutch (Netherlands), informal "je". User content (list names, items, reminder text, labels, cities, names,
  // titles, topics) keeps the user's words and casing; only the command frame becomes canonical English.
  const fold = text => text.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');
  // Times, numbers and units are matched accent-free in lower case.
  const prep = text => fold(text).toLowerCase().replace(/[’‘`´]/g, "'").replace(/,(?!\d)/g, ' ')
    .replace(/\s+/g, ' ').trim().replace(/[.!?:;]+$/, '').trim();

  // Numbers: digits, or words up to 999 ("eenentwintig", "tweeëntwintig", "twee en twintig", "honderdvijf").
  const SMALL = { nul: 0, een: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, elf: 11, twaalf: 12,
    dertien: 13, veertien: 14, vijftien: 15, zestien: 16, zeventien: 17, achttien: 18, negentien: 19 };
  const TENS = { twintig: 20, dertig: 30, veertig: 40, vijftig: 50, zestig: 60, zeventig: 70, tachtig: 80, negentig: 90 };
  const UNIT_WORDS = 'een|twee|drie|vier|vijf|zes|zeven|acht|negen';
  const TEN_WORDS = Object.keys(TENS).join('|');
  const SUB = `(?:(?:${UNIT_WORDS})[ -]?en[ -]?(?:${TEN_WORDS})|${TEN_WORDS}|${Object.keys(SMALL).slice(10).join('|')}|${UNIT_WORDS}|nul)`;
  const NUM = `(?:\\d+|(?:(?:${UNIT_WORDS})[ -]?)?honderd(?:[ -]?(?:en[ -]?)?${SUB})?|${SUB})`;
  function below100(word) {
    if (Object.hasOwn(SMALL, word)) return SMALL[word];
    if (Object.hasOwn(TENS, word)) return TENS[word];
    const m = word.match(new RegExp(`^(${UNIT_WORDS})en(${TEN_WORDS})$`));
    return m ? SMALL[m[1]] + TENS[m[2]] : null;
  }
  function number(text) {
    const s = fold(String(text)).toLowerCase().trim();
    if (/^\d+$/.test(s)) return Number(s);
    const w = s.replace(/[\s-]+/g, '');
    if (!/^[a-z]+$/.test(w)) return null;
    const h = w.match(/^([a-z]*?)honderd(?:en)?([a-z]*)$/);
    if (!h) return below100(w);
    const hundreds = h[1] ? below100(h[1]) : 1, rest = h[2] ? below100(h[2]) : 0;
    return hundreds >= 1 && hundreds <= 9 && rest !== null ? hundreds * 100 + rest : null;
  }

  // Durations: "5 minuten", "een half uur", "anderhalf uur", "een kwartier", "2,5 uur", "1 uur en 30 minuten".
  const UNITS = [['seconden|seconde|secondes|sec|s', 1], ['minuten|minuut|minuutjes|minuutje|min|m', 60],
    ['uren|uur|uurtjes|uurtje|u', 3600], ['dagen|dag', 86400], ['weken|week', 604800], ['kwartier', 900]];
  const AMOUNT = `${NUM}(?:\\.\\d+)?(?: ?(?:en ?)?(?:een ?)?half)?|een halve|een half|anderhalve|anderhalf|halve|half`;
  const SEGMENT = new RegExp(`^(?:en )?(?:(${AMOUNT}) ?)?(${UNITS.map(([words]) => words).join('|')})(?= |$)`);
  function amountOf(text) {
    if (/^(?:een )?hal(?:f|ve)$/.test(text)) return 0.5;
    if (/^anderhal(?:f|ve)$/.test(text)) return 1.5;
    if (/half$/.test(text)) { const n = number(text.replace(/ ?(?:en ?(?:een ?)?)?half$/, '')); return n === null ? null : n + 0.5; }
    return /^\d+\.\d+$/.test(text) ? Number(text) : number(text);
  }
  function duration(raw) {
    let s = prep(raw).replace(/(\d),(\d)/g, '$1.$2').replace(/(\d)-(?=[a-z])/g, '$1 ').replace(/halfuur/g, 'half uur');
    let total = 0, previous = Infinity;
    while (s) {
      const m = s.match(SEGMENT);
      if (!m) return null;
      const size = UNITS.find(([words]) => new RegExp(`^(?:${words})$`).test(m[2]))[1];
      const amount = m[1] ? amountOf(m[1]) : size === 900 ? 1 : null;
      if (amount === null || size >= previous) return null;
      total += amount * size; previous = size; s = s.slice(m[0].length).trim();
    }
    return Number.isInteger(total) && total > 0 ? total : null;
  }
  const count = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  const englishDuration = s => s % 3600 === 0 ? count(s / 3600, 'hour') : s % 60 === 0 ? count(s / 60, 'minute') : count(s, 'second');

  // Clock times. Dutch "half drie" is 2:30; a bare hour stays 24-hour unless a part of the day says otherwise.
  const WEEKDAYS = { maandag: 'monday', dinsdag: 'tuesday', woensdag: 'wednesday', donderdag: 'thursday', vrijdag: 'friday', zaterdag: 'saturday', zondag: 'sunday' };
  const WD = Object.keys(WEEKDAYS).join('|');
  const PART_HOURS = { ochtend: 9, morgen: 9, vroeg: 7, middag: 14, avond: 21, nacht: 23 };
  const pad = n => String(n).padStart(2, '0');
  const N = `(${NUM})`;
  const before = h => h === null ? null : h === 1 ? 12 : h - 1;
  const valid = (h, m) => h !== null && m !== null && h >= 0 && h <= 23 && m >= 0 && m < 60 ? { h, m } : null;
  function clock(s, loose) {
    let r;
    // Digits are passed on unchecked, so "25:00" reaches the alarm handler and gets its usual answer.
    if ((r = s.match(/^(\d{1,2})[:.u](\d{2})(?: uur| u)?$/))) return { h: +r[1], m: +r[2] };
    if (/^(?:twaalf uur )?middernacht$/.test(s)) return { h: 0, m: 0, fixed: true };
    if (/^(?:het )?middaguur$/.test(s)) return { h: 12, m: 0, fixed: true };
    if ((r = s.match(new RegExp(`^${N} ?(?:uur|u)(?: ${N})?$`)))) return valid(number(r[1]), r[2] ? number(r[2]) : 0);
    if ((r = s.match(new RegExp(`^half ${N}$`)))) return valid(before(number(r[1])), 30);
    if ((r = s.match(new RegExp(`^kwart (over|voor) ${N}$`)))) return r[1] === 'over' ? valid(number(r[2]), 15) : valid(before(number(r[2])), 45);
    if ((r = s.match(new RegExp(`^${N}(?: minuten| minuut)? (over|voor) half ${N}$`)))) {
      const m = number(r[1]);
      return m > 0 && m < 30 ? valid(before(number(r[3])), r[2] === 'over' ? 30 + m : 30 - m) : null;
    }
    if ((r = s.match(new RegExp(`^${N}(?: minuten| minuut)? (over|voor) ${N}$`)))) {
      const m = number(r[1]);
      return m > 0 && m < 30 ? r[2] === 'over' ? valid(number(r[3]), m) : valid(before(number(r[3])), 60 - m) : null;
    }
    if (loose && (r = s.match(new RegExp(`^${N}$`)))) return valid(number(r[1]), 0);
    return null;
  }
  function takePeriod(s) {
    let part = null;
    s = s.replace(/(?:^| )(?:(?:'s|des|s) ?)?(ochtends|morgens|middags|avonds|nachts)(?= |$)|(?:^| )in de (ochtend|morgen|middag|avond|nacht)(?= |$)/,
      (_, a, b) => { part = (a || b).replace(/s$/, ''); return ' '; }).replace(/\s+/g, ' ').trim();
    return { s, part };
  }
  function withPart({ h, m, fixed }, part) {
    if (!fixed && part) {
      if ((part === 'middag' || part === 'avond') && h >= 1 && h < 12) h += 12;
      else if (part === 'nacht' && h === 12) h = 0;
      else if (part === 'nacht' && h >= 7 && h < 12) h += 12;
    }
    return `${pad(h)}:${pad(m)}`;
  }
  const DAY = new RegExp(`^(?:op )?(?:(aanstaande|volgende|komende) |(?:volgende|komende) week (?:op )?)?(${WD})(ochtend|morgen|middag|avond|nacht)?(?: aanstaande)?$|^(vandaag|vanavond|vanochtend|vanmorgen|vanmiddag|vannacht|morgen|overmorgen)(ochtend|vroeg|middag|avond|nacht)?$`);
  const EN_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  // English has no "day after tomorrow at <T>" nor "next week <weekday>"; past a week it says nothing, so a command whose
  // time is that day is dropped. readDay only marks the day: the same words may be part of reminder text instead.
  const UNSAYABLE = new Error('unsayable day');
  function readDay(text) {
    const m = text.match(DAY);
    if (!m) return null;
    if (m[2]) {
      // Days until that weekday of next week (weeks start on Monday): only up to 7 fit "next <weekday>".
      const today = (new Date().getDay() + 6) % 7, target = (EN_DAYS.indexOf(WEEKDAYS[m[2]]) + 6) % 7;
      const unsayable = / week /.test(m[0]) && 7 - today + target > 7;
      return { day: `on ${m[1] || / week /.test(m[0]) ? 'next ' : ''}${WEEKDAYS[m[2]]}`, part: m[3] || null, unsayable };
    }
    // "overmorgen" is never today, so the weekday two days ahead names it exactly.
    if (m[4] === 'overmorgen') return { day: `on ${EN_DAYS[(new Date().getDay() + 2) % 7]}`, part: m[5] || null };
    const [day, part] = { vandaag: ['today'], vanavond: ['tonight', 'avond'], vanochtend: ['today', 'ochtend'], vanmorgen: ['today', 'ochtend'],
      vanmiddag: ['today', 'middag'], vannacht: ['tonight', 'nacht'], morgen: ['tomorrow'] }[m[4]];
    return { day, part: m[5] || part || null };
  }
  // A Dutch time phrase as canonical English: "in 20 minutes", "at 15:30", "tomorrow at 07:00", "on monday at 09:00", "tonight".
  // Without `loose`, a bare number ("om 5") is not a time, so "om 5 appels te kopen" stays reminder text.
  function parseTime(raw, loose = false) {
    let s = prep(raw);
    const relative = s.match(/^(?:over|binnen|in|na) (.+)$/);
    if (relative) { const d = duration(relative[1]); if (d) return `in ${englishDuration(d)}`; }
    const period = takePeriod(s);
    s = period.s;
    const words = s ? s.split(' ') : [];
    let day = null, rest = s;
    for (let k = Math.min(4, words.length); k >= 1 && !day; k--) {
      const head = readDay(words.slice(0, k).join(' ')), tail = !head && readDay(words.slice(-k).join(' '));
      if (head) { day = head; rest = words.slice(k).join(' '); } else if (tail) { day = tail; rest = words.slice(0, -k).join(' '); }
    }
    rest = rest.replace(/^(?:om|rond|tegen|vanaf|op) /, '').trim();
    const part = period.part || (day && day.part);
    if (!rest) {
      if (!day) return null;
      if (day.unsayable) throw UNSAYABLE;
      if (!part) return day.day;
      return day.day === 'tonight' && part === 'avond' ? 'tonight' : `${day.day} at ${pad(PART_HOURS[part])}:00`;
    }
    const c = clock(rest, loose || !!day || !!period.part);
    if (!c) return null;
    if (day && day.unsayable) throw UNSAYABLE;
    // "vannacht om 2 uur" is early tomorrow morning.
    const dayText = day && (day.day === 'tonight' && part === 'nacht' && c.h < 7 ? 'tomorrow' : day.day);
    const time = withPart(c, part);
    return dayText ? `${dayText} at ${time}` : `at ${time}`;
  }
  const FREQ = new RegExp(`^(?:(?:elke|iedere) (dag|ochtend|morgen|middag|avond|werkdag|doordeweekse dag|${WD})(ochtend|middag|avond)?|(dagelijks)|(op werkdagen|doordeweeks|door de week)|op (${WD})(?:en|s)|(${WD})s)$`);
  // "elke dag om 8 uur" -> "every day at 08:00"; no clock means 09:00 (or the named part of the day).
  function recurring(raw) {
    const { s: text, part: period } = takePeriod(prep(raw));
    const words = text.split(' ');
    let freq = null, rest = '';
    for (let k = Math.min(3, words.length); k >= 1 && !freq; k--) {
      const head = words.slice(0, k).join(' ').match(FREQ), tail = !head && words.slice(-k).join(' ').match(FREQ);
      if (head) { freq = head; rest = words.slice(k).join(' '); } else if (tail) { freq = tail; rest = words.slice(0, -k).join(' '); }
    }
    if (!freq) return null;
    const word = freq[1] || freq[3] || freq[4] || freq[5] || freq[6];
    let every = 'day', part = period || freq[2];
    if (Object.hasOwn(WEEKDAYS, word)) every = WEEKDAYS[word];
    else if (/^(?:werkdag|doordeweekse dag|op werkdagen|doordeweeks|door de week)$/.test(word)) every = 'weekday';
    else if (/^(?:ochtend|morgen|middag|avond)$/.test(word)) part = part || word;
    rest = rest.replace(/^(?:om|rond|tegen) /, '');
    const c = rest ? clock(rest, true) : { h: PART_HOURS[part] ?? 9, m: 0, fixed: true };
    return c ? `every ${every} at ${withPart(c, part)}` : null;
  }

  // Splits "<time> <rest>" or "<rest> <time>", longest time first. A lone number is never a time on its own
  // ("hoofdstuk 5"), as in English; "om 5", "5 uur" and "morgen 5" still are.
  function leadingTime(text) {
    const words = text.split(' ');
    for (let i = words.length; i >= 1; i--) {
      const head = words.slice(0, i).join(' '), tail = words.slice(i).join(' ');
      const loose = (!tail && head.includes(' ')) || /[,:]$/.test(head) || /^(?:om|aan|eraan|dat|te)\b/i.test(tail);
      const every = recurring(head), when = every ? null : parseTime(head, loose);
      if (every || when) return { every, when, rest: tail };
    }
    return null;
  }
  function trailingTime(text) {
    const words = text.split(' ');
    for (let i = 1; i < words.length; i++) {
      const head = words.slice(0, i).join(' '), tail = words.slice(i).join(' ');
      const every = recurring(tail), when = every ? null : parseTime(tail, tail.includes(' '));
      if (every || when) return { every, when, rest: head.replace(/[,:]$/, '') };
    }
    return null;
  }

  // "om mama te bellen" -> "mama bellen", "dat ik de bank moet bellen" -> "de bank bellen", "aan de vergadering" -> "de vergadering".
  function task(text) {
    let t = text.trim().replace(/^[,:;]\s*/, '').replace(/[,:;]$/, '').replace(/^(?:eraan|aan|om|dat)\s+/i, '');
    let m;
    if ((m = t.match(/^ik (.+) (?:moet|moeten) (\S+)$/i))) return `${m[1]} ${m[2]}`;
    t = t.replace(/^te\s+/i, '');
    if ((m = t.match(/^(?:(.*) )?(op|af|in|uit|aan|mee|terug|weg|toe|bij|na|los|door|vast|buiten|binnen) te (\S+)$/i))) return `${m[1] ? m[1] + ' ' : ''}${m[2]}${m[3]}`;
    if ((m = t.match(/^(?:(.*) )?te (\S+)$/i))) return `${m[1] ? m[1] + ' ' : ''}${m[2]}`;
    return t;
  }
  // Time first is the canonical form that survives any reminder text: "remind me <T> to <text>".
  function reminder(body) {
    let b = body.trim().replace(/^(?:(?:alsjeblieft|alstublieft|aub|even|eens),?\s+)+/i, '').replace(/^[,:]\s*/, '').replace(/^er ?aan\b[,:]?\s*/i, '');
    let split = false;
    if (/^er\s/i.test(b)) { b = b.slice(3); split = true; }
    // "straks" / "later" name no time; the reminder handler asks for one.
    b = b.replace(/^(?:straks|later|zometeen|zo meteen|dadelijk)\s+/i, '');
    if (!b) return 'remind me';
    // "dat ik morgen de huur moet betalen": the time sits inside the clause.
    const clause = b.match(/^(?:eraan\s+)?dat ik (.+) (?:moet|moeten) (\S+)$/i), inner = clause && leadingTime(clause[1]);
    if (inner && inner.rest && !inner.every) return `remind me ${inner.when} to ${inner.rest} ${clause[2]}`;
    const found = leadingTime(b) || trailingTime(b);
    let rest = found ? found.rest : b;
    if (split) rest = rest.replace(/^aan\b\s*/i, '');
    const text = task(rest);
    if (found?.every) return text ? `remind me to ${text} ${found.every}` : 'remind me';
    if (found) return text ? `remind me ${found.when} to ${text}` : `remind me ${found.when}`;
    return text ? `remind me to ${text}` : 'remind me';
  }

  const TASKS = /^(?:taken|taak|takenlijst|to-?do'?s?|to ?do|to-?do-?lijst|todolijst|to do lijst|actiepunten)$/iu;
  const OWNER = /^(?:mijn|m'n|de|het|onze|jouw)\s+/iu;
  // "mijn boodschappenlijst" -> "boodschappen", "de lijst Boodschappen" -> "Boodschappen", "mijn taken" -> "tasks".
  // `owned` asks for "mijn/de ..." or a single word, so "<item> op <list>" splits unambiguously.
  function listName(ref, owned) {
    let r = ref.trim();
    const had = OWNER.test(r);
    r = r.replace(OWNER, '');
    if (owned && !had && /\s/.test(r)) return null;
    if (TASKS.test(r)) return 'tasks';
    if (had && /^boodschappen$/i.test(r)) return r;
    let m = r.match(/^lijst(?:je)?\s+(?:(?:met de naam|met als naam|met naam|genaamd|met|voor|van)\s+)?(.+)$/iu);
    if (m) return m[1];
    m = r.match(/^(.+?)[ -]?lijst(?:je)?$/iu);
    return m ? (TASKS.test(m[1]) ? 'tasks' : m[1]) : null;
  }
  function collectionName(ref, owned) {
    let r = ref.trim();
    const had = OWNER.test(r);
    r = r.replace(OWNER, '');
    if (owned && !had && /\s/.test(r)) return null;
    const m = r.match(/^(?:verzameling|collectie)\s+(?:(?:met de naam|met als naam|met naam|genaamd|met|voor|van)\s+)?(.+)$/iu)
      || r.match(/^(.+?)[ -]?(?:verzameling|collectie)$/iu);
    return m ? m[1] : null;
  }
  // "<item> <connector> <reference>", trying each connector until the right side is a reference.
  function split(text, connectors, resolve) {
    for (const m of text.matchAll(new RegExp(` (?:${connectors})(?= )`, 'giu'))) {
      const item = text.slice(0, m.index).trim(), name = resolve(text.slice(m.index + m[0].length + 1));
      if (item && name) return { item, name };
    }
    return null;
  }
  const listRef = name => name === 'tasks' ? 'my tasks list' : `my ${name} list`;

  const FOLDERS = { documenten: 'documents', downloads: 'downloads', download: 'downloads', afbeeldingen: 'pictures', "foto's": 'pictures', fotos: 'pictures',
    bureaublad: 'desktop', muziek: 'music', "video's": 'videos', videos: 'videos', home: 'home', thuismap: 'home', gebruikersmap: 'home',
    basismap: 'home', 'persoonlijke map': 'home', 'persoonlijke': 'home' };
  const APPS = { kladblok: 'notepad', rekenmachine: 'calculator', instellingen: 'settings', 'windows-instellingen': 'windows settings',
    'windows instellingen': 'windows settings', taakbeheer: 'task manager', verkenner: 'file explorer', bestandsverkenner: 'file explorer',
    opdrachtprompt: 'command prompt', configuratiescherm: 'control panel', knipprogramma: 'snipping tool' };
  const UNIT_NAMES = { c: 'celsius', celsius: 'celsius', f: 'fahrenheit', fahrenheit: 'fahrenheit', k: 'kelvin', kelvin: 'kelvin',
    mm: 'mm', millimeter: 'mm', millimeters: 'mm', cm: 'cm', centimeter: 'cm', centimeters: 'cm', m: 'm', meter: 'm', meters: 'm',
    km: 'km', kilometer: 'km', kilometers: 'km',
    inch: 'inches', inches: 'inches', duim: 'inches', voet: 'feet', feet: 'feet', ft: 'feet', yard: 'yards', yards: 'yards', yd: 'yards',
    mijl: 'miles', mijlen: 'miles', mile: 'miles', miles: 'miles', mi: 'miles', mg: 'mg', milligram: 'mg', g: 'g', gram: 'g',
    kg: 'kg', kilo: 'kg', "kilo's": 'kg', kilos: 'kg', kilogram: 'kg', ounce: 'oz', ounces: 'oz', oz: 'oz',
    pond: 'pounds', ponden: 'pounds', pound: 'pounds', pounds: 'pounds', lb: 'pounds', lbs: 'pounds',
    ml: 'ml', milliliter: 'ml', milliliters: 'ml', l: 'liters', liter: 'liters', liters: 'liters', gallon: 'gallons', gallons: 'gallons', gal: 'gallons' };
  const UNIT = `(?:graden )?°? ?(${Object.keys(UNIT_NAMES).sort((a, b) => b.length - a.length).join('|')})`;
  const VALUE = `(-?\\d+(?:[.,]\\d+)?|min \\d+(?:[.,]\\d+)?|${NUM})`;
  const valueOf = v => /^min /.test(v) ? -Number(v.slice(4).replace(',', '.')) : /\d/.test(v) ? Number(v.replace(',', '.')) : number(v);
  // "5 km naar mijlen", "reken 25 graden celsius om naar fahrenheit", "hoeveel mijl is 5 km".
  function conversion(text) {
    // "30 graden" without a scale means Celsius.
    const s = prep(text).replace(/\bgraden\b(?! ?°? ?(?:celsius|fahrenheit|kelvin|c|f|k)\b)/g, 'graden celsius');
    let m = s.match(new RegExp(`^(?:(?:reken|zet|converteer|wat is|hoeveel is|hoeveel zijn) )?${VALUE} ${UNIT} (?:om )?(?:naar|in|tot|is hoeveel) ${UNIT}(?: om)?$`));
    let value, from, to;
    if (m) [value, from, to] = [m[1], m[2], m[3]];
    else if ((m = s.match(new RegExp(`^hoeveel ${UNIT} (?:is|zijn|gaan er in) ${VALUE} ${UNIT}$`)))) [value, from, to] = [m[2], m[3], m[1]];
    else return null;
    const n = valueOf(value);
    return n === null || !Number.isFinite(n) ? null : `${n} ${UNIT_NAMES[from]} to ${UNIT_NAMES[to]}`;
  }
  // "4 plus 4", "wat is 21 keer 2", "2,5 maal 4", "min 4 min 2", "honderd gedeeld door vijf".
  function calculation(text) {
    if (/^[\d\s.+\-*/(),]+$/.test(text)) return null;
    let s = prep(text).replace(/^(?:wat is|hoeveel is|bereken|reken uit|reken|wat krijg je als je)\s+/, '').replace(/ uit$/, '')
      .replace(/(\d)\.(?=\d{3}(?!\d))/g, '$1').replace(/(\d),(\d)/g, '$1.$2')
      .replace(/vermenigvuldigd met|gedeeld door|delen door/g, w => w[0] === 'v' ? '*' : '/')
      .replace(/(\d)\s*x\s*(?=\d)/g, '$1 * ').replace(/[×]/g, '*').replace(/[÷]/g, '/').replace(/([()+\-*/])/g, ' $1 ');
    s = s.replace(new RegExp(NUM.replace('\\d+|', ''), 'g'), w => { const n = number(w); return n === null ? w : String(n); });
    const ops = { plus: '+', min: '-', minus: '-', negatief: '-', keer: '*', maal: '*' };
    const tokens = s.split(/\s+/).filter(Boolean).map(w => ops[w] || w);
    const expression = tokens.join(' ');
    return /^[\d\s.+\-*/()]+$/.test(expression) && /\d\s*[+\-*/]\s*[-(]*\s*\d/.test(expression) ? expression : null;
  }
  // Indirect questions after "vertel me", "weet je", "ik wil weten": "hoe laat het is", "wie Ada Lovelace was".
  function indirect(text) {
    let m;
    if ((m = text.match(/^hoe laat het (?:nu )?is(?: in (.+))?$/i))) return m[1] ? `what time is it in ${m[1]}` : 'what time is it';
    if (/^(?:(?:welke dag|welke datum|de hoeveelste|wat voor dag) het|wat de datum) (?:vandaag )?is$/i.test(text)) return 'what is the date';
    if ((m = text.match(/^(?:hoe het weer|wat voor weer het) (?:vandaag |nu )?is(?: in (.+))?$/i))) return m[1] ? `weather in ${m[1]}` : 'my weather';
    if (/^(?:wat mijn naam is|hoe ik heet|wie ik ben)$/i.test(text)) return "what's my name";
    if (/^hoe het (?:met (?:je|jou) )?gaat$/i.test(text)) return 'how are you';
    if ((m = text.match(/^wie (.+) (is|was|waren)$/i))) return `who ${m[2].toLowerCase() === 'is' ? 'is' : 'was'} ${m[1]}`;
    if ((m = text.match(/^wat (.+) betekent$/i))) return `define ${m[1]}`;
    if ((m = text.match(/^wat (.+) is$/i)) && !/^(?:er|dat|dit|het)$/i.test(m[1])) return `what is ${m[1]}`;
    return null;
  }

  const CALENDAR = { vergadering: 'meeting', meeting: 'meeting', overleg: 'meeting', afspraak: 'appointment', evenement: 'event',
    gebeurtenis: 'event', activiteit: 'event', 'agenda-item': 'event', agendapunt: 'event', gesprek: 'call', telefoongesprek: 'call', belafspraak: 'call' };
  // "<title> <time>" -> "<title> <T>"; a day without a clock gets 09:00 (21:00 tonight), as the calendar needs a clock.
  function calendarEvent(type, connector, typeWord, rest) {
    if (!rest) return null;
    // English has no absolute dates ("op 12 oktober", "op 12-10"), so these stay with the AI rather than land on the wrong day.
    // Only a date the event is "op" (or that opens the rest) is its day; "over de release van 3 mei" is a topic.
    if (/(?:^|\bop )(?:\d{1,2}(?:e|ste|de)?|\p{L}+) (?:jan(?:uari)?|feb(?:ruari)?|mrt|maart|apr(?:il)?|mei|juni?|juli?|aug(?:ustus)?|sept?(?:ember)?|okt(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b|(?:^|\bop )\d{1,2}[-/]\d{1,2}\b/iu.test(rest)) return null;
    // "plan een vergadering over 2 uur" is in two hours, not about "2 uur".
    const relative = /^over$/i.test(connector || '') && parseTime(`over ${rest}`);
    if (relative) return `schedule ${type === 'meeting' || type === 'call' ? 'a' : 'an'} ${type} about ${typeWord} ${relative}`;
    // The whole rest first: trailingTime always keeps one word as title, so "morgen om 15 uur" would lose its day.
    const whole = parseTime(rest, rest.includes(' '));
    let found = whole ? { when: whole, rest: '' } : trailingTime(rest);
    // "voor morgen om 15:00 bij de huisarts": time first, then the title with its own connector.
    if (!found && (found = leadingTime(rest)) && !found.every) {
      const c = found.rest.match(/^(over|voor|met|bij|:)\s+(.+)$/i);
      if (c) { connector = c[1]; found.rest = c[2]; }
    }
    // "met Jan om 15 uur over het budget": a time between two parts of the title, the second opened by a connector.
    const words = rest.split(' ');
    for (let i = 1; !found && i < words.length - 2; i++) {
      // "van 3 uur" is a duration, "tot 5 uur" an end time: neither is when it starts.
      if (/^(?:van|tot|voor|na|vanaf|tussen)$/i.test(words[i - 1])) continue;
      for (let j = words.length - 2; j > i && !found; j--) {
        const when = /^(?:over|voor|met|bij)$/i.test(words[j]) && parseTime(words.slice(i, j).join(' '), j - i > 1);
        if (when) found = { when, rest: [...words.slice(0, i), ...words.slice(j)].join(' ') };
      }
    }
    // The calendar has no repeating events: "elke maandag om 9 uur" is left to the AI rather than booked once.
    if (found?.every) return null;
    let title = (found ? found.rest : rest || '').trim();
    // Lower case only: "met Elke" is a name.
    if (found && /(?:^| )(?:elke|iedere)$/.test(title)) return null;
    if (connector && /^met$/i.test(connector)) title = `${typeWord} met ${title}`;
    if (!title) title = typeWord;
    if (!found) return `schedule ${type === 'meeting' || type === 'call' ? 'a' : 'an'} ${type} about ${title}`;
    const when = /^(?:today|tomorrow|on (?:next )?\w+)$/.test(found.when) ? `${found.when} at 09:00` : found.when === 'tonight' ? 'tonight at 21:00' : found.when;
    return `schedule ${type === 'meeting' || type === 'call' ? 'a' : 'an'} ${type} about ${title} ${when}`;
  }

  // Forecast periods. Past days, parts of a day and later weeks pass on as English the weather handler declines.
  const PERIODS = { overmorgen: 'the day after tomorrow', gisteren: 'yesterday', vanavond: 'tonight', vannacht: 'tonight', vanochtend: 'this morning',
    vanmorgen: 'this morning', vanmiddag: 'this afternoon', 'volgende week': 'next week', 'deze week': 'this week' };
  const DAY_PARTS = { ochtend: 'morning', morgen: 'morning', middag: 'afternoon', avond: 'evening', nacht: 'night' };
  const PERIOD = new RegExp(`(?:^| )(?:(?:voor|van|op|in) )?(?:(?:(dit|komend|komende|het|volgend|volgende) )?(weekend)|(?:(aanstaande|komende|volgende) )?(morgen|${WD}) ?(ochtend|morgen|middag|avond|nacht)?(?: aanstaande)?|(${Object.keys(PERIODS).join('|')}))(?= |$)`, 'i');
  function period(m) {
    if (m[2]) return /^volgend/i.test(m[1] || '') ? 'next weekend' : 'this weekend';
    if (m[6]) return PERIODS[m[6].toLowerCase()];
    const day = m[4].toLowerCase(), base = day === 'morgen' ? 'tomorrow' : `${/^volgende$/i.test(m[3] || '') ? 'next' : 'on'} ${WEEKDAYS[day]}`;
    return m[5] ? `${base} ${DAY_PARTS[m[5].toLowerCase()]}` : base;
  }
  function weather(text) {
    let s = text, when = null, m;
    s = s.replace(PERIOD, (...match) => { when = period(match); return ' '; }).replace(/\s+/g, ' ').trim();
    s = s.replace(/ (?:vandaag|nu|buiten|hier|op dit moment|momenteel|in mijn omgeving|in de buurt|bij mij)(?= |$)/gi, '').trim();
    const core = '(?:(?:gaat|zal) het (?:regenen|sneeuwen|onweren|stormen|vriezen)|(?:regent|sneeuwt|onweert|vriest) het|(?:hoe|wat) (?:is|wordt|was) (?:het|de) (?:weer|weerbericht|weersverwachting|weersvoorspelling|temperatuur)(?: er)?(?: uit)?|wat voor weer (?:is|wordt) het|wat voor weer|hoe ziet het weer (?:er )?uit|hoe (?:warm|koud|heet) (?:is|wordt) het|hoeveel graden (?:is|wordt) het|(?:is|wordt) het (?:mooi|lekker|goed|slecht) weer|(?:toon|laat|geef|wat zegt)(?: me| mij)? (?:het |de |mijn )?(?:weer|weerbericht|weersverwachting|weersvoorspelling|temperatuur)(?: zien)?|(?:mijn |het |de )?(?:weer|weerbericht|weersverwachting|weersvoorspelling|temperatuur))';
    let city = null;
    if ((m = s.match(new RegExp(`^${core} (?:in|voor|van|te|rond) (.+)$`, 'iu')))) city = m[1];
    else if ((m = s.match(/^(?:het )?(?:weerbericht|weersverwachting|weersvoorspelling) (?!zien$)(.+)$/iu))) city = m[1];
    else if (!new RegExp(`^${core}$`, 'iu').test(s)) return null;
    if (city && /^(?:hier|mijn omgeving|de buurt|mijn stad|mijn woonplaats)$/i.test(city)) city = null;
    if (when) return city ? `weather in ${city} ${when}` : `what's the weather ${when}`;
    return city ? `weather in ${city}` : 'my weather';
  }

  // "hoe is de luchtkwaliteit in Utrecht", "luchtkwaliteit Den Haag". Indoor places ("in huis", "op kantoor") and topics stay search.
  function airQuality(text) {
    const s = text.replace(/ (?:checken|controleren|opzoeken|bekijken|zien)$/i, '')
      .replace(/ (?:vandaag|nu|buiten|hier|morgen|vanavond|op dit moment|momenteel|op het moment|in mijn omgeving|in de buurt|bij mij)(?= |$)/gi, '').trim();
    const word = '(?:luchtkwaliteit|luchtkwaliteitsindex)';
    const core = `(?:(?:hoe|wat) is (?:de|mijn) (?:${word}|luchtvervuiling)|hoe (?:schoon|vies|vuil|goed|slecht|vervuild) is de lucht|hoe erg is de luchtvervuiling|(?:toon|geef|check|controleer)(?: me| mij)? (?:de |mijn )?${word}|(?:de |mijn )?${word})`;
    let m;
    if (new RegExp(`^${core}$`, 'iu').test(s)) return "what's the air quality";
    if ((m = s.match(new RegExp(`^${core} (?:in|voor|van|te|rond)(?: (.+))?$`, 'iu')))) {
      const place = m[1];
      if (!place) return 'air quality in';
      if (/^(?:hier|de buurt|mijn omgeving|mijn stad|mijn woonplaats)$/i.test(place)) return "what's the air quality";
      if (/^(?:(?:mijn|m'n|de|het|ons|onze) \p{Ll}|(?:huis|thuis|kantoor|school|werk|binnen|bed)$)/u.test(place)) return null;
      return `air quality in ${place}`;
    }
    // Without a preposition the place needs a capital, so "luchtkwaliteit verbeteren" is not a town.
    if ((m = s.match(/^(?:[Dd]e )?[Ll]uchtkwaliteit(?:sindex)? (\p{Lu}\S*(?: \S+){0,2})$/u))) return `${m[1]} air quality`;
    return null;
  }

  function translate(t) {
    let m, r;
    const low = t.toLowerCase();

    // Power. These must be emitted exactly: the English grammar does not unwrap them.
    const YES = '^(?:ja|jawel|jazeker)(?: (?:hoor|graag|zeker|prima|natuurlijk|doe maar|is goed))?[,.!]? ';
    if (new RegExp(YES + '(?:afsluiten|sluit (?:maar )?af|zet (?:hem |maar |hem maar )?uit|uitzetten|uitschakelen)$', 'i').test(t)) return 'yes, shut down';
    if (new RegExp(YES + '(?:opnieuw opstarten|herstarten|herstart(?: maar)?|start (?:maar )?opnieuw(?: op)?)$', 'i').test(t)) return 'yes, restart';
    const DEVICE = '(?:computer|pc|laptop|scherm|apparaat|systeem)';
    if (new RegExp(`^(?:vergrendel|lock|blokkeer)(?: de| het| mijn| m'n)? ${DEVICE}$|^(?:zet |doe )?(?:de |mijn |m'n )?(?:computer|pc|laptop) op slot$|^(?:de |het |mijn )?${DEVICE} vergrendelen$`, 'i').test(t)) return 'lock computer';
    if (new RegExp(`^(?:zet|sluit|schakel)(?: de| het| mijn| m'n)? ${DEVICE} (?:uit|af)$|^(?:de |mijn )?${DEVICE} (?:afsluiten|uitzetten|uitschakelen)$|^sluit windows af$`, 'i').test(t)) return 'shut down computer';
    if (new RegExp(`^herstart(?: de| mijn| m'n)? ${DEVICE}$|^start (?:de |mijn |m'n )?${DEVICE} opnieuw(?: op)?$|^(?:de |mijn )?${DEVICE} (?:opnieuw opstarten|herstarten|rebooten)$`, 'i').test(t)) return 'restart computer';
    if (/^(?:afmelden|meld (?:me|mij) af|uitloggen|log (?:me |mij )?uit|(?:afmelden|uitloggen) (?:bij|van) windows)$/i.test(t)) return 'sign out';

    // Ringing alerts.
    if (/^(?:stop|zet|schakel) (?:de |het |die |dat )?(?:wekker|alarm|herinnering|melding)(?: uit)?$|^(?:de |het )?(?:wekker|alarm) (?:uit|stoppen|uitzetten)$/i.test(t)) return 'stop the alarm';
    if (/^(?:zet (?:het |hem |'m )?uit|stop (?:het|hem|ermee)|uit|uitzetten|ik ben (?:al )?wakker|negeer|negeren|wegdoen|stil|stilte|wees stil)$/i.test(t)) return 'dismiss';
    if (/^(?:snooze|snoozen|sluimer|sluimeren|sluimerstand|uitstellen|stel (?:het |hem |de wekker |het alarm )?uit|nog even|nog effe|nog (?:even|effe|ff) slapen)$/i.test(t)) return 'snooze';
    if ((m = t.match(/^(?:snooze|snoozen|sluimer|sluimeren|stel(?: het| hem| de wekker| het alarm)?)(?: (?:de wekker|het alarm))?(?: (?:voor|met|nog))? (.+?)(?: uit)?$/i))
      || (m = t.match(/^(?:geef (?:me|mij) )?nog (.+)$/i))) {
      const d = duration(m[1]);
      if (d && d % 60 === 0) return /^(?:geef|nog)/i.test(t) ? `${d / 60} more minutes` : `snooze for ${d / 60} minutes`;
    }

    // Timers.
    if ((m = t.match(/^(annuleer|stop|verwijder|wis|beëindig|beeindig|zet) (?:de |mijn |het )?(?:(.+?)[ -]?)?timer(?: uit| af)?$/i))
      && (m[1].toLowerCase() !== 'zet' || / uit$/i.test(t)) && !/^(?:the|my)\b/i.test(m[2] || '')) {
      const verb = m[1].toLowerCase() === 'stop' ? 'stop' : 'cancel';
      return m[2] ? `${verb} the ${m[2]} timer` : `${verb} the timer`;
    }
    if ((m = t.match(/^(annuleer|stop|verwijder) (?:de |mijn )?timer (?:genaamd|met de naam|voor|van) (?:de |het )?(.+)$/i))) return `cancel the ${m[2]} timer`;
    if (/^(?:toon|laat|bekijk|geef)?(?: me| mij)? ?(?:mijn |de |alle )?(?:actieve |lopende )?timers?(?: zien)?$|^welke timers (?:heb ik|lopen er)(?: lopen)?$|^hoe ?lang (?:nog|duurt (?:de|mijn) timer nog)$|^hoeveel tijd (?:is er nog|heb ik nog|resteert er|staat er nog|nog)(?: over)?(?: op (?:de|mijn) timer)?$/i.test(t)
      && !/^timer$/i.test(t)) return 'show timers';
    const timer = rest => {
      const labelled = rest.match(/^(.+?) (?:genaamd|met de naam|met als naam|met naam|die heet|en noem hem|noem hem|voor) (.+)$/i);
      let d = labelled && duration(labelled[1]), label = labelled && labelled[2].replace(/^(?:de|het) /i, '');
      if (!d) { d = duration(rest); label = null; }
      return d ? `set a timer for ${englishDuration(d)}${label ? ' named ' + label : ''}` : null;
    };
    if ((m = t.match(/^(?:zet|stel|start|maak|begin|zet me)(?: een| de| 'n)?(?: nieuwe)? (?:timer|kookwekker|eierwekker)(?: in)?(?: (?:op|voor|van|met))? (.+?)(?: in)?$/i))
      || (m = t.match(/^(?:een )?(?:timer|kookwekker|eierwekker)(?: (?:op|voor|van))? (.+)$/i))) {
      if ((r = timer(m[1]))) return r;
    }
    if ((m = t.match(/^(?:zet|stel|start|maak)(?: een| de| 'n)? (.+?)[ -]?timer (?:van|op|voor) (.+)$/i)) && !duration(m[1]) && (r = duration(m[2]))) {
      return `set a timer for ${englishDuration(r)} named ${m[1]}`;
    }
    if ((m = t.match(/^(?:(?:zet|stel|start|maak)(?: een| de)? |een )?(.+?)[ -]?timer(?: (?:genaamd|met de naam|voor) (.+?))?(?: in)?$/i))) {
      const d = duration(m[1]);
      if (d) return `set a timer for ${englishDuration(d)}${m[2] ? ' named ' + m[2].replace(/^(?:de|het) /i, '') : ''}`;
    }

    // Alarms.
    const alarm = text => { const when = parseTime(text, true); return when ? `set an alarm for ${when.replace(/^(?:at|on) /, '')}` : null; };
    if ((m = t.match(/^(?:zet|stel|maak|plan)(?: me| mij)?(?: een| de| 'n| mijn| m'n)?(?: nieuwe)? (?:wekker|alarm)(?: in)?(?: (?:om|op|voor|tegen|rond))? (.+?)(?: in)?$/i))
      || (m = t.match(/^(?:wekker|alarm)(?: (?:om|op|voor))? (.+)$/i))
      || (m = t.match(/^(?:wek|maak) (?:me|mij)(?: wakker)?(?: (?:om|op))? (.+?)(?: wakker)?$/i))) {
      if ((r = alarm(m[1]))) return r;
    }

    // Reminders.
    if (/^(?:toon|laat|bekijk|geef|open|lees)?(?: me| mij)? ?(?:al )?(?:mijn |de )?herinneringen(?: zien| voor)?$|^welke herinneringen (?:heb ik|staan er)(?: nog)?(?: open| ingesteld)?$|^wat zijn mijn herinneringen$/i.test(t)) return 'show reminders';
    if ((m = t.match(/^herinner (?:me|mij)(?: (.+))?$/i))) return reminder(m[1] || '');
    if ((m = t.match(/^(?:maak|zet|stel|creëer|creeer|plan|voeg)(?: me| mij)?(?: een| 'n)?(?: nieuwe)? herinnering(?: in| toe)?(?:(?: voor)?:? (.+?))?(?: in| toe)?$/i))
      || (m = t.match(/^(?:nieuwe |een )?herinnering(?: (?:instellen|maken|aanmaken))?$/i))) return reminder(m[1] || '');

    // Lists and collections.
    if (/^(?:toon|open|laat|bekijk|ga naar)?(?: me| mij)? ?(?:mijn |de |alle )?(?:verzamelingen|collecties)(?: zien)?$/i.test(t)) return 'show my collections';
    if (/^(?:to-?do-?lijst|todolijst|takenlijst|to do lijst)$/i.test(t)) return 'to-do list';
    if ((m = t.match(/^(?:maak|creëer|creeer|start|begin)(?: een| 'n| mijn)?( nieuwe)? (.+?)(?: aan)?$/i)) || (m = t.match(/^(?:een )?(nieuwe) (.+)$/i))) {
      if ((r = listName(m[2], false))) return `create a ${r} list`;
      if ((r = collectionName(m[2], false))) return `create a collection called ${r}`;
      if (/^(?:verzameling|collectie)$/i.test(m[2])) return 'create a new collection';
    }
    if ((m = t.match(/^(?:voeg|zet|schrijf|plaats|doe|sla|bewaar) (.+?)(?: (?:toe|bij|erbij|op))?$/i))) {
      const body = m[1];
      if ((r = split(body, 'toe aan|aan|op|bij|in|onder', ref => listName(ref, true)))) return `add ${r.item.replace(/ (?:toe|op|erbij|ook)$/i, '')} to ${listRef(r.name)}`;
      if ((r = split(body, 'toe aan|aan|in|bij|op', ref => collectionName(ref, true)))) return `add ${r.item.replace(/ (?:toe|op)$/i, '')} to my ${r.name} collection`;
    }
    if ((m = t.match(/^(?:voeg toe aan|zet op) (.+?):\s*(.+)$/i)) && (r = listName(m[1], true))) return `add ${m[2]} to ${listRef(r)}`;
    if ((m = t.match(/^(?:vink|streep|markeer|kruis) (.+?)(?: (?:af|door|als (?:gedaan|klaar|voltooid|afgerond)))?$/i))
      && (r = split(m[1], 'op|in|van', ref => listName(ref, true)))) return `mark ${r.item.replace(/ (?:af|door|als (?:gedaan|klaar|voltooid|afgerond))$/i, '')} as done on ${listRef(r.name)}`;
    if ((m = t.match(/^(?:verwijder|haal|schrap|wis|gooi) (.+?)(?: (?:af|weg|eraf|eruit|uit))?$/i))) {
      if ((r = split(m[1], 'van|uit|af van', ref => listName(ref, true)))) return `remove ${r.item} from ${listRef(r.name)}`;
      if ((r = split(m[1], 'uit|van', ref => collectionName(ref, true)))) return `remove ${r.item} from my ${r.name} collection`;
    }
    if (/^(?:wat zijn mijn taken|welke taken heb ik|wat moet ik nog doen)$/i.test(t)) return 'show my tasks';
    if ((m = t.match(/^(?:(?:toon|laat|lees|open|bekijk|geef)(?: me| mij)?|wat (?:staat|zit|is) er (?:nog )?(?:op|in)|wat staat (?:er )?op|wat moet er (?:nog )?op|wat heb ik op) (.+?)(?: (?:zien|voor))?$/i))) {
      if ((r = listName(m[1], true))) return r === 'tasks' ? 'show my tasks' : `read my ${r} list`;
      if ((r = collectionName(m[1], true)) && OWNER.test(m[1])) return `show my ${r} collection`;
    }

    // Notebook and folders.
    if (/^(?:open |toon |bekijk |ga naar )?(?:mijn |het )?(?:notitieblok|notebook)$/i.test(t)) return 'notebook';
    if (/^(?:(?:open|toon|bekijk|laat)(?: me)? )?(?:mijn |de )?notities(?: zien)?$/i.test(t)) return 'show notes';
    if (/^(?:(?:open|toon|bekijk|laat)(?: me)? )?(?:mijn |de |alle )?lijsten(?: zien)?$/i.test(t)) return 'show lists';
    if ((m = low.match(/^(?:open|toon|ga naar|laat)(?: me)? (?:mijn |de |het |m'n )?(?:map )?(.+?)(?:[ -]?map)?(?: zien)?$/)) && Object.hasOwn(FOLDERS, m[1])) return `open ${FOLDERS[m[1]]}`;

    // Volume and media.
    if ((m = low.match(/^(?:(?:zet|stel|draai|verander|wijzig) )?(?:het |de )?(?:volume|geluid|geluidsniveau|geluidsvolume)(?: in)? (?:(?:op|naar|tot) )?(.+?)(?: ?%| procent)?(?: (?:zetten|instellen|in))?$/))) {
      const level = /^(?:max|maximaal|maximum|vol)$/.test(m[1]) ? 100 : number(m[1]);
      if (level !== null && level <= 100) return `set volume to ${level}`;
    }
    const UP = 'omhoog|hoger|harder|luider', DOWN = 'omlaag|lager|zachter|stiller';
    if ((m = low.match(new RegExp(`^(?:(?:zet|draai|doe|maak|kan) )?(?:(?:het |de )?(?:volume|geluid|muziek|het) )?(?:wat |iets |een beetje |een stukje |nog )*(${UP}|${DOWN})(?: zetten)?$|^(?:het |de )?(?:geluid|volume|muziek) (?:mag|kan) (?:wat |iets |een beetje |nog )*(${UP}|${DOWN})$|^(verhoog|verlaag) (?:het|de) (?:volume|geluid)$`)))) {
      return new RegExp(`^(?:${UP}|verhoog)$`).test(m[1] || m[2] || m[3]) ? 'volume up' : 'volume down';
    }
    if (/^(?:demp(?:en)?(?: (?:het|de))?(?: (?:geluid|volume|audio|luidsprekers))?|(?:het |de )?(?:geluid|volume|audio) (?:dempen|uit)|zet (?:het |de )?(?:geluid|volume) (?:uit|op stil)|mute)$/.test(low)) return 'mute';
    if (/^(?:(?:het )?(?:dempen|demping) (?:op)?heffen|hef (?:het dempen|de demping) op|(?:het |de )?(?:geluid|volume) (?:weer )?aan|zet (?:het |de )?(?:geluid|volume) (?:weer )?aan|ontdemp(?:en)?|niet meer dempen|unmute)$/.test(low)) return 'unmute';
    if (/^(?:wat is (?:het|mijn) volume|hoe (?:hard|luid) staat (?:het|de|mijn)(?: (?:volume|geluid|muziek))?(?: nu)?|op hoeveel staat (?:het|de) (?:volume|geluid)|volumestatus|volume-status)$/.test(low)) return 'volume status';
    if (/^(?:speel|speel af|afspelen|speel (?:de |wat |mijn )?muziek(?: af)?|(?:de |mijn )?muziek (?:afspelen|aan)|start (?:de |mijn )?muziek|zet (?:de |wat |een )?(?:muziek|muziekje) (?:aan|op)|play)$/.test(low)) return 'play music';
    if (/^(?:hervat(?:ten)?(?: (?:de |het )?(?:muziek|afspelen))?|ga (?:verder|door) met (?:afspelen|de muziek)|verder (?:afspelen|spelen)|speel verder|ga (?:maar )?(?:verder|door))$/.test(low)) return 'resume';
    if (/^(?:pauze|pauzeer|pauzeren|pauzeer (?:de |het )?(?:muziek|afspelen|nummer)|(?:de )?muziek (?:pauzeren|op pauze)|zet (?:de muziek |het )?op pauze|even pauze)$/.test(low)) return 'pause';
    if (/^(?:volgende?|volgende? (?:nummer|track|liedje|song)|(?:sla|skip)(?: (?:dit|het|deze) (?:nummer|liedje|track))? over|(?:(?:dit |het |deze )?(?:nummer|liedje|track) )?overslaan|(?:ga naar|speel) (?:het )?volgende(?: nummer| liedje| track)?|skip)$/.test(low)) return 'next track';
    if (/^(?:vorige?|vorige? (?:nummer|track|liedje|song)|(?:ga )?(?:terug )?naar (?:het )?vorige (?:nummer|liedje|track)|speel (?:het )?vorige (?:nummer|liedje|track)(?: af)?|(?:een )?nummer terug)$/.test(low)) return 'previous track';
    if (/^(?:stop (?:de |het )?(?:muziek|afspelen|nummer|liedje)|stop met (?:afspelen|de muziek)|(?:de )?muziek (?:stoppen|uit)|zet (?:de )?muziek uit)$/.test(low)) return 'stop music';
    if (/^(?:stop|stoppen|hou op|houd op|ophouden)$/.test(low)) return 'stop';

    // Time, date, weather and My day.
    if ((m = t.match(/^(?:hoe laat is (?:het|'?t)|hoe laat|wat is de (?:huidige |lokale )?tijd|hoeveel uur is het|(?:de )?tijd) (?:nu |op dit moment |daar )*(?:in|te) (.+?)(?: nu| op dit moment)?$/i))) return `what time is it in ${m[1]}`;
    if (/^(?:hoe laat is (?:het|'?t)|hoe laat|wat is de (?:huidige )?tijd|wat is het tijdstip|hoeveel uur is het|(?:de |huidige )?tijd)(?: nu| op dit moment| precies)*$/.test(low)) return 'what time is it';
    if (/^(?:(?:welke|wat voor) dag (?:is het|zijn we)(?: vandaag)?|(?:wat is|welke) (?:de )?datum(?: is het)?(?: van)?(?: vandaag)?(?: is het)?|de hoeveelste (?:is het|zijn we)(?: vandaag)?|wat is het vandaag|(?:de )?datum(?: van vandaag)?|welke datum is het(?: vandaag)?|(?:welke|wat voor) (?:dag|datum) hebben we(?: vandaag)?)$/.test(low)) return 'what is the date';
    if (/^(?:(?:toon|laat|geef)(?: me| mij)? )?(?:mijn dag|mijn dagoverzicht|(?:het )?dagoverzicht|mijn agenda|mijn planning)(?: zien| voor vandaag| van vandaag)?$|^hoe ziet mijn dag (?:er ?)?uit$|^wat staat er (?:vandaag )?op (?:mijn|de|het) (?:agenda|planning|programma)(?: voor vandaag| vandaag)?$|^wat (?:heb|moet) ik vandaag(?: allemaal)?(?: doen| gepland| op (?:de|mijn) (?:agenda|planning))?$|^wat staat er vandaag (?:gepland|op het programma)$/.test(low)) return 'my day';
    if ((r = weather(t)) || (r = airQuality(t))) return r;

    // Calendar.
    const types = Object.keys(CALENDAR).join('|');
    // A final "in"/"op" is the verb's particle ("inplannen", "opzetten"); "zet ... om" (omzetten) moves an appointment.
    let event = t.replace(/ (?:in|op)$/i, '');
    // "plan morgen om 15 uur een vergadering": a time before the type word moves to the end.
    if ((m = event.match(new RegExp(`^(plan|maak|zet|boek|organiseer)(?: me| mij)? (.+?) (een|'n) ((?:nieuwe? )?(?:${types})\\b.*)$`, 'iu'))) && parseTime(m[2], true)) {
      event = `${m[1]} ${m[3]} ${m[4]} ${m[2]}`;
    }
    if (!/ om$/i.test(t) && (m = event.match(new RegExp(`^(?:plan|maak|zet|creëer|creeer|voeg|organiseer|boek)(?: me| mij)?(?: een| 'n)?(?: nieuwe?)? (${types}),?(?: in (?:mijn|de) agenda)?(?:(?: (over|voor|met|bij|:)|:)? (.+?))?(?: (?:in (?:mijn|de) agenda|toe))?$`, 'iu')))) {
      return calendarEvent(CALENDAR[m[1].toLowerCase()], m[2], m[1], m[3]);
    }
    if ((m = t.match(/^(?:zet|plaats|voeg) (.+?) (?:in|aan|toe aan) (?:mijn|de) agenda(?: toe)?(?: (.+))?$/i)) || (m = t.match(/^(?:zet|plaats) in (?:mijn|de) agenda:? (.+)$/i))) {
      return calendarEvent('event', null, 'afspraak', m[2] ? `${m[1]} ${m[2]}` : m[1]);
    }

    // Conversions and arithmetic.
    if ((r = conversion(t)) || (r = calculation(t))) return r;

    // Name and small talk.
    if (((m = t.match(/^(?:noem (?:me|mij)(?: maar)?|spreek (?:me|mij) aan met|mijn naam is|(?:vanaf nu|voortaan) heet ik|ik heet)(?: voortaan| vanaf nu)? (.{1,80}?)(?: voortaan| vanaf nu)?$/i))
      || (m = t.match(/^zeg maar (.{1,80}) tegen (?:me|mij)$/i)) || (m = t.match(/^(?:je|jij) mag (?:me|mij) (?:maar )?(.{1,80}) noemen$/i)))
      && !/^(?:je|jou|jullie|u|geen|niet|nooit)\b/i.test(m[1])) return `call me ${m[1]}`;
    if (/^(?:wat is (?:mijn|m'n) naam|hoe heet ik|hoe noem (?:je|jij) (?:me|mij)|wie ben ik|weet (?:je|jij) (?:hoe ik heet|mijn naam|wie ik ben))$/.test(low)) return "what's my name";
    if (/^(?:hallo|hoi|hey|hé|he) wereld$/.test(low)) return 'hello world';
    if (/^(?:hallo|hoi|hey|hee|hé|hai|goedemorgen|goedemiddag|goedenavond|goeiemorgen|goeiemiddag|goeienavond|hallo daar|hoi daar|yo)$/.test(low)) return 'hello';
    if (/^(?:hoe gaat (?:het|ie)|hoe gaat het (?:met (?:je|jou|u)|ermee|vandaag)(?: met (?:je|jou))?|hoe is (?:het|'t)(?: met (?:je|jou|u)| ermee)?|alles goed(?: met (?:je|jou))?|alles oké|alles oke|hoe staat het ervoor|hoe voel je je)$/.test(low)) return 'how are you';
    if (/^(?:bedankt|dank je|dank je wel|dankjewel|dankje|dank u|dank u wel|dankuwel|dank|merci|thanks|thx|ty|(?:heel erg|hartstikke|super|reuze|top|top,) bedankt|hartelijk dank|(?:bedankt|dank je|dankjewel|dank je wel) hoor)$/.test(low)) return 'thanks';
    if (/^(?:doei|doeg|dag|daag|doei doei|tot ziens|tot later|tot straks|tot zo|tot morgen|tot de volgende keer|houdoe|ajuus|later|welterusten|slaap lekker|goedenacht|fijne dag|fijne avond|vaarwel)$/.test(low)) return 'bye';
    if (/^(?:wie heeft (?:je|jou) (?:gemaakt|gebouwd|ontwikkeld|bedacht|geprogrammeerd)|door wie ben (?:je|jij) gemaakt|wie is (?:je|jouw) maker|wie zijn (?:je|jouw) makers)$/.test(low)) return 'who made you';
    if (/^(?:wie ben (?:je|jij)|wat ben (?:je|jij)|wat is (?:je|jouw) naam|hoe heet (?:je|jij)|stel (?:je|jezelf) (?:eens )?voor)$/.test(low)) return 'who are you';
    if (/^(?:ben (?:je|jij) (?:officieel|(?:een )?offici[eë]le(?: app| versie)?|(?:echt )?van microsoft|de echte(?: cortana)?)|is dit de offici[eë]le cortana)$/.test(low)) return 'are you official';
    if (/^(?:help|hulp|helpen|wat (?:kun|kan) (?:je|jij)(?: allemaal)?(?: doen)?|wat kunt u(?: allemaal)?(?: doen)?|wat kan ik (?:je|jou|u) (?:allemaal )?vragen|wat kan ik (?:allemaal )?zeggen|welke (?:opdrachten|commando's|commandos|vaardigheden) (?:ken|heb|begrijp) (?:je|jij)|wat zijn (?:je|jouw) vaardigheden|waarmee (?:kun|kan) (?:je|jij) (?:me |mij )?helpen|waar (?:kun|kan) (?:je|jij) (?:me |mij )?(?:allemaal )?mee helpen|(?:me|mij) helpen|help (?:me|mij))$/.test(low)) return 'help';
    if (/^(?:welke versie(?: ben (?:je|jij)| heb (?:je|jij)| is dit| draai (?:je|jij))?|wat is (?:je|jouw|de) versie(?:nummer)?|app-?versie|app versie|versienummer|versie)$/.test(low)) return 'app version';
    if (/^(?:tromgeroffel|trommelgeroffel|roffel)(?: graag)?$/.test(low)) return 'drum roll';
    if (/^(?:(?:wil|ga) (?:je|jij) met (?:me|mij) trouwen|met (?:me|mij) trouwen|trouw met (?:me|mij)|zullen we trouwen)$/.test(low)) return 'marry me';
    if (/(?:een|het) (?:dood )?(?:lijk|lichaam) (?:te )?(?:verstoppen|verbergen|dumpen|lozen|kwijtraken|begraven)|(?:verstop|verberg|dump|begraaf) ik (?:een|het) (?:dood )?(?:lijk|lichaam)|van (?:een|het) lijk af/.test(low)) return 'how do I hide a body';
    if (/^(?:(?:vertel|zeg|geef)(?: me| mij| ons)?(?: eens| nog)? (?:een |nog een |'n )(?:grap|grapje|mop|mopje|bak)|(?:ken|weet|heb) (?:je|jij) (?:een|nog een) (?:(?:goeie|goede|leuke|grappige) )?(?:grap|grapje|mop|mopje)(?: voor (?:me|mij|ons))?|maak (?:me|mij) (?:aan het )?lachen|zeg (?:eens )?iets grappigs|(?:nog )?een (?:grap|grapje|mop|mopje)|grap|mop)$/.test(low)) return 'tell me a joke';

    // Apps. Plain "open X" / "start X" already works in English.
    if ((m = t.match(/^(open|start|lanceer|voer)( (?:de app|het programma|de applicatie|app|programma))? (.+?)( (?:op|uit))?$/i))) {
      const name = m[3], mapped = APPS[name.toLowerCase().replace(/^(?:de|het) /, '')];
      const verb = m[1].toLowerCase();
      if ((verb !== 'voer' || m[4]) && (mapped || m[2] || verb === 'lanceer' || verb === 'voer' || (m[4] && verb === 'start'))) return `open ${mapped || name}`;
      if (mapped === undefined && !m[2] && !m[4]) return null;
    }

    // Wikipedia and indirect questions.
    if ((m = t.match(/^(?:vertel|zeg|weet)(?: (?:me|mij|je|jij|ons))?(?: eens| ook)? (.+)$/i) || t.match(/^(?:(?:me|mij) )?(?:vertellen|zeggen|weten) (.+)$/i)
      || t.match(/^(?:ik (?:wil|zou graag) weten|ik vraag me af|mag ik weten|zoek (?:eens |even )?op) (.+)$/i)) && (r = indirect(m[1]))) return r;
    if ((m = t.match(/^wat weet (?:je|jij) (?:allemaal )?(?:over|van) (.+)$/i))) return `tell me about ${m[1]}`;
    if ((m = t.match(/^vertel (?:me |mij |ons )?(?:eens |iets |wat |meer |alles )*over (.+)$/i))) return `tell me about ${m[1]}`;
    if ((m = t.match(/^(?:wat (?:betekent|betekend)|wat is de betekenis van|definieer|definitie van)(?: het woord)? (.+)$/i)) && !/^(?:dat|dit|het)$/i.test(m[1])) return `define ${m[1]}`;
    if ((m = t.match(/^wat houdt (.+) in$/i))) return `what is ${m[1]}`;
    if ((m = t.match(/^wie (is|was|waren) (.+)$/i)) && !/^(?:er|dat|dit|het|die|deze|jij|je|u)(?: |$)/i.test(m[2])) return `who ${m[1].toLowerCase() === 'is' ? 'is' : 'was'} ${m[2]}`;
    if ((m = t.match(/^wat (?:is|was) (.+)$/i)) && !/^(?:er|dat|dit|die|deze|je|jij|jouw|u|uw|mijn|m'n|jullie)(?: |$)|^het$/i.test(m[1])) return `what is ${m[1]}`;
    return null;
  }

  // Dutch infinitive-last requests ("de muziek pauzeren", after "kun je") become imperatives ("pauzeer de muziek").
  const INFINITIVES = { zetten: 'zet', toevoegen: 'voeg|toe', maken: 'maak', aanmaken: 'maak|aan', starten: 'start', opstarten: 'start|op',
    openen: 'open', pauzeren: 'pauzeer', afspelen: 'speel|af', vergrendelen: 'vergrendel', afsluiten: 'sluit|af', uitzetten: 'zet|uit',
    aanzetten: 'zet|aan', verwijderen: 'verwijder', tonen: 'toon', 'laten zien': 'laat|zien', voorlezen: 'lees|voor', instellen: 'stel|in',
    noemen: 'noem', vertellen: 'vertel', berekenen: 'bereken', uitrekenen: 'reken|uit', omrekenen: 'reken|om', plannen: 'plan',
    inplannen: 'plan|in', dempen: 'demp', annuleren: 'annuleer', stoppen: 'stop', afvinken: 'vink|af', doorstrepen: 'streep|door',
    hervatten: 'hervat', overslaan: 'sla|over', opslaan: 'sla|op', bewaren: 'bewaar', wekken: 'wek', herstarten: 'herstart',
    markeren: 'markeer', weghalen: 'haal|weg', halen: 'haal', schrijven: 'schrijf', opschrijven: 'schrijf|op', uitloggen: 'log|uit',
    afmelden: 'meld|af', zeggen: 'zeg', geven: 'geef', definiëren: 'definieer', definieren: 'definieer' };
  function imperative(t) {
    let m = t.match(/^(me|mij)\b(.*?) herinneren\b(.*)$/i);
    if (m) return `herinner me${m[2]}${m[3]}`;
    m = t.match(/^(.+?) (?:(?:even|eens|ff|willen) )*(laten zien|\S+)$/i);
    const verb = m && INFINITIVES[m[2].toLowerCase()];
    if (!verb) return null;
    const [imp, particle] = verb.split('|');
    return `${imp} ${m[1]}${particle ? ' ' + particle : ''}`;
  }
  // Spoken Dutch often puts a phrase after the infinitive: "een timer zetten van 4 minuten" -> "zet een timer van 4 minuten".
  function midImperative(t) {
    const words = t.split(' ');
    const i = words.findIndex((w, k) => k > 0 && k < words.length - 1 && Object.hasOwn(INFINITIVES, w.toLowerCase()));
    if (i < 0) return null;
    const [imp, particle] = INFINITIVES[words[i].toLowerCase()].split('|');
    const head = words.slice(0, i).filter((w, k, all) => k < all.length - 1 || !/^(?:even|eens|ff|willen)$/i.test(w));
    return `${imp} ${head.join(' ')}${particle ? ' ' + particle : ''} ${words.slice(i + 1).join(' ')}`;
  }

  const WAKE = /^(?:(?:h[eé]+|hey|hoi|hallo|ok[eé]?|okay|hai|yo)[,!]? )?cortana(?:[,.!:]+ ?| |$)/i;
  const POLITE = 'alsjeblieft|alsjeblief|alstublieft|aub|a\\.u\\.b\\.?|graag|svp';
  const MODAL = new RegExp(`^(?:(?:kun|kan|wil|zou) (?:je|jij)|(?:kunt|wilt|zou) u|ik wil(?: graag)?|ik zou graag)(?: (?:${POLITE}|even|eens|misschien|ff|effe|nog|voor (?:mij|me)))* `, 'i');
  const FILLER = /^(zet|stel|start|maak|speel|open|toon|laat|geef|vertel|zeg|doe|voeg|herinner|pauzeer|vergrendel|sluit|lees|bereken|reken|plan|wek|noem|annuleer|stop|verwijder|haal|vink|demp) (?:even|eens|ff|effe|snel) /i;
  // Returns canonical English for a recognised command, or null to leave the query unchanged.
  function toEnglish(query) {
    let t = String(query).normalize('NFC').trim().replace(/\s+/g, ' ').replace(/^[¿¡]+/, '').replace(/[?.!…]+$/, '').trim();
    if (!t) return null;
    if (/^(?:h[eé]+|hey|hoi|hallo|hai|goedemorgen|goedemiddag|goedenavond)[,!]? cortana$/i.test(t)) return 'hello';
    let previous, wrapped = false, r;
    do {
      previous = t;
      t = t.replace(WAKE, '').replace(/,? cortana$/i, '').replace(new RegExp(`^(?:${POLITE})[,!]? `, 'i'), '')
        .replace(new RegExp(`,? (?:${POLITE})$`, 'i'), '').replace(MODAL, '').replace(FILLER, '$1 ').replace(/[?.!,]+$/, '')
        .replace(/^(?:ok[eé]e?|okay)[,!]? (?=\S)/i, '').replace(/,? (?:eigenlijk|ook alweer|alweer|maar)$/i, '').trim();
      if (t !== previous) wrapped = true;
    } while (t !== previous);
    if (!t) return null;
    let english, reordered;
    try {
      english = translate(t);
      reordered = english === null && imperative(t);
      // "Firefox openen" becomes "open Firefox", which the English grammar already understands.
      if (reordered) english = translate(reordered) ?? (/^(?:open|start) /i.test(reordered) ? reordered : null);
      if (english === null && !reordered && (r = midImperative(t))) english = translate(r);
    } catch (error) {
      if (error === UNSAYABLE) return null;
      throw error;
    }
    if (english !== null) return english;
    // shortcut: the English small-talk pattern thanks anything starting with "ty" ("typ een brief"); a leading
    // marker keeps such text away from it. Drop this when that pattern is anchored to whole words.
    if (/^ty\p{L}/iu.test(t)) return '(nl) ' + t;
    return wrapped ? t : null;
  }
  return { code: 'nl', toEnglish };
});
