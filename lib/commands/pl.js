(function(root, factory) {
  const language = factory();
  if (typeof module === 'object' && module.exports) module.exports = language;
  else (root.CortanaCommandLanguages = root.CortanaCommandLanguages || {})[language.code] = language;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  // Patterns match a lowercase copy without Polish diacritics, so "ustaw minutnik" and "Ustaw minutnik" or
  // "przypomnij mi jutro" typed without ogonki all match. The copy keeps one UTF-16 unit per unit of the
  // original, so match indices slice the user's own words (list names, reminder text, cities) unchanged.
  const FOLD = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z', '’': "'", '‘': "'" };
  const fold = text => text.replace(/[\s\S]/g, c => { const l = c.toLowerCase(); return l.length === 1 ? FOLD[l] || l : c; });
  const pad = n => String(n).padStart(2, '0');

  const NUMBERS = {};
  [[0, 'zero'], [1, 'jeden jedna jedno jednego jednej jednym jednemu'], [2, 'dwa dwie dwoch dwu dwoma dwiema dwom'],
    [3, 'trzy trzech trzema trzem'], [4, 'cztery czterech czterema czterem'], [5, 'piec pieciu piecioma'],
    [6, 'szesc szesciu szescioma'], [7, 'siedem siedmiu siedmioma'], [8, 'osiem osmiu osmioma'], [9, 'dziewiec dziewieciu'],
    [10, 'dziesiec dziesieciu'], [11, 'jedenascie jedenastu'], [12, 'dwanascie dwunastu'], [13, 'trzynascie trzynastu'],
    [14, 'czternascie czternastu'], [15, 'pietnascie pietnastu'], [16, 'szesnascie szesnastu'], [17, 'siedemnascie siedemnastu'],
    [18, 'osiemnascie osiemnastu'], [19, 'dziewietnascie dziewietnastu'], [20, 'dwadziescia dwudziestu'],
    [30, 'trzydziesci trzydziestu'], [40, 'czterdziesci czterdziestu'], [50, 'piecdziesiat piecdziesieciu'],
    [60, 'szescdziesiat szescdziesieciu'], [70, 'siedemdziesiat siedemdziesieciu'], [80, 'osiemdziesiat osiemdziesieciu'],
    [90, 'dziewiecdziesiat dziewiecdziesieciu'], [100, 'sto stu'], [200, 'dwiescie dwustu'], [300, 'trzysta trzystu'],
    [400, 'czterysta czterystu'], [500, 'piecset pieciuset'], [600, 'szescset szesciuset'], [700, 'siedemset siedmiuset'],
    [800, 'osiemset osmiuset'], [900, 'dziewiecset dziewieciuset'], [1000, 'tysiac tysiaca tysiace tysiecy'],
  ].forEach(([value, words]) => words.split(' ').forEach(word => { NUMBERS[word] = value; }));

  // "dwadzieścia jeden", "stu dwudziestu", "dwa tysiące" in any case; digits as they are.
  function number(text) {
    if (/^\d+$/.test(text)) return Number(text);
    const words = text.split(' ');
    let total = 0, group = 0, limit = Infinity;
    for (const word of words) {
      const value = NUMBERS[word];
      if (value === undefined) return null;
      if (value === 0) return words.length === 1 ? 0 : null;
      if (value === 1000) { if (total) return null; total = (group || 1) * 1000; group = 0; limit = 1000; continue; }
      if (value >= limit) return null;
      group += value;
      limit = value >= 100 ? 100 : value >= 20 ? 10 : 0;
    }
    return total + group;
  }
  // Also decimals ("2,5", "dwa przecinek pięć"), halves ("pół", "półtorej", "dwie i pół").
  function quantity(text) {
    if (/^\d+(?:[.,]\d+)?$/.test(text)) return Number(text.replace(',', '.'));
    if (text === 'pol') return 0.5;
    if (/^poltor(?:a|ej)$/.test(text)) return 1.5;
    let m = text.match(/^(.+) i pol$/);
    if (m) { const whole = number(m[1]); return whole === null ? null : whole + 0.5; }
    m = text.match(/^(.+) przecinek (.+)$/);
    if (m) { const whole = number(m[1]), part = number(m[2]); return whole === null || part === null ? null : Number(whole + '.' + part); }
    return number(text);
  }
  const signed = text => { const m = text.match(/^(?:minus |-|negative )?/); const value = quantity(text.slice(m[0].length)); return value === null ? null : m[0] ? -value : value; };

  // Durations in seconds: "5 minut", "pół godziny", "kwadrans", "półtorej godziny", "godzinę i 15 minut".
  const UNIT = 'sekund\\w*|sek|minut\\w*|min|godzin\\w*|godz|kwadrans\\w*|dni|dzien|dnia|tydzien|tygodni\\w*';
  const unitSeconds = unit => /^sek/.test(unit) ? 1 : /^min/.test(unit) ? 60 : /^kw/.test(unit) ? 900 : /^go/.test(unit) ? 3600 : /^ty/.test(unit) ? 604800 : 86400;
  function seconds(text) {
    const half = text.match(/^(?:(.+) )?(godzin\w*|minut\w*) i pol$/);
    if (half) text = `${half[1] || '1'} i pol ${half[2]}`;
    const pieces = text.split(new RegExp(`(?:^| )(${UNIT})(?= |$)`));
    if (pieces.length < 3 || pieces[pieces.length - 1].trim()) return null;
    let total = 0, last = Infinity;
    for (let i = 0; i < pieces.length - 1; i += 2) {
      const amountText = pieces[i].trim().replace(/^i(?: |$)/, ''), size = unitSeconds(pieces[i + 1]);
      const amount = amountText ? quantity(amountText) : 1;
      if (amount === null || !(amount > 0) || !(size < last)) return null;
      total += amount * size; last = size;
    }
    return Number.isInteger(total) ? total : null;
  }
  const span = (secs, days) => days && secs % 86400 === 0 ? secs / 86400 + ' days' : secs % 3600 === 0 ? secs / 3600 + ' hours' :
    secs % 60 === 0 ? secs / 60 + ' minutes' : secs + ' seconds';

  // Clock hours as Poles say them: "o siódmej", "na piętnastą", "dwudziesta pierwsza".
  const HOURS = {};
  [[0, 'zerowa zerowej'], [1, 'pierwsza pierwszej'], [2, 'druga drugiej'], [3, 'trzecia trzeciej'], [4, 'czwarta czwartej'],
    [5, 'piata piatej'], [6, 'szosta szostej'], [7, 'siodma siodmej'], [8, 'osma osmej'], [9, 'dziewiata dziewiatej'],
    [10, 'dziesiata dziesiatej'], [11, 'jedenasta jedenastej'], [12, 'dwunasta dwunastej'], [13, 'trzynasta trzynastej'],
    [14, 'czternasta czternastej'], [15, 'pietnasta pietnastej'], [16, 'szesnasta szesnastej'], [17, 'siedemnasta siedemnastej'],
    [18, 'osiemnasta osiemnastej'], [19, 'dziewietnasta dziewietnastej'], [20, 'dwudziesta dwudziestej'],
  ].forEach(([value, words]) => words.split(' ').forEach(word => { HOURS[word] = value; }));
  function hour(text, ordinal) {
    const words = text.split(' ');
    if (words.length === 1 && HOURS[text] !== undefined) return HOURS[text];
    if (words.length === 2 && HOURS[words[0]] === 20 && HOURS[words[1]] >= 1 && HOURS[words[1]] <= 4) return (20 + HOURS[words[1]]) % 24;
    if (ordinal) return null;
    const cardinal = number(text);
    return cardinal !== null && cardinal <= 24 ? cardinal % 24 : null;
  }
  const minutes = text => { const value = text === 'zero zero' ? 0 : number(text.replace(/^zero (?=\S+$)/, '')); return value !== null && value < 60 ? value : null; };
  // Splits "siódmej trzydzieści" or "dwudziestej pierwszej piętnaście" into an hour and its minutes.
  function hourMinutes(text, first = hour, second = minutes) {
    const whole = first(text);
    if (whole !== null) return [whole, 0];
    const words = text.split(' ');
    for (let i = words.length - 1; i > 0; i--) {
      const h = first(words.slice(0, i).join(' ')), m = second(words.slice(i).join(' '));
      if (h !== null && m !== null) return [h, m];
    }
    return null;
  }
  function clock(text) {
    const prefixed = /^(?:o|na|okolo|godzina|godz\.?)(?= )/.test(text);
    text = text.replace(/^(?:(?:o|na|okolo) )?(?:godz(?:inie|ine|ina)?\.? )?/, '');
    let m;
    // Unprefixed, only a real HH:MM is a clock: "15.11" and "31.12" are day.month dates.
    if ((m = text.match(/^(\d{1,2}):(\d{2})$/)) && (prefixed || (+m[1] <= 24 && +m[2] < 60))) return [+m[1], +m[2]];
    // "18.45" cannot be a day.month date (no month 45), so it is a clock even without "o".
    if ((m = text.match(/^(\d{1,2})\.(\d{2})$/)) && +m[1] < 24 && +m[2] > 12 && +m[2] < 60) return [+m[1], +m[2]];
    // "wpół do ósmej", "kwadrans po ósmej" and "za pięć ósma" name an ordinal hour, so they need no "o" in front.
    const named = words => hour(words, !prefixed), minute = words => words === 'kwadrans' ? 15 : minutes(words);
    if ((m = text.match(/^wpol do (.+)$/))) { const h = named(m[1]); return h === null ? null : [(h + 23) % 24, 30]; }
    if ((m = text.match(/^(.+?) (?:minut )?po (.+)$/))) { const h = named(m[2]), n = minute(m[1]); return h === null || !n ? null : [h, n]; }
    if ((m = text.match(/^za (.+)$/))) {
      const words = m[1].split(' ');
      for (let i = 1; i < words.length; i++) {
        const h = named(words.slice(i).join(' ')), n = minute(words.slice(0, i).join(' '));
        if (h !== null && n) return [(h + 23) % 24, 60 - n];
      }
      return null;
    }
    if (!prefixed) return null;
    // "na 24.12" is Christmas Eve: past 24.00 no H.MM is a clock.
    if ((m = text.match(/^(\d{1,2})\.(\d{2})$/)) && (+m[1] < 24 || +m[2] === 0) && +m[2] < 60) return [+m[1], +m[2]];
    // Digit clocks go through unchecked so "na 25:00" still reaches the alarm's own "I couldn't understand" reply.
    if ((m = text.match(/^(\d{1,2})(?: (\d{2}))?$/))) return [+m[1], m[2] ? +m[2] : 0];
    return hourMinutes(text);
  }

  const WEEKDAYS = { poniedzialek: 'monday', wtorek: 'tuesday', sroda: 'wednesday', srode: 'wednesday', czwartek: 'thursday', piatek: 'friday',
    sobota: 'saturday', sobote: 'saturday', niedziela: 'sunday', niedziele: 'sunday' };
  // "w poniedziałki", "co środę", "każdego piątku": the forms that mean every week.
  const EVERY = { poniedzialki: 'monday', poniedzialku: 'monday', wtorki: 'tuesday', wtorku: 'tuesday', srody: 'wednesday', czwartki: 'thursday',
    czwartku: 'thursday', piatki: 'friday', piatku: 'friday', soboty: 'saturday', niedzieli: 'sunday' };
  const EN_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const DAY = `(${Object.keys(WEEKDAYS).join('|')})`;
  const PARTS = { rano: 'am', 'z rana': 'am', rankiem: 'am', 'nad ranem': 'am', 'przed poludniem': 'am', 'po poludniu': 'pm', popoludniu: 'pm',
    wieczorem: 'eve', wieczor: 'eve', 'w nocy': 'night', noca: 'night', 'w poludnie': 'noon', 'o poludniu': 'noon', 'na poludnie': 'noon',
    poludnie: 'noon', 'o polnocy': 'midnight', 'w polnoc': 'midnight', 'na polnoc': 'midnight', polnoc: 'midnight' };

  const MOMENT_WORDS = 12;
  // Reads a Polish time phrase completely, or returns null.
  function moment(text) {
    // Time phrases are short; the cap keeps splitTime's word-split loops from going cubic on long pasted text.
    if (text.split(' ').length > MOMENT_WORDS) return null;
    let m;
    if ((m = text.match(/^(?:za|w ciagu) (.+)$/))) { const secs = seconds(m[1]); if (secs) return { rel: secs }; }
    const r = {};
    let t = ` ${text} `;
    const take = (re, set) => { t = t.replace(re, (...a) => { set(...a); return ' '; }); };
    take(/ (?:w dni robocze|w dni powszednie|w kazdy dzien roboczy|kazdego dnia roboczego|od poniedzialku do piatku|w dni pracujace|w tygodniu) /, () => { r.recur = 'on weekdays'; });
    take(/ (?:codziennie|co ?dzien(?:nie)?|kazdego dnia|na co dzien|w kazdy dzien|kazdy dzien) /, () => { r.recur = 'every day'; });
    take(new RegExp(` (?:(?:w|we) kazd[ya]|co|kazdego|kazdej|w kazdy|co tydzien (?:w|we)) (${Object.keys(WEEKDAYS).concat(Object.keys(EVERY)).join('|')}) `), (_, d) => { r.recur = 'every ' + (WEEKDAYS[d] || EVERY[d]); });
    take(/ (?:w|we) (poniedzialki|wtorki|srody|czwartki|piatki|soboty) /, (_, d) => { r.recur = 'every ' + EVERY[d]; });
    take(/ (?:na )?(?:dzis|dzisiaj)(?= (?:wieczorem|w nocy|wieczor) )/, () => { r.day = 'today'; });
    take(/ (?:na )?(?:dzis|dzisiaj) /, () => { r.day = 'today'; });
    take(/ (?:na )?jutro /, () => { r.day = 'tomorrow'; });
    take(/ (?:na )?pojutrze /, () => { r.day = EN_DAYS[(new Date().getDay() + 2) % 7]; });
    take(/ (?:w|na) (?:ten |najblizszy )?weekend /, () => { r.day = 'saturday'; });
    take(new RegExp(` (?:(?:w|we|na) )?(?:(?:ten|ta|te|przyszly|przyszla|nastepny|nastepna|najblizszy|najblizsza) )?${DAY} `), (_, d) => { r.day = WEEKDAYS[d]; });
    take(new RegExp(` (${Object.keys(PARTS).sort((a, b) => b.length - a.length).join('|')}) `), (_, p) => { r.part = PARTS[p]; });
    t = t.trim();
    if (r.part === 'noon' || r.part === 'midnight') { if (t) return null; r.clock = [r.part === 'noon' ? 12 : 0, 0]; delete r.part; }
    if (t) { r.clock = clock(t); if (!r.clock) return null; }
    return r.recur || r.day || r.part || r.clock ? r : null;
  }
  // English time phrase parseDateTime accepts, or { recur, at } for repeating reminders.
  function phrase(r) {
    if (!r) return null;
    if (r.rel) return 'in ' + span(r.rel, true);
    let time = null;
    if (r.clock) {
      let [h, m] = r.clock;
      if ((r.part === 'pm' || r.part === 'eve') && h < 12) h += 12;
      else if (r.part === 'night' && h === 12) h = 0;
      else if (r.part === 'night' && h >= 7 && h < 12) h += 12;
      else if (r.part === 'am' && h === 12) h = 0;
      time = pad(h) + ':' + pad(m);
    } else if (r.part === 'eve' && (!r.day || r.day === 'today') && !r.recur) return 'tonight';
    else if (r.part) time = { am: '09:00', pm: '15:00', eve: '21:00' }[r.part];
    if (r.part === 'night' && !r.clock) return null;
    if (r.recur) return { recur: r.recur, at: time || '09:00' };
    if (!r.day) return 'at ' + time;
    const day = /day$/.test(r.day) && !/^to/.test(r.day) ? 'on ' + r.day : r.day;
    return time ? `${day} at ${time}` : day;
  }

  // A calendar date: "15.11", "31.12.2026", "15 listopada", "piętnastego listopada".
  const DAY_MONTH = '(?:[12]?\\d|3[01])\\.(?:0?[1-9]|1[0-2])(?:\\.\\d{2,4})?';
  // "na 3.2" is a date; on its own only a two-digit month is ("z Anią 15.11"), as "mleko 3.2" or "sali 1.2" is a number.
  // shortcut: a version like "wersji 3.10" still reads as a date, so the time is asked again; fine until users hit it.
  const WORD_DATE = '(?:\\d{1,2}|\\S+ego) (?:stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|wrzesnia|pazdziernika|listopada|grudnia)';
  const DATE = `(?:(?:na|dnia|w dniu) ${DAY_MONTH}|(?:[12]?\\d|3[01])\\.(?:0[1-9]|1[0-2])(?:\\.\\d{2,4})?|(?:na )?${WORD_DATE})`;
  const DATE_BEFORE = new RegExp(`(?:^| )${DATE},?$`), DATE_AFTER = new RegExp(`^,? ?${DATE}(?=[ ,]|$)`);
  // "na 15.11 o 10": a second clock right after it shows "na 15.11" was a date, not 15:11.
  const NA_DATE = new RegExp(`(?:^| )na ${DAY_MONTH} (?:o|okolo|godz\\.?|godzin\\w*) `);
  // Finds the time in "jutro o 9 zadzwonić do mamy", "zadzwonić do mamy za 20 minut" or both ends at once.
  function splitTime(o, f) {
    // English reads no calendar dates, so a date right next to the time ("15.11 o 10", "o 10 15 listopada") keeps every word
    // and the reply asks for the time again, rather than setting "o 10" for the wrong day. A date further away
    // ("o 18 o urodzinach Ani 3 maja") or a decimal ("o 17 kupić 1.5 kg mąki") is only part of what the reminder is about.
    const asked = { when: null, text: o };
    if (NA_DATE.test(f)) return asked;
    // "o 10 15 listopada": the day can end the clock ("o 10 15" is 10:15), so it joins the month after it.
    const after = (span, rest) => DATE_AFTER.test(rest) || DATE_AFTER.test(span.match(/(?:^| )(\d{1,2})$/)?.[1] + ' ' + rest);
    const whole = moment(f.replace(/[,:]$/, ''));
    if (whole) return { when: whole, text: '' };
    const cuts = [...f.matchAll(/ /g)].map(m => m.index);
    const tail = (from, to) => {
      for (const cut of cuts.filter(c => c > from && c < to)) {
        const found = moment(f.slice(cut + 1, to));
        if (found) return { cut, found };
      }
      return null;
    };
    for (let i = cuts.length - 1; i >= 0; i--) {
      const head = f.slice(0, cuts[i]).replace(/[,:]$/, ''), found = moment(head);
      if (!found) continue;
      const end = tail(cuts[i] + 1, f.length), merged = end && moment(head + ' ' + f.slice(end.cut + 1));
      if (after(head, f.slice(cuts[i] + 1, merged ? end.cut : f.length)) || (merged && DATE_BEFORE.test(f.slice(cuts[i] + 1, end.cut)))) return asked;
      return merged ? { when: merged, text: o.slice(cuts[i] + 1, end.cut) } : { when: found, text: o.slice(cuts[i] + 1) };
    }
    const end = tail(-1, f.length);
    if (end) return DATE_BEFORE.test(f.slice(0, end.cut)) ? asked : { when: end.found, text: o.slice(0, end.cut) };
    // "w pracy o 10 wysłać raport": the time sits between two parts of the text.
    for (let len = Math.min(cuts.length - 1, MOMENT_WORDS); len > 0; len--) {
      for (let i = 0; i + len < cuts.length; i++) {
        const span = f.slice(cuts[i] + 1, cuts[i + len]), found = moment(span);
        if (!found) continue;
        if (DATE_BEFORE.test(f.slice(0, cuts[i])) || after(span, f.slice(cuts[i + len] + 1))) return asked;
        return { when: found, text: o.slice(0, cuts[i]) + o.slice(cuts[i + len]) };
      }
    }
    return asked;
  }
  const tidy = (text, connectors) => {
    const m = fold(text).match(connectors);
    return text.slice(m ? m[0].length : 0).replace(/^[\s,:-]+|[\s,]+$/g, '');
  };
  const REMINDER_LINK = /^[\s,:-]*(?:o tym,? )?(?:zebym|zeby|azeby|abym|aby|bym|by|ze)(?= |$)/;

  function reminder(o, f, set) {
    if (!o) return set ? 'set a reminder' : 'remind me';
    const link = f.match(REMINDER_LINK);
    if (link && link[0].length < f.length) { o = o.slice(link[0].length).trimStart(); f = f.slice(link[0].length).trimStart(); }
    const { when, text: raw } = splitTime(o, f);
    const text = tidy(raw, REMINDER_LINK), time = phrase(when);
    if (time && typeof time === 'object') return text ? `remind me to ${text} ${time.recur} at ${time.at}` : 'remind me';
    if (time) return text ? `remind me ${time} to ${text}` : `remind me ${time}`;
    return text ? 'remind me to ' + text : 'remind me';
  }

  const CITIES = {};
  [['Warszawa', 'warszawie warszawy'], ['Kraków', 'krakowie krakowa'], ['Gdańsk', 'gdansku gdanska'], ['Wrocław', 'wroclawiu wroclawia'],
    ['Poznań', 'poznaniu poznania'], ['Łódź', 'lodzi'], ['Szczecin', 'szczecinie szczecina'], ['Lublin', 'lublinie lublina'],
    ['Katowice', 'katowicach katowic'], ['Białystok', 'bialymstoku bialegostoku'], ['Bydgoszcz', 'bydgoszczy'], ['Gdynia', 'gdyni'],
    ['Sopot', 'sopocie sopotu'], ['Toruń', 'toruniu torunia'], ['Rzeszów', 'rzeszowie rzeszowa'], ['Kielce', 'kielcach kielc'],
    ['Olsztyn', 'olsztynie olsztyna'], ['Opole', 'opolu opola'], ['Zakopane', 'zakopanem zakopanego'], ['Londyn', 'londynie londynu'],
    ['Paryż', 'paryzu paryza'], ['Berlin', 'berlinie berlina'], ['Madryt', 'madrycie madrytu'], ['Rzym', 'rzymie rzymu'],
    ['Wiedeń', 'wiedniu wiednia'], ['Praga', 'pradze pragi'], ['Budapeszt', 'budapeszcie budapesztu'], ['Moskwa', 'moskwie moskwy'],
    ['Kijów', 'kijowie kijowa'], ['Wilno', 'wilnie wilna'], ['Ryga', 'rydze rygi'], ['Sztokholm', 'sztokholmie sztokholmu'],
    ['Kopenhaga', 'kopenhadze kopenhagi'], ['Helsinki', 'helsinkach helsinek'], ['Amsterdam', 'amsterdamie amsterdamu'],
    ['Bruksela', 'brukseli'], ['Lizbona', 'lizbonie lizbony'], ['Barcelona', 'barcelonie barcelony'], ['Mediolan', 'mediolanie mediolanu'],
    ['Wenecja', 'wenecji'], ['Ateny', 'atenach aten'], ['Dublin', 'dublinie dublina'], ['Edynburg', 'edynburgu edynburga'],
    ['Zurych', 'zurychu'], ['Genewa', 'genewie genewy'], ['Waszyngton', 'waszyngtonie waszyngtonu'],
    ['Boston', 'bostonie bostonu'], ['Pekin', 'pekinie pekinu'], ['Szanghaj', 'szanghaju'], ['Seul', 'seulu'], ['Bangkok', 'bangkoku'],
    ['Singapur', 'singapurze singapuru'], ['Hongkong', 'hongkongu'], ['Dubaj', 'dubaju'], ['Kair', 'kairze kairu'], ['Stambuł', 'stambule stambulu'],
    ['Jerozolima', 'jerozolimie jerozolimy'], ['Meksyk', 'meksyku'], ['Kapsztad', 'kapsztadzie kapsztadu'], ['Bombaj', 'bombaju'],
    ['Frankfurt', 'frankfurcie frankfurtu'], ['Hamburg', 'hamburgu'], ['Kolonia', 'kolonii'], ['Drezno', 'dreznie drezna'], ['Lipsk', 'lipsku lipska'],
    ['Częstochowa', 'czestochowie czestochowy'], ['Radom', 'radomiu radomia'], ['Gliwice', 'gliwicach gliwic'], ['Sosnowiec', 'sosnowcu sosnowca'],
    ['Zabrze', 'zabrzu zabrza'], ['Bytom', 'bytomiu bytomia'], ['Rybnik', 'rybniku rybnika'], ['Tychy', 'tychach tychow'], ['Elbląg', 'elblagu elblaga'],
    ['Płock', 'plocku plocka'], ['Tarnów', 'tarnowie tarnowa'], ['Koszalin', 'koszalinie koszalina'], ['Legnica', 'legnicy'], ['Kalisz', 'kaliszu kalisza'],
    ['Gniezno', 'gnieznie gniezna'], ['Słupsk', 'slupsku slupska'], ['Wałbrzych', 'walbrzychu walbrzycha'], ['Włocławek', 'wloclawku wloclawka'],
    ['Przemyśl', 'przemyslu'], ['Suwałki', 'suwalkach suwalk'], ['Zamość', 'zamosciu zamoscia'], ['Kołobrzeg', 'kolobrzegu kolobrzegu'],
    ['Świnoujście', 'swinoujsciu swinoujscia'], ['Lwów', 'lwowie lwowa'], ['Mińsk', 'minsku minska'], ['Bratysława', 'bratyslawie bratyslawy'],
    ['Bukareszt', 'bukareszcie bukaresztu'], ['Neapol', 'neapolu'], ['Florencja', 'florencji'], ['Tallinn', 'tallinnie tallinna'],
  ].forEach(([city, forms]) => forms.split(' ').forEach(form => { CITIES[form] = city; }));
  [['Nowy Jork', 'nowym jorku|nowego jorku'], ['Zielona Góra', 'zielonej gorze|zielonej gory'], ['Jelenia Góra', 'jeleniej gorze|jeleniej gory'],
    ['Nowy Sącz', 'nowym saczu|nowego sacza'], ['Gorzów Wielkopolski', 'gorzowie wielkopolskim|gorzowa wielkopolskiego|gorzowie|gorzowa'],
    ['Bielsko-Biała', 'bielsku-bialej|bielska-bialej|bielsku bialej|bielska bialej'], ['Tel Awiw', 'tel awiwie|tel awiwu'],
  ].forEach(([city, forms]) => forms.split('|').forEach(form => { CITIES[form] = city; }));
  const NOMINATIVE = new Set(Object.values(CITIES).map(fold));
  // The time lookup (city-timezones) knows only English or ASCII city names, so "w Londynie" asks for London there.
  const ENGLISH = {};
  ('Warszawa:Warsaw|Gdańsk:Gdansk|Wrocław:Wroclaw|Poznań:Poznan|Łódź:Lódz|Białystok:Bialystok|Rzeszów:Rzeszow|Elbląg:Elblag|' +
    'Zielona Góra:Zielona Gora|Londyn:London|Paryż:Paris|Madryt:Madrid|Rzym:Rome|Wiedeń:Vienna|Praga:Prague|Budapeszt:Budapest|' +
    'Moskwa:Moscow|Kijów:Kyiv|Wilno:Vilnius|Ryga:Riga|Sztokholm:Stockholm|Kopenhaga:Copenhagen|Bruksela:Brussels|Lizbona:Lisbon|' +
    'Mediolan:Milan|Wenecja:Venice|Ateny:Athens|Edynburg:Edinburgh|Zurych:Zürich|Genewa:Geneva|Pekin:Beijing|Szanghaj:Shanghai|' +
    'Seul:Seoul|Singapur:Singapore|Hongkong:Hong Kong|Dubaj:Dubai|Kair:Cairo|Stambuł:Istanbul|Jerozolima:Jerusalem|Meksyk:Mexico City|' +
    'Kapsztad:Cape Town|Bombaj:Mumbai|Kolonia:Cologne|Drezno:Dresden|Lipsk:Leipzig|Lwów:Lvov|Mińsk:Minsk|Bratysława:Bratislava|' +
    'Bukareszt:Bucharest|Neapol:Naples|Florencja:Florence|Nowy Jork:New York|Tel Awiw:Tel Aviv-Yafo|Tokio:Tokyo')
    .split('|').forEach(pair => { const [pl, en] = pair.split(':'); ENGLISH[fold(pl)] = en; });
  // "w Warszawie" → "Warszawa"; unknown places stay as typed.
  const city = text => text.replace(/^[^,]+/, place => CITIES[fold(place.trim())] || place.trim()).trim();

  const TASKS = /^(?:zadan|zadania|zadaniach|zadanie|rzeczy do zrobienia|do zrobienia|zadan do zrobienia|to-?do|to do)$/;
  // "listy zakupowej" and "listę zakupową" name the same "zakupowa" list as "lista zakupowa".
  const listName = text => text.trim().replace(/^["„“”']+|["„“”']+$/g, '')
    .replace(/^(\p{Ll}+?(?:ow|n|cz|aln|iw))(?:ej|ą)$/u, '$1a').replace(/^(\p{Ll}+?(?:sk|ck))(?:iej|ą)$/u, '$1a');
  const POSS = '(?:(?:moja|moje|mojej|moich|naszej|nasza|tej|te|ta) )?';
  const CALLED = '(?:(?:o nazwie|pod nazwa|nazwana|nazwanej|zatytulowana)[: ]+|: ?)?';
  const DONE = '(?: jako (?:zrobione|zrobiony|zrobiona|wykonane|wykonany|wykonana|gotowe|gotowy|gotowa|kupione|kupiony|kupiona|zalatwione|zalatwiony|zalatwiona|ukonczone|odhaczone|skreslone))?';

  const APPS = { kalkulator: 'calculator', kalkulatora: 'calculator', notatnik: 'notepad', ustawienia: 'settings', 'ustawienia systemu': 'settings',
    'menedzer zadan': 'task manager', 'menadzer zadan': 'task manager', 'menedzera zadan': 'task manager', 'menadzera zadan': 'task manager',
    'eksplorator plikow': 'file explorer', 'eksploratora plikow': 'file explorer', eksplorator: 'file explorer', 'wiersz polecenia': 'command prompt',
    'panel sterowania': 'control panel', 'narzedzie wycinanie': 'snipping tool', wycinanie: 'snipping tool' };
  const FOLDERS = { dokumenty: 'documents', pobrane: 'downloads', 'pobrane pliki': 'downloads', 'pliki do pobrania': 'downloads', pobierania: 'downloads', obrazy: 'pictures',
    obrazki: 'pictures', zdjecia: 'pictures', muzyka: 'music', muzyke: 'music', wideo: 'videos', video: 'videos', filmy: 'videos',
    pulpit: 'desktop', domowy: 'home', uzytkownika: 'home' };
  const UNITS = [[/^(?:mm|milimetr\w*)$/, 'mm'], [/^(?:cm|centymetr\w*)$/, 'cm'], [/^(?:km|kilometr\w*)$/, 'km'], [/^(?:m|metr\w*|meters?)$/, 'm'],
    [/^(?:cal[aeiy]?|calach|calami|inch(?:es)?)$/, 'inches'], [/^(?:stop[aey]?|stope|stopach|stopami|ft|feet|foot)$/, 'feet'],
    [/^(?:jard\w*|yd|yards?)$/, 'yards'], [/^(?:mil[aeiy]?|milach|milami|mi|miles?)$/, 'miles'], [/^(?:mg|miligram\w*)$/, 'mg'],
    [/^(?:kg|kilo|kilogram\w*)$/, 'kg'], [/^(?:g|gram\w*)$/, 'g'], [/^(?:uncj\w*|oz|ounces?)$/, 'oz'], [/^(?:funt\w*|lbs?|pounds?)$/, 'pounds'],
    [/^(?:ml|mililitr\w*)$/, 'ml'], [/^(?:l|litr\w*|liters?|litres?)$/, 'liters'], [/^(?:galon\w*|gal|gallons?)$/, 'gallons']];
  const unitOf = word => UNITS.find(([re]) => re.test(word))?.[1];
  const temperatureOf = word => /^°?c$|^celsjusz/.test(word) ? 'c' : /^°?f$|^fahrenheit|^farenhajt/.test(word) ? 'f' : /^°?k$|^kelwin|^kelvin/.test(word) ? 'k' : null;

  const WEATHER_LOCAL = 'dzis|dzisiaj|teraz|obecnie|aktualnie|tutaj|tu|u mnie|na zewnatrz|na dworze|na polu|na dzis|na dzisiaj|na teraz|w mojej okolicy|w okolicy|jest|bedzie|sa|mamy|wynosi|jaka|jak|jakie|jaki|ile';
  const WEATHER_PERIOD = `jutro rano|jutro wieczorem|na jutro|jutro|na pojutrze|pojutrze|(?:dzis|dzisiaj) (?:wieczorem|w nocy)|wieczorem|w nocy|na noc|na wieczor|(?:na|w) (?:ten )?weekend|(?:w|na) (?:(?:przyszlym|nastepnym|przyszly|nastepny|tym|ten|caly|calym|najblizszy|najblizszym|kolejny|kolejnym) )?(?:tygodniu|tydzien)` +
    `|w ciagu (?:(?:najblizszego|nastepnego|przyszlego|kolejnego) )?tygodnia` +
    `|(?:na|w ciagu|przez) (?:(?:najblizsze|nastepne|kolejne|przyszle) )?(?:(?:\\d+|kilka|pare|${Object.keys(NUMBERS).join('|')}) )?(?:dni|tygodnie|tygodni)|(?:w|we|na) (?:${Object.keys(WEEKDAYS).join('|')})`;
  const WEATHER = new RegExp(`^(?:(?:pokaz|sprawdz|podaj|wyswietl|otworz|powiedz|daj)(?: mi)? )?(?:(?:${WEATHER_PERIOD}|${WEATHER_LOCAL}) )*` +
    '(?:(?:aktualna|aktualnej|aktualne|dzisiejsza|dzisiejszej|moja|moje|lokalna|lokalnej|biezaca|obecna|jutrzejsza|jutrzejszej) )?' +
    `(pogod[aeyi]|pogodzie|prognoz[aei](?: pogody)?|prognozy pogody|temperatur[aeyi]|stopni)(?: (?:${WEATHER_PERIOD}|${WEATHER_LOCAL}))*` +
    `(?: (w|we|dla|na|nad) (.+?))?(?: (?:${WEATHER_PERIOD}|${WEATHER_LOCAL}))*$`);
  // The forecast covers whole days of the coming week, so a part of a later day ("jutro rano", "w piątek wieczorem") stays in
  // the English, which declines it, as it does "next week". "Pojutrze" is the weekday two days from now.
  const DAY_PARTS = { rano: 'morning', 'z rana': 'morning', 'po poludniu': 'afternoon', wieczorem: 'evening', 'w nocy': 'night' };
  function periodOf(text) {
    let m, day = null;
    if (/\bpojutrze\b/.test(text)) day = 'on ' + EN_DAYS[(new Date().getDay() + 2) % 7];
    else if (/\bjutr/.test(text)) day = 'tomorrow';
    else if (/\bweekend/.test(text)) return 'this weekend';
    else if (/\b(?:tygodniu|tydzien|tygodnia|tygodnie|tygodni|dni)\b/.test(text)) return 'next week';
    else if ((m = text.match(new RegExp(`\\b${DAY}\\b`)))) day = 'on ' + WEEKDAYS[m[1]];
    const part = (m = text.match(/\b(rano|z rana|po poludniu|wieczorem|w nocy)\b/)) && DAY_PARTS[m[1]];
    if (day) return part ? `${day} ${part}` : day;
    return /\b(?:wieczorem|w nocy|na noc|na wieczor)\b/.test(text) ? 'tonight' : null;
  }

  // Air quality: "jaka jest jakość powietrza", "czy jest dziś smog w Krakowie", "Kraków jakość powietrza".
  const AIR = '(?:(?:indeks|wskaznik|poziom) )?jakosc(?:i|ia)? powietrza|(?:stan|stanem) powietrza|zanieczyszczeni[ea] powietrza|(?:poziom )?smog(?:u|iem)?|(?:indeks )?aqi';
  const AIR_LOCAL = 'dzis|dzisiaj|teraz|obecnie|aktualnie|tutaj|tu|u mnie|na zewnatrz|na dworze|na polu|w mojej okolicy|w okolicy|jutro|na jutro|wieczorem|jest|bedzie|mamy|wynosi';
  const AIR_ASK = new RegExp(`^(?:(?:(?:pokaz|sprawdz|podaj|wyswietl|powiedz|daj)(?: mi)?|jaka|jaki|jakie|jak|czy|ile|z|ze|${AIR_LOCAL}) )*` +
    '(?:(?:aktualna|aktualny|aktualne|dzisiejsza|dzisiejszy|obecna|obecny|lokalna|lokalny|moja|moj) )?' +
    `(${AIR})(?: (?:${AIR_LOCAL}))*( (?:w|we|dla|nad)(?: (\\S+(?: \\S+){0,2}?))?)?(?: (?:${AIR_LOCAL}))*$`);
  // Rooms and buildings are not towns, so "jakość powietrza w domu" is left to search.
  const INDOOR = /^(?:moim |mojej |tym |tej )?(?:domu|mieszkaniu|biurze|pracy|szkole|klasie|samochodzie|aucie|pokoju|sypialni|kuchni|lazience|piwnicy|garazu|srodku|pomieszczeniu|pomieszczeniach|lodowce|zamrazarce|piekarniku)$/;

  const TIME_HEAD = '(?:ktora(?: (?:jest|teraz|obecnie|aktualnie|mamy|godzina))*|jaka(?: (?:jest|teraz|obecnie|aktualnie|mamy))* godzina(?: (?:jest|teraz))*|(?:aktualna |lokalna |dokladna )?(?:godzina|czas)|jaki (?:jest|mamy) (?:teraz )?czas)';

  // "czy możesz wyciszyć dźwięk": the polite infinitive becomes the imperative the patterns use.
  const IMPERATIVES = {};
  ('wyciszyc:wycisz wlaczyc:wlacz wylaczyc:wylacz pokazac:pokaz otworzyc:otworz ustawic:ustaw dodac:dodaj usunac:usun zatrzymac:zatrzymaj ' +
    'przypomniec:przypomnij opowiedziec:opowiedz powiedziec:powiedz odtworzyc:odtworz wznowic:wznow zablokowac:zablokuj uruchomic:uruchom ' +
    'zrestartowac:zrestartuj wylogowac:wyloguj sciszyc:scisz przyciszyc:przycisz podglosnic:podglosnij zwiekszyc:zwieksz zmniejszyc:zmniejsz ' +
    'przeczytac:przeczytaj odczytac:odczytaj sprawdzic:sprawdz zaplanowac:zaplanuj utworzyc:utworz stworzyc:stworz zrobic:zrob nastawic:nastaw ' +
    'anulowac:anuluj obudzic:obudz przeliczyc:przelicz obliczyc:oblicz policzyc:policz zamienic:zamien pominac:pomin oznaczyc:oznacz ' +
    'zaznaczyc:zaznacz wpisac:wpisz zapisac:zapisz dopisac:dopisz zdefiniowac:zdefiniuj rozsmieszyc:rozsmiesz wyswietlic:wyswietl puscic:pusc ' +
    'wstrzymac:wstrzymaj odliczyc:odlicz skasowac:skasuj wykreslic:wykresl odhaczyc:odhacz skreslic:skresl zmienic:zmien zalozyc:zaloz ' +
    'wyrzucic:wyrzuc podkrecic:podkrec umowic:umow odpalic:odpal zagrac:zagraj odrzucic:odrzuc uspic:uspij odlozyc:odloz')
    .split(' ').forEach(pair => { const [from, to] = pair.split(':'); IMPERATIVES[from] = to; });
  const WANT = /^(?:chce|chcialbym|chcialabym|chcemy)(?:,? (?:zebys|abys))? (?=(?:mi )?\S+(?:c|ala|alas)\b)/;
  const WAKE = /^(?:(?:hej|hey|hejka|hi|hello|czesc|ok|okej|okay|halo|siema|sluchaj|dzien dobry|witaj|elo|yo)[,!]? )?cortan[ao](?:[,.!:;]+|(?= )|$) ?/;

  function toEnglish(query) {
    if (typeof query !== 'string') return null;
    let s = query.normalize('NFC').trim().replace(/\s+/g, ' '), f = fold(s), greeted = false, wanted = false;
    const cut = re => {
      const m = new RegExp(re.source, 'd').exec(f);
      if (!m || !m[0]) return false;
      const [a, b] = m.indices[1] || m.indices[0];
      s = s.slice(0, a) + s.slice(b); f = f.slice(0, a) + f.slice(b);
      return true;
    };
    for (let changed = true; changed;) {
      changed = false;
      for (const re of [/^[\s"'„“”«»¿¡,:;]+/, /[\s"'„“”«»?!.,;:…]+$/, /,? cortan[ao]$/, /^(?:prosze|poprosze)(?: cie)?,? /, /^wez(?:ze)?,? (?!(?:ze mna|drzemke|slub)\b)(?=\S)/, /,? (?:prosze|poprosze)(?: cie)?$/,
        /^(?:czy )?(?:mozesz|moglabys|moglbys|mozna|dalabys rade|dasz rade|bylabys tak mila,? (?:i|zeby)|badz tak mila,? i|zechcesz|zechcialabys)(?: mi(?= (?!mowic)\S+c\b))?(?: prosze)?,? /,
        /^czy wiesz,? (?=(?:ktora|jaka|jaki|jakie|kim|kto|co|ile|jak|gdzie|czy)\b)/, /^(?:powiedz|powiedziec)(?: mi)?,? (?=(?:ktora|jaka|jaki|jakie|kim|kto|co|ile|jak|gdzie|czy)\b)/,
        WANT, /^\S+(,? (?:prosze|poprosze),?)(?= )/]) {
        if (cut(re)) { changed = true; wanted ||= re === WANT; }
      }
      if (WAKE.test(f)) { greeted ||= !/^cortan/.test(f); cut(WAKE); changed = true; }
    }
    if (!f) return greeted ? 'hello' : null;
    const verb = f.match(/^\S+/)[0];
    if (IMPERATIVES[verb]) { s = IMPERATIVES[verb] + s.slice(verb.length); f = IMPERATIVES[verb] + f.slice(verb.length); }
    const M = re => {
      const m = new RegExp(re.source, 'd').exec(f);
      if (!m) return null;
      const groups = m.indices.map(spanOf => spanOf && s.slice(spanOf[0], spanOf[1]));
      groups.f = Array.from(m);
      return groups;
    };
    let m, x;

    // Power: the app takes these exact English phrases without its usual politeness handling.
    if (/^(?:zablokuj|zablokowac)(?: (?:moj|moja|ten))? (?:komputer|komp|kompa|ekran|pc|peceta|laptop|laptopa|urzadzenie|stacje robocza)$/.test(f)) return 'lock computer';
    if (/^(?:wylacz|wylaczyc|zamknij)(?: (?:moj|ten))? (?:komputer|komp|kompa|pc|peceta|laptop|laptopa|urzadzenie|system)$/.test(f)) return 'shut down computer';
    if (/^tak,? (?:wylacz|wylaczaj|zamknij|zamykaj)(?: (?:go|komputer|system|pc|laptopa))?$/.test(f)) return 'yes, shut down';
    if (/^(?:uruchom ponownie|zrestartuj|restartuj|zresetuj)(?: (?:moj|ten))? (?:komputer|komp|kompa|pc|peceta|laptop|laptopa|urzadzenie|system)$|^uruchom (?:ponownie )?(?:moj )?(?:komputer|pc|laptop|laptopa|system) ponownie$/.test(f)) return 'restart computer';
    if (/^tak,? (?:uruchom ponownie|zrestartuj|restartuj|restartuj go|zrestartuj go|uruchom go ponownie|zrestartuj komputer)$/.test(f)) return 'yes, restart';
    if (/^(?:wyloguj|wylogowac)(?: (?:mnie|sie|uzytkownika))?$/.test(f)) return 'sign out';

    // Ringing alerts: these stop or snooze it, and mean the same as in English when nothing rings.
    if (/^(?:wylacz|zatrzymaj|stop|wylaczyc|zatrzymac) (?:alarm|budzik|budzenie|alert)$/.test(f)) return 'stop the alarm';
    if (/^(?:wycisz|wyciszyc) (?:alarm|budzik|alert|to)$/.test(f)) return 'silence the alarm';
    if (/^(?:wylacz|zatrzymaj|odrzuc) (?:przypomnienie|powiadomienie)$/.test(f)) return 'stop the reminder';
    if (/^(?:odrzuc|zamknij)(?: (?:alarm|alert|to))?$|^(?:przestan(?: dzwonic)?|wylacz dzwonienie|nie dzwon|cisza|cicho|wystarczy|dosc|(?:(?:dobra|dobrze|ok|okej),? )?(?:juz )?(?:wstaje|wstalem|wstalam))$/.test(f)) return 'dismiss';
    if (/^(?:wylacz|wylaczyc)$|^(?:wylacz|zatrzymaj|wylaczyc|zatrzymac) (?:to|go|ja)$/.test(f)) return 'stop it';
    if ((m = f.match(/^(?:drzemka|drzemke|drzemki|uspij|odloz|przeloz|(?:wlacz|daj|zrob|uruchom|wez) drzemke)(?: (?:alarm|budzik|przypomnienie|minutnik|to|go))?(?: (?:na|o|za))?(?: (.+))?$/))) {
      if (!m[1] || /^(?:pozniej|chwile|chwilke|troche)$/.test(m[1])) return 'snooze';
      if ((x = seconds(m[1])) && x % 60 === 0) return `snooze for ${x / 60} minutes`;
    }
    if ((m = f.match(/^(?:daj mi )?jeszcze (.+)$/))) {
      if (/^(?:chwile|chwilke|troche)$/.test(m[1])) return 'snooze';
      if ((x = seconds(m[1])) && x % 60 === 0) return `snooze for ${x / 60} minutes`;
    }

    // Timers.
    const timerCall = /^(.*?)(?:^|,? )(?:o nazwie|nazwany|nazwij go|pod nazwa|z nazwa|z etykieta|etykieta|zatytulowany)[: ]+(.+)$/;
    if ((m = M(/^(?:(?:ustaw|nastaw|wlacz|uruchom|odpal|zacznij|rozpocznij|startuj|wystartuj|daj|zrob|ustawic|nastawic|wlaczyc|uruchomic|zaczac)(?: mi)? )?(?:minutnik|timer|stoper|odliczanie) (.+)$|^(?:odlicz|odliczaj|odliczyc)(?: mi)? (.+)$/))) {
      const o = m[1] || m[2], rest = m.f[1] || m.f[2];
      let label = '', durText = rest;
      const named = new RegExp(timerCall.source, 'd').exec(rest);
      if (named) {
        label = o.slice(...named.indices[2]); durText = named[1];
        const before = !durText && label.match(/^(.+?) (?:na|przez) (\S.*)$/);
        if (before && seconds(fold(before[2]))) { label = before[1]; durText = fold(before[2]); }
      }
      let secs = seconds(durText.replace(/^(?:na|przez|o dlugosci) /, ''));
      // "minutnik na 12 minut na pizzę", "minutnik makaron na 8 minut": an unnamed label before or after the duration.
      // English units mean English ("timer for 10 minutes"), which must not gain a "for" label.
      for (const cut of named || /\b(?:minutes?|seconds?|hours?)\b/.test(rest) ? [] : [...rest.matchAll(/ /g)].map(c => c.index)) {
        if (secs) break;
        if ((secs = seconds(rest.slice(0, cut).replace(/^(?:na|przez) /, '')))) label = o.slice(cut + 1).replace(/^na /i, '');
        else if ((secs = seconds(rest.slice(cut + 1).replace(/^(?:na|przez) /, '')))) label = o.slice(0, cut).replace(/^na /i, '');
      }
      if (secs) return `set a timer for ${span(secs)}${label ? ' named ' + label : ''}`;
    }
    if ((m = M(/^(?:ustaw|nastaw|wlacz|uruchom|zrob|daj)(?: mi)? (\d+|[a-z]*?)-? ?(minutowy|sekundowy|godzinny) (?:minutnik|timer)$/))) {
      const amounts = { '': 1, jedno: 1, dwu: 2, trzy: 3, cztero: 4, piecio: 5, szescio: 6, siedmio: 7, osmio: 8, dziewiecio: 9, dziesiecio: 10, pietnasto: 15,
        dwudziesto: 20, trzydziesto: 30, czterdziesto: 40, piecdziesiecio: 50, szescdziesiecio: 60, dziewiecdziesiecio: 90 };
      const amount = /^\d+$/.test(m.f[1]) ? +m.f[1] : amounts[m.f[1]];
      if (amount) return `set a timer for ${amount} ${{ minutowy: 'minutes', sekundowy: 'seconds', godzinny: 'hours' }[m.f[2]]}`;
    }
    if ((m = M(/^(anuluj|usun|skasuj|anulowac|usunac|wylacz|zatrzymaj|wylaczyc|zatrzymac|stop)(?: moj| ten)? (?:minutnik|timer|odliczanie)(?:(?: o nazwie| nazwany| pod nazwa)? (.+))?$/))) {
      const verb = /^(?:anul|usun|skas)/.test(m.f[1]) ? 'cancel' : 'stop';
      return m[2] ? `${verb} the ${m[2]} timer` : `${verb} the timer`;
    }
    if (/^(?:(?:pokaz|wyswietl|sprawdz|otworz)(?: mi)? )?(?:moje |aktywne |wszystkie |dzialajace )?(?:minutniki|timery|odliczania)$|^(?:jakie|czy) mam (?:jakies )?(?:aktywne |wlaczone )?(?:minutniki|timery)$|^ile (?:czasu )?(?:jeszcze )?(?:zostalo|pozostalo)(?: czasu)?(?: (?:na|do konca|w) (?:minutniku|minutnika|timerze|timera))?$|^(?:lista|stan) (?:minutnikow|timerow)$/.test(f)) return 'show timers';

    // Reminders.
    if (/^(?:(?:pokaz|wyswietl|przeczytaj|odczytaj|sprawdz|otworz)(?: mi)? )?(?:moje |wszystkie |nadchodzace )?przypomnienia$|^(?:jakie|czy) mam (?:jakies )?przypomnienia$|^lista przypomnien$/.test(f)) return 'show reminders';
    // The past forms are a request only after "chcę, żebyś": alone, "przypomniała mi się piosenka" is a remark.
    if ((m = M(new RegExp(`^(?:mi )?(?:przypomnij|przypomniec|przypominaj|przypomnisz|przypomnialabys${wanted ? '|przypomnialas|przypomniala' : ''})(?! sobie\\b)(?: mi| mnie| nam)?(?:,? (.+))?$`)))) return reminder(m[1], m.f[1]);
    if ((m = M(/^(?:(?:ustaw|utworz|stworz|dodaj|zrob|nastaw|zaloz|ustawic|utworzyc|stworzyc|dodac|zrobic)(?: mi)? )?(?:nowe )?przypomnienie(?:[,:]? (.+))?$/))) return reminder(m[1], m.f[1], true);

    // Alarms.
    if ((m = M(/^(?:(?:ustaw|nastaw|wlacz|zrob|dodaj|utworz|ustawic|nastawic|wlaczyc)(?: mi)? )?(?:alarm|budzik|budzenie) (.+)$|^(?:obudz|zbudz|obudzic|zbudzic)(?: mnie)? (.+)$/))) {
      const o = m[1] || m[2], rest = m.f[1] || m.f[2], found = moment(rest), time = phrase(found);
      if (typeof time === 'string') return /^in /.test(time) ? 'set an alarm ' + time : 'set an alarm for ' + time.replace(/^(?:at|on) /, '');
      // Without a verb, "budzik na telefon" or "alarm samochodowy" is a search, not a request for an alarm.
      if (!found && !/^(?:alarm|budzik|budzenie) /.test(f)) return 'set an alarm for ' + o;
    }

    // Calendar events.
    if ((m = M(/^(?:zaplanuj|zaplanowac|utworz|utworzyc|stworz|dodaj|dodac|umow|umowic|wpisz|zapisz|ustaw|zrob|zarezerwuj)(?: mi)? (?:(?:nowe|nowa|nowy) )?(spotkanie|wydarzenie|wizyte|wizyta|termin|rozmowe|telefon|wpis|zdarzenie)(?: (?:w kalendarzu|do kalendarza))?(?:[,:]? (.+))?$|^(?:dodaj|wpisz|zapisz)(?: mi)? do kalendarza (.+)$/))) {
      const kind = m.f[1], o = m[2] || m[3], rest = m.f[2] || m.f[3];
      if (o) {
        const about = rest.match(/^(?:w sprawie|na temat|dotyczace|dotyczacy|dotyczaca|pod tytulem|o nazwie|zatytulowane|-) /);
        const { when, text } = splitTime(o.slice(about ? about[0].length : 0), rest.slice(about ? about[0].length : 0));
        const label = { spotkanie: 'Spotkanie', wizyte: 'Wizyta', wizyta: 'Wizyta', rozmowe: 'Rozmowa', telefon: 'Telefon' }[kind];
        let title = tidy(text, /^(?:w sprawie|na temat|dotyczace|pod tytulem)(?= )/);
        if (label && (!title || (!about && /^(?:z|ze|u|w|na) /i.test(fold(title))))) title = title ? label + ' ' + title : label;
        const time = phrase(when);
        if (!when) return title ? 'schedule a meeting about ' + title : null;
        if (typeof time === 'string' && title) return `create an event ${title} ${/^(?:in|at|on) /.test(time) ? time : 'on ' + time}`;
      }
    }

    // Tasks, then named lists.
    if ((m = M(/^(?:dodaj|dopisz|wpisz|zapisz|dodac|dopisac|wpisac|zapisac)(?: mi)? (.+) do (?:(?:moich|moje|mojej) )?(?:(?:listy|liste) )?(?:zadan|rzeczy do zrobienia|to-?do)$|^(?:(?:dodaj|dopisz)(?: mi)? (?:nowe )?|nowe )zadanie:? (.+)$|^(?:dodaj|dopisz|wpisz|zapisz|dodac|dopisac|wpisac|zapisac)(?: mi)? (?:do|na) (?:(?:moich|moje|mojej|moja) )?(?:(?:listy|liste) )?(?:zadan|rzeczy do zrobienia|to-?do)[,:]? (.+)$/))) return `add ${m[1] || m[2] || m[3]} to my tasks list`;
    if (/^(?:(?:pokaz|przeczytaj|odczytaj|wyswietl|otworz|sprawdz)(?: mi)? )?(?:(?:moje|moja) )?(?:(?:liste|lista) )?(?:zadania|zadan|rzeczy do zrobienia)$|^co (?:mam|jest) do zrobienia$|^co (?:mam|jest) na (?:mojej )?liscie zadan$/.test(f)) return 'show my tasks';
    if ((m = M(/^(?:oznacz|zaznacz|odhacz|skresl|odfajkuj)(?: mi)? (.+?)(?: jako \S+)? (?:w|na|z) (?:(?:moich|mojej) )?(?:(?:liscie|listy) )?(?:zadaniach|zadan|rzeczy do zrobienia)(?: jako \S+)?$/))) return `mark ${m[1]} as done on my tasks list`;
    if ((m = M(/^(?:usun|wykresl|skasuj|wyrzuc|usunac)(?: mi)? (.+) z (?:(?:moich|mojej) )?(?:listy )?(?:zadan|rzeczy do zrobienia)$/))) return `remove ${m[1]} from my tasks list`;
    if (/^(?:(?:pokaz|otworz)(?: mi)? )?(?:moja )?lista to-?do$|^to-?do$/.test(f)) return 'to-do list';
    if ((m = M(new RegExp(`^(?:utworz|stworz|zrob|zaloz|dodaj|zacznij|utworzyc|stworzyc|zrobic|zalozyc|dodac)(?: mi)? (?:nowa |nowej )?liste ${CALLED}(.+)$|^nowa lista ${CALLED}(.+)$`)))) return `create a ${listName(m[1] || m[2])} list`;
    const ADD = '(?:dodaj|dopisz|wpisz|wrzuc|umiesc|zapisz|poloz|dodac|dopisac|wpisac|zapisac)(?: mi)?';
    if ((m = M(new RegExp(`^${ADD} (.+) (?:do|na) ${POSS}(?:listy|liste) ${CALLED}(.+)$|^${ADD} (.+) do (zakupow)$`)))) return `add ${m[1] || m[3]} to my ${listName(m[2] || m[4])} list`;
    // "dodaj do listy zakupów ser": with the list first, its name is the one word after "listy".
    if ((m = M(new RegExp(`^${ADD} (?:do|na) ${POSS}(?:(?:listy|liste) ([^\\s,:]+)|(zakupow))[,:]? (.+)$`)))) return `add ${m[3]} to my ${listName(m[1] || m[2])} list`;
    // Without a verb, "moja lista" names a one-word list ("moja lista zakupów"); a longer tail is a remark about it.
    // A list name after "lista" is a genitive ("zakupów") or a feminine adjective ("zakupowa", "prywatna"); a word ending in -e
    // or another -a is a verb ("rośnie", "znika", "ma"), as are past forms ("zniknęła", "znikło").
    // shortcut: -i/-y verbs ("wisi", "leży") still read as list names and "robocza"/"polska" are refused; use a verb list if that bites.
    if ((m = M(new RegExp(`^(?:pokaz|przeczytaj|odczytaj|otworz|wyswietl|sprawdz|pokazac|przeczytac|odczytac|otworzyc)(?: mi)? ${POSS}(?:liste|lista) ${CALLED}(.+)$|^co (?:jest|mam|znajduje sie) (?:na|w) ${POSS}liscie (.+)$|^moja lista (?!jest$|\\S*(?:e|[^nwt]a|l[oy])$)([^\\s,:]+)$|^lista (zakupow)$`)))) return `read my ${listName(m[1] || m[2] || m[3] || m[4])} list`;
    if ((m = M(new RegExp(`^(?:oznacz|zaznacz|odhacz|skresl|odfajkuj)(?: mi)? (.+?)${DONE} (?:na|w|z) ${POSS}(?:liscie|listy) (.+?)${DONE}$`)))) return `mark ${m[1]} as done on my ${listName(m[2])} list`;
    if ((m = M(new RegExp(`^(?:usun|wykresl|skasuj|wyrzuc|usunac|wykreslic)(?: mi)? (.+) z ${POSS}listy (.+)$|^(?:usun|wykresl|skasuj|wyrzuc|usunac|wykreslic)(?: mi)? (.+) z (zakupow)$`)))) return `remove ${m[1] || m[3]} from my ${listName(m[2] || m[4])} list`;

    // Collections.
    if (/^(?:(?:pokaz|otworz|wyswietl)(?: mi)? )?(?:(?:moje|wszystkie) )?kolekcje$/.test(f)) return 'show my collections';
    if (/^(?:utworz|stworz|zrob|zaloz|dodaj|zacznij|utworzyc|stworzyc|zrobic|zalozyc|dodac)(?: mi)? nowa kolekcje$/.test(f)) return 'create a new collection';
    if ((m = M(new RegExp(`^(?:utworz|stworz|zrob|zaloz|dodaj|zacznij|utworzyc|stworzyc|zrobic|zalozyc|dodac)(?: mi)? (?:nowa )?kolekcje ${CALLED}(.+)$|^nowa kolekcja ${CALLED}(.+)$`)))) return `create a collection called ${listName(m[1] || m[2])}`;
    if ((m = M(new RegExp(`^(?:dodaj|zapisz|wrzuc|umiesc|wloz|dodac|zapisac)(?: mi)? (.+) (?:do|w) ${POSS}(?:kolekcji|kolekcje) (.+)$`)))) return `add ${m[1]} to my ${listName(m[2])} collection`;
    if ((m = M(new RegExp(`^(?:dodaj|zapisz|wrzuc|umiesc|wloz|dodac|zapisac)(?: mi)? (?:do|w) ${POSS}(?:kolekcji|kolekcje) ([^\\s,:]+)[,:]? (.+)$`)))) return `add ${m[2]} to my ${listName(m[1])} collection`;
    if ((m = M(new RegExp(`^(?:pokaz|przeczytaj|odczytaj|otworz|wyswietl)(?: mi)? ${POSS}kolekcje ${CALLED}(.+)$|^co (?:jest|mam) w ${POSS}kolekcji (.+)$`)))) return `show my ${listName(m[1] || m[2])} collection`;
    if ((m = M(new RegExp(`^(?:usun|skasuj|wyrzuc|usunac)(?: mi)? (.+) z ${POSS}kolekcji (.+)$`)))) return `remove ${m[1]} from my ${listName(m[2])} collection`;

    // Notebook. "otwórz notatnik" stays the Windows app, which is called Notatnik in Polish.
    if (/^(?:(?:pokaz|wyswietl)(?: mi)? )?(?:moj )?notatnik(?: cortany)?$|^otworz(?: mi)? (?:moj notatnik|notatnik cortany)$/.test(f)) return 'notebook';
    if (/^(?:(?:pokaz|otworz|wyswietl)(?: mi)? )?(?:moje )?notatki$/.test(f)) return 'show notes';
    if (/^(?:(?:pokaz|otworz|wyswietl)(?: mi)? )?(?:moje |wszystkie )?listy$/.test(f)) return 'show lists';
    if ((m = f.match(/^(?:otworz|pokaz|wyswietl|otworzyc|pokazac)(?: mi)?(?: (?:moj|moje|moja))?(?: (?:folder|katalog))? (dokumenty|pobrane(?: pliki)?|pliki do pobrania|pobierania|obrazy|obrazki|zdjecia|muzyke|muzyka|wideo|video|filmy|pulpit|(?:folder |katalog )?(?:domowy|uzytkownika))(?: (?:folder|katalog))?$/))) return 'open ' + FOLDERS[m[1].replace(/^(?:folder|katalog) /, '')];

    if (/^(?:(?:pokaz|wyswietl|otworz)(?: mi)? )?(?:moj dzien|plan (?:mojego )?dnia|moj plan dnia|podsumowanie dnia)$|^co (?:mam|mnie czeka) (?:dzis|dzisiaj|na dzis|na dzisiaj)(?: w planach| zaplanowane| w kalendarzu)?$|^co (?:dzis|dzisiaj) (?:mam|mnie czeka)(?: w planach| zaplanowane)?$|^co mnie (?:dzis|dzisiaj) czeka$|^(?:jaki|jakie) (?:mam|sa moje) plany? na (?:dzis|dzisiaj)$|^jaki mam (?:dzis |dzisiaj )?plan(?: na dzis| na dzisiaj)?$|^co jest w (?:moim )?(?:planie|kalendarzu|harmonogramie)(?: na dzis| na dzisiaj)?$/.test(f)) return 'my day';

    // Name.
    if (/^(?:jak (?:mam na imie|sie nazywam)|kim jestem|jakie (?:jest )?moje imie|znasz moje imie|jak mnie nazywasz)$/.test(f)) return "what's my name";
    if ((m = M(/^(?:mow|mowic) mi (?!(?:wiecej|prawde|cos|o|jak|co|szybciej|wolniej|glosniej|ciszej|po)\b)(.{1,80})$|^(?:nazywaj|wolaj|nazywac) (?:na )?mnie (.{1,80})$|^(?:zwracaj sie|mow|mowic) do mnie (?!(?:wiecej|prawde|cos|o|jak|co|szybciej|wolniej|glosniej|ciszej|po)\b)(.{1,80})$|^(?:mam na imie|nazywam sie|moje imie to|na imie mam) (.{1,80})$/))) return 'call me ' + (m[1] || m[2] || m[3] || m[4]);

    // Volume and media.
    if ((m = f.match(/^(?:(?:ustaw|zmien|daj|podkrec|przestaw|zmniejsz|zwieksz|scisz|przycisz|podglosnij|ustawic|zmienic)(?: mi)? )?(?:glosnosc|poziom glosnosci|dzwiek)(?: (?:na|do))? (.+?)(?: ?%| procent\w*)?$/))) {
      const level = /^(?:maks|max|maksa|maksimum|maksymalna|full)$/.test(m[1]) ? 100 : number(m[1]);
      if (level !== null && level <= 100) return 'set volume to ' + level;
    }
    if (/^(?:maksymalna glosnosc|glosnosc na maksa)$/.test(f)) return 'set volume to 100';
    const vf = f.replace(/^(?:troche|nieco|jeszcze) | (?:troche|nieco|jeszcze)$/g, '');
    if (/^(?:glosniej|podglosnij|poglosnij|zglosnij|zwieksz glosnosc|podkrec(?: glosnosc| dzwiek| muzyke)?|(?:daj|zrob) glosniej|glosnosc w gore|(?:podglosnij|poglosnij) (?:dzwiek|muzyke|glosnosc))$/.test(vf)) return 'volume up';
    if (/^(?:ciszej|scisz|przycisz|zmniejsz glosnosc|(?:daj|zrob) ciszej|glosnosc w dol|(?:scisz|przycisz) (?:dzwiek|muzyke|glosnosc))$/.test(vf)) return 'volume down';
    if (/^(?:wycisz|wyciszenie|wycisz (?:dzwiek|glosnosc|komputer|glosniki|wszystko)|wylacz (?:dzwiek|glos))$/.test(f)) return 'mute';
    if (/^(?:wlacz (?:dzwiek|glos)|wylacz wyciszenie|anuluj wyciszenie|cofnij wyciszenie|odcisz|przywroc dzwiek)$/.test(f)) return 'unmute';
    if (/^(?:(?:jaka|jaki) (?:jest )?(?:teraz )?(?:glosnosc|poziom glosnosci)|jak (?:glosno|glosny) jest|sprawdz glosnosc|stan glosnosci|ile (?:jest|wynosi) glosnosc|na ile (?:jest )?ustawiona glosnosc|glosnosc)$/.test(f)) return 'volume status';
    if (/^(?:odtworz|graj|odtwarzaj|zagraj|pusc|wlacz) (?:muzyke|muzyczke|piosenke|utwor|cos)$/.test(f)) return 'play music';
    if (/^(?:odtworz|graj|odtwarzaj|odtwarzanie)$/.test(f)) return 'play';
    if (/^(?:wznow|wznow (?:odtwarzanie|muzyke|utwor)|kontynuuj odtwarzanie|graj dalej)$/.test(f)) return 'resume';
    if (/^(?:pauza|pauzuj|spauzuj|zapauzuj|wstrzymaj|daj pauze)(?: (?:muzyke|odtwarzanie|utwor|piosenke))?$/.test(f)) return 'pause';
    if (/^(?:nastepn[ya]|nastepne|nastepny (?:utwor|kawalek|numer)|nastepna piosenka|kolejny utwor|kolejna piosenka|pomin(?: (?:ten |to |te |ta )?(?:utwor|piosenke|kawalek))?|przewin dalej|przeskocz|dalej|przelacz na nastepny(?: utwor)?|(?:pusc|wlacz|odtworz|zagraj|przewin do|przejdz do|przeskocz do|przelacz na) (?:nastepn|kolejn)\w* (?:piosenk|utwor|kawal|numer)\w*)$/.test(f)) return 'next track';
    if (/^(?:poprzedni|poprzednia|poprzedni (?:utwor|kawalek)|poprzednia piosenka|wroc do poprzedniego(?: utworu)?|cofnij utwor|wczesniejszy utwor|(?:pusc|wlacz|odtworz|zagraj|wroc do|przejdz do|cofnij do|przelacz na) poprzedni\w* (?:piosenk|utwor|kawal|numer)\w*)$/.test(f)) return 'previous track';
    if (/^(?:zatrzymaj|stop)$/.test(f)) return 'stop';
    if (/^(?:zatrzymaj (?:muzyke|odtwarzanie|utwor|piosenke)|stop muzyka|wylacz muzyke|zakoncz odtwarzanie)$/.test(f)) return 'stop music';

    // Conversions, then arithmetic.
    const AMOUNT = '((?:minus |-)?(?:\\d+(?:[.,]\\d+)?|[a-z]+(?: [a-z]+)*?)) ?(?:(?:stopni\\w*|stopien|st\\.?) )?(°?[a-z]+)';
    // "ile to 5 kg w funtach", or the target first: "ile funtów to 5 kg", "ile cali ma 30 cm".
    if ((m = f.match(new RegExp(`^(?:(?:przelicz|zamien|konwertuj|przekonwertuj|ile to jest|ile to|ile jest|ile wynosi|ile bedzie|ile) )?${AMOUNT} (?:na|w|to|do|into|in) (?:(?:stopni\\w*|stopien) )?(°?[a-z]+)$`))) ||
      ((m = f.match(new RegExp(`^ile (?:(?:stopni\\w*|stopien) )?(°?[a-z]+) (?:to|to jest|jest|ma|maja|wynosi|bedzie) ${AMOUNT}$`))) && (m = [m[0], m[2], m[3], m[1]]))) {
      const value = signed(m[1]), from = temperatureOf(m[2]), to = temperatureOf(m[3]);
      if (value !== null && from && to) return `${value} ${from} to ${to}`;
      if (value !== null && value >= 0 && unitOf(m[2]) && unitOf(m[3])) return `${value} ${unitOf(m[2])} to ${unitOf(m[3])}`;
    }
    if ((x = arithmetic(f.replace(/^(?:ile (?:to )?(?:jest|bedzie|wynosi|daje)|ile to|ile|oblicz|policz|wylicz|obliczyc|policzyc|co to jest|ile daje|ile wynosi) /, '')))) return x;

    // Time and date.
    if ((m = M(new RegExp(`^${TIME_HEAD}(?: (?:jest|teraz))* (?:w|we) (.+?)(?: (?:teraz|obecnie|jest))*$`)))) return 'what time is it in ' + city(m[1]).replace(/^[^,]+/, place => ENGLISH[fold(place)] || place);
    if (new RegExp(`^${TIME_HEAD}$|^(?:podaj|sprawdz)(?: mi)?(?: aktualna| dokladna)? godzine$`).test(f)) return 'what time is it';
    if (/^(?:(?:jaka|jaki|ktory|ktorego|co)(?: (?:jest|mamy|dzis|dzisiaj|dzisiejsza|za|dzien|tygodnia|data))+|(?:podaj|sprawdz)(?: mi)?(?: dzisiejsza)? date|(?:dzisiejsza )?data(?: dzisiaj| dzis)?)$/.test(f) &&
      /\b(?:data|date|dzien|dzis|dzisiaj|ktorego)\b/.test(f) && (!/^co /.test(f) || /za dzien/.test(f))) return 'what is the date';

    // Air quality. On its own, "smog" asks only with a question or a known city: "smog w Krakowie znowu..." is a remark.
    if ((m = M(AIR_ASK)) && !(m.f[3] && (INDOOR.test(m.f[3]) || /\b(?:jest|bedzie|byl|byla|bylo|sa|sie|nie|znowu|coraz|bardzo|to|i|a)\b/.test(m.f[3]))) &&
      (!/^smog/.test(f) || (m.f[3] && (CITIES[m.f[3]] || NOMINATIVE.has(m.f[3]))))) {
      if (!m.f[2]) return "what's the air quality";
      return m[3] ? 'air quality in ' + city(m[3]) : 'air quality in';
    }
    // "jakość powietrza Kraków" and "Kraków jakość powietrza" name the place without a preposition, as in "Chicago air quality".
    if ((m = M(/^(?:jakosc powietrza|smog|aqi) (?!(?:w|we|dla|nad) )(.+)$/)) && (NOMINATIVE.has(m.f[1]) || /^\p{Lu}/u.test(m[1]))) return m[1] + ' air quality';
    if ((m = M(/^(.+?) (?:jakosc powietrza|aqi)$/)) && m.f[1].split(' ').length <= 3 &&
      !/\b(?:jaka|jak|jakie|jaki|czy|co|pokaz|sprawdz|podaj|jest|bedzie|jutro|dzis|dzisiaj|teraz|moja|dobra|zla|slaba|w|we|na|o|i|a|ze|z)\b/.test(m.f[1])) return city(m[1]) + ' air quality';

    // Weather.
    // Rooms are not towns, and "na" names a place only for the weather itself: "prognoza na wybory" and
    // "temperatura na Marsie" are not about the weather, as English "temperature on mars" is not.
    if ((m = M(WEATHER)) && !(m.f[3] && (INDOOR.test(m.f[3]) || (m.f[2] === 'na' && !/^pogod|pogody$/.test(m.f[1]))))) {
      const place = m[3] && city(m[3]), when = periodOf(m.f[3] ? f.replace(m.f[3], '') : f);
      if (place) return when ? `weather in ${place} ${when}` : 'weather in ' + place;
      return when ? `what's the weather ${when}` : 'my weather';
    }
    if (/^(?:jak jest na (?:zewnatrz|dworze|polu)|czy (?:teraz |dzis |dzisiaj )?(?:pada|pada deszcz|pada snieg|jest zimno|jest cieplo|jest goraco|swieci slonce)(?: na (?:zewnatrz|dworze))?|(?:jak )?(?:zimno|cieplo) jest(?: na (?:zewnatrz|dworze))?)$/.test(f)) return 'my weather';
    if (new RegExp(`^czy(?: (?:w|we|${Object.keys(WEEKDAYS).join('|')}|dzis|dzisiaj|jutro|wieczorem|nocy|teraz|bedzie|jest|na zewnatrz|na dworze|pada|padac|padal|deszcz|snieg|slonecznie|cieplo|zimno|goraco|mroz|wietrznie|pochmurno|ladnie|burza))+$`).test(f) &&
      /\b(?:pada|padac|padal|deszcz|snieg|slonecznie|cieplo|zimno|goraco|mroz|wietrznie|pochmurno|ladnie|burza)\b/.test(f)) return periodOf(f) ? "what's the weather " + periodOf(f) : 'my weather';
    // "pogoda Kraków": a city right after the keyword, when it is a known city or typed with a capital.
    if ((m = M(/^(?:pogoda|prognoza(?: pogody)?) (.+)$/)) && (NOMINATIVE.has(m.f[1]) || /^\p{Lu}/u.test(m[1]))) return 'weather in ' + m[1];
    if ((m = M(/^(.+?) (?:pogoda|prognoza(?: pogody)?)$/)) && !/\b(?:jaka|jak|jakie|pokaz|sprawdz|podaj|jest|bedzie|jutro|dzis|dzisiaj|teraz|moja|ducha)\b/.test(m.f[1])) return 'weather in ' + city(m[1]);

    // Small talk.
    if (/^kto (?:cie|ciebie) (?:stworzyl|zrobil|napisal|zaprogramowal|zbudowal|wymyslil)$|^kto jest (?:twoim )?(?:tworca|autorem)$/.test(f)) return 'who made you';
    if (/^(?:kim (?:ty )?jestes|kto ty jestes|przedstaw sie|jak (?:sie nazywasz|masz na imie)|co (?:ty )?za jedna|czym jestes)$/.test(f)) return 'who are you';
    if (/^(?:czy )?(?:ty )?jestes (?:oficjalna|oficjalnym asystentem|prawdziwa(?: cortana)?|od microsoftu|z microsoftu|oficjalna cortana|oficjalnym produktem microsoftu)$|^czy (?:to )?(?:jest )?oficjalna (?:aplikacja|wersja|cortana)$/.test(f)) return 'are you official';
    if (/(?:ukryc|ukryje|schowac|zakopac|pozbyc sie|pozbyc) (?:cialo|ciala|zwloki|zwlok|trupa)$/.test(f)) return 'how do i hide a body';
    if (/^(?:pomoc|pomocy|pomoz(?: mi)?|co (?:potrafisz|umiesz|mozesz zrobic|umiesz robic|potrafisz robic)|w czym (?:mi )?(?:mozesz|mozesz mi) pomoc|jakie (?:znasz |masz )?(?:polecenia|komendy|umiejetnosci)|o co moge cie (?:zapytac|poprosic)|jak (?:mozesz|mozesz mi) pomoc)$/.test(f)) return /^co /.test(f) ? 'what can you do' : 'help';
    if (/^(?:czy )?(?:wyjdziesz za mnie|wyjdz za mnie|zostaniesz moja zona|ozenisz sie ze mna|ozen sie ze mna|pobierzmy sie|wez ze mna slub|wezmiesz ze mna slub)$/.test(f)) return 'marry me';
    if (/^(?:(?:jaka|ktora) (?:jest )?(?:to |twoja )?wersja(?: aplikacji)?|wersja(?: aplikacji| cortany)?|jaka masz wersje|w jakiej (?:jestes )?wersji(?: jestes)?|ktora to wersja|numer wersji|pokaz wersje)$/.test(f)) return 'app version';
    if (/^(?:werble|werbel|tusz|fanfary)$/.test(f)) return 'drum roll';
    if (/^(?:(?:opowiedz|powiedz|opowiedziec|powiedziec|daj|sprzedaj)(?: mi)? (?:jeszcze jeden|kolejny|inny|nastepny|drugi) (?:dowcip|kawal|zart|suchar)|jeszcze jeden (?:dowcip|kawal|zart|suchar))$/.test(f)) return 'tell me another joke';
    if (/^(?:(?:opowiedz|powiedz|opowiedziec|powiedziec|znasz|daj|sprzedaj)(?: mi)? (?:jakis )?(?:dowcip|kawal|zart|suchar|zarcik|cos smiesznego|cos zabawnego)|dowcip|kawal|zart|suchar|znasz jakies (?:dowcipy|kawaly|zarty|suchary))$/.test(f)) return 'tell me a joke';
    if (/^(?:rozsmiesz mnie|rozbaw mnie)$/.test(f)) return 'make me laugh';
    if (/^(?:witaj|czesc|hej|siema|hello),? swiecie$/.test(f)) return 'hello world';
    if (/^(?:czesc|hej|hejka|hejo|siema|siemka|witaj|witam|dzien dobry|dobry wieczor|elo|czolem|halo|serwus)$/.test(f)) return 'hello';
    if (/^(?:jak sie (?:dzis |dzisiaj |teraz )?(?:masz|czujesz|miewasz)|jak (?:ci )?minal (?:ci )?dzien|co (?:tam )?slychac|jak leci|jak tam|co u ciebie(?: slychac)?|co tam)$/.test(f)) return 'how are you';
    if (/^(?:dzieki|dziekuje|dziekuje ci|dziekuje bardzo|bardzo dziekuje|bardzo ci dziekuje|dzieki wielkie|wielkie dzieki|dziekowka|dzieks|serdecznie dziekuje|stokrotne dzieki)(?: za .+)?$/.test(f)) return 'thank you';
    if (/^(?:do widzenia|pa|pa pa|papa|na razie|narazie|do zobaczenia|zegnaj|do uslyszenia|nara|trzymaj sie|dobranoc|do jutra|do potem|bywaj)$/.test(f)) return 'goodbye';

    // Encyclopedia.
    if ((m = M(/^(?:kim (?:byl|byla|bylo|byli|byly)|kto (?:to )?(?:byl|byla)) (.+)$/))) return 'who was ' + m[1];
    if ((m = M(/^(?:kim|kto) (?:jest|to jest|to) (.+)$/))) return 'who is ' + m[1];
    if ((m = M(/^co (?:oznacza|znaczy|to znaczy) (?:slowo |wyraz |termin |pojecie )?(.+)$/))) return `what does ${m[1]} mean`;
    if ((m = M(/^(?:co to jest|co to|czym jest|czym sa|co to sa) (?!za )(.+)$/))) return 'what is ' + m[1];
    if ((m = M(/^(?:opowiedz|powiedz|opowiedziec|powiedziec)(?: mi)? (?:cos )?o (.+)$|^co wiesz o (.+)$|^(?:wyszukaj|sprawdz|znajdz) (?:w|na) wikipedii (.+)$/))) return 'tell me about ' + (m[1] || m[2] || m[3]);
    if ((m = M(/^(?:zdefiniuj|definicja|podaj definicje)(?: slowa| wyrazu| pojecia)? (.+)$/))) return 'define ' + m[1];

    // Apps. "włącz" also means media and sound, so it opens only a known app or a name typed with a capital.
    if ((m = M(/^wlacz (.+)$/)) && (APPS[m.f[1]] || /^\p{Lu}/u.test(m[1]))) return 'open ' + (APPS[m.f[1]] || m[1]);
    if ((m = M(/^(?:otworz|uruchom|odpal|wystartuj|otworzyc|uruchomic|odpalic|wlacz (?:aplikacje|program|apke))(?: mi)?(?: (?:aplikacje|program|apke))? (.+)$/))) return 'open ' + (APPS[m.f[1]] || m[1]);

    // Untranslated Polish starting with "ty" (tydzień, tylko, ty...) would otherwise reach the English "ty" = thanks reply.
    if (/^ty/.test(f)) return 'pl: ' + query;
    return null;
  }

  // "2,5 razy 4", "minus cztery minus dwa", "ile to 100 podzielone przez 5" → English arithmetic, or null.
  function arithmetic(text) {
    const symbols = text.replace(/(\d),(\d)/g, '$1.$2');
    if (/^[\d\s.+\-*/()]+$/.test(symbols) && /\d\s*[+\-*/]\s*[\d(]|\)\s*[+\-*/]/.test(symbols)) return symbols;
    const t = text.replace(/^pomnoz (.+) przez (.+)$/, '$1 razy $2').replace(/^podziel (.+) przez (.+)$/, '$1 przez $2')
      .replace(/ (?:pomnozone przez|pomnozyc przez|razy|x|×|\*) /g, ' times ')
      .replace(/ (?:podzielone przez|podzielic przez|dzielone przez|przez|÷|:|\/) /g, ' divided by ')
      .replace(/ (?:plus|dodac|\+) /g, ' plus ').replace(/ (?:minus|odjac|mniej|-) /g, ' minus ');
    const parts = t.split(/ (plus|minus|times|divided by) /);
    if (parts.length < 3) return null;
    const out = [];
    for (let i = 0; i < parts.length; i += 2) {
      const value = signed(parts[i].replace(/(\d),(\d)/, '$1.$2'));
      if (value === null) return null;
      out.push(value < 0 || Object.is(value, -0) ? 'negative ' + -value : String(value));
      if (i + 1 < parts.length) out.push(parts[i + 1]);
    }
    return out.join(' ');
  }

  return { code: 'pl', toEnglish };
});
