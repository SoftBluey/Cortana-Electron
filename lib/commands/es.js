(function(root, factory) {
  const language = factory();
  if (typeof module === 'object' && module.exports) module.exports = language;
  else (root.CortanaCommandLanguages = root.CortanaCommandLanguages || {})[language.code] = language;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  // Spanish (Spain, tú). Patterns run on a folded copy of the query (lowercase, no accents, ñ as n) that has
  // the same length as the original, so match positions give back the user's own words and casing.
  const fold = text => text.split('').map(c => { const l = c.toLowerCase(); return (l.length === 1 ? l : c).normalize('NFD')[0]; }).join('');

  const NUMBERS = { cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
    diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
    veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25,
    veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60,
    setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, quinientos: 500, quinientas: 500, setecientos: 700,
    setecientas: 700, novecientos: 900, novecientas: 900, mil: 1000 };
  for (const [word, n] of [['dos', 2], ['tres', 3], ['cuatro', 4], ['seis', 6], ['ocho', 8]]) NUMBERS[word + 'cientos'] = NUMBERS[word + 'cientas'] = n * 100;
  const WORD = Object.keys(NUMBERS).sort((a, b) => b.length - a.length).join('|');
  const N = `(?:\\d+|(?:${WORD})(?: (?:y )?(?:${WORD}))*)(?![a-z])`;
  function num(text) {
    if (/^\d+$/.test(text)) return Number(text);
    let total = 0, part = 0, previous = null;
    for (const word of text.split(' ')) {
      if (word === 'y') { if (!(previous >= 20 && previous < 100)) return null; previous = 'y'; continue; }
      const value = NUMBERS[word];
      if (value === undefined) return null;
      if (value === 1000) { total += (part || 1) * 1000; part = 0; } else part += value;
      previous = value;
    }
    return previous === 'y' ? null : total + part;
  }

  // Durations in seconds: "dos horas y media", "un cuarto de hora", "1 hora 15 minutos".
  const UNIT = 'semanas?|segundos?|segs?|minutos?|minutitos?|mins?|horas?|hrs?|h|dias?';
  const unitSeconds = unit => /^sem/.test(unit) ? 604800 : /^s/.test(unit) ? 1 : /^m/.test(unit) ? 60 : /^h/.test(unit) ? 3600 : 86400;
  const SPECIAL = { 'media hora': 1800, 'cuarto de hora': 900, 'un cuarto de hora': 900, 'tres cuartos de hora': 2700, 'hora y media': 5400, 'minuto y medio': 90 };
  const DURATION = new RegExp(`^(${N}|un par de|medio|media|unos|unas) (${UNIT})(?: y (media|medio|cuarto))?(?:,? (?:y )?(.+))?$`);
  function duration(text) {
    if (Object.hasOwn(SPECIAL, text)) return SPECIAL[text];
    const m = text.match(DURATION);
    if (!m || /^un[oa]s$/.test(m[1])) return null;
    const amount = m[1] === 'un par de' ? 2 : /^medi/.test(m[1]) ? 0.5 : num(m[1]);
    const unit = unitSeconds(m[2]), rest = m[4] ? duration(m[4]) : 0;
    if (amount === null || rest === null) return null;
    return amount * unit + (m[3] ? unit / (m[3] === 'cuarto' ? 4 : 2) : 0) + rest;
  }
  const amount = s => s % 86400 === 0 ? `${s / 86400} days` : s % 3600 === 0 ? `${s / 3600} hours` : s % 60 === 0 ? `${s / 60} minutes` : `${s} seconds`;

  // Clock times become 24-hour HH:MM. Without "de la tarde" or a similar marker the hour is taken as said,
  // like the English grammar does with "at 3".
  const WEEKDAYS = { lunes: 'monday', martes: 'tuesday', miercoles: 'wednesday', jueves: 'thursday', viernes: 'friday', sabado: 'saturday', domingo: 'sunday' };
  const WD = Object.keys(WEEKDAYS).join('|');
  const HOUR = `\\d{1,2}|${['cero', 'una', 'uno', ...Object.keys(NUMBERS).filter(w => NUMBERS[w] >= 2 && NUMBERS[w] <= 24)].join('|')}`;
  const MARK = 'de la (manana|tarde|noche|madrugada)|del? (mediodia)|([ap])\\.? ?m\\.?';
  const PREP = '(?:a|para|sobre|hacia|a eso de|alrededor de|antes de)';
  const CLOCK = new RegExp(`^${PREP} (?:las|la) (${HOUR})(?:[:.h](\\d{2})|h| horas?)?(?:(?: y| con)? (cuarto|media|${N})(?: minutos?)?| menos (cuarto|${N})(?: minutos?)?)?(?: en punto)?(?: (?:${MARK}))?$`);
  const DIGITS = new RegExp(`^(?:${PREP} (?:las |la )?)?(\\d{1,2}):(\\d{2})(?: h| horas)?(?: (?:${MARK}))?$`);
  const pad = n => String(n).padStart(2, '0');
  function hour24(h, mark) {
    if (mark === 'a' || mark === 'p') return h < 1 || h > 12 ? null : h % 12 + (mark === 'p' ? 12 : 0);
    if (mark === 'manana') return h > 12 ? null : h;
    if (mark === 'madrugada') return h > 12 ? null : h % 12;
    if (mark === 'tarde') return h >= 1 && h < 12 ? h + 12 : h;
    if (mark === 'noche') return h === 12 ? 0 : h >= 5 && h < 12 ? h + 12 : h;
    if (mark === 'mediodia') return h >= 1 && h <= 4 ? h + 12 : h;
    return h === 24 ? 0 : h;
  }
  function clock(text, context) {
    if (/^(?:(?:a|al|para|sobre|hacia|para el) )?(?:el |la )?mediodia$/.test(text)) return '12:00';
    if (/^(?:(?:a|para|sobre|hacia) )?(?:la )?medianoche$/.test(text)) return '00:00';
    let m = text.match(DIGITS);
    if (m) {
      const mark = m[3] || m[4] || m[5] || context, h = hour24(Number(m[1]), mark);
      // An impossible typed clock stays visible, so the grammar can reject it instead of guessing.
      if (!mark && (Number(m[1]) > 23 || Number(m[2]) > 59)) return `${m[1]}:${m[2]}`;
      return h === null || h > 23 || Number(m[2]) > 59 ? null : `${pad(h)}:${m[2]}`;
    }
    m = text.match(CLOCK);
    if (!m) return null;
    const mark = m[5] || m[6] || m[7] || context;
    let h = hour24(num(m[1]), mark), min = m[2] ? Number(m[2]) : 0;
    if (h === null) return null;
    if (m[3]) min = m[3] === 'cuarto' ? 15 : m[3] === 'media' ? 30 : num(m[3]);
    if (m[4]) { min = 60 - (m[4] === 'cuarto' ? 15 : num(m[4])); h = (h + 23) % 24; }
    return h > 23 || min === null || min < 0 || min > 59 || (m[2] && (m[3] || m[4])) ? null : `${pad(h)}:${pad(min)}`;
  }
  const PARTS = { manana: '09:00', tarde: '16:00', noche: '21:00' };
  const DAY = new RegExp(`^(?:para |el dia de |de )?(?:(hoy|manana)|esta (manana|tarde|noche)|(?:el |del |este |el proximo |el siguiente |para el |para el proximo )?(${WD})(?: que viene| proximo)?)(?:,? por la (manana|tarde|noche))?$`);
  function day(text) {
    const m = text.match(DAY);
    if (!m) return null;
    const part = m[2] || m[4];
    const en = m[2] === 'noche' ? 'tonight' : m[1] === 'manana' ? 'tomorrow' : m[3] ? 'on ' + WEEKDAYS[m[3]] : 'today';
    return { en, part, at: PARTS[part] || '09:00' };
  }
  // A time phrase is a few words. Longer text is not one, which keeps the word-split loops below from going cubic on long input.
  const MAX_TIME_WORDS = 20;
  // Returns a time phrase that parseDateTime accepts ("in 20 minutes", "tomorrow at 07:30", "at 15:00").
  function when(text) {
    if (text.split(' ').length > MAX_TIME_WORDS) return null;
    const relative = text.match(/^(?:para )?(?:en|dentro de)(?: unos| unas)? (.+)$/);
    if (relative) { const s = duration(relative[1]); return s > 0 && Number.isInteger(s) ? 'in ' + amount(s) : null; }
    const d = day(text);
    if (d) return `${d.en} at ${d.at}`;
    const c = clock(text);
    if (c) return 'at ' + c;
    const words = text.split(' ');
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(' ').replace(/,$/, ''), b = words.slice(i).join(' ');
      let d1 = day(a), c1 = d1 && clock(b, d1.part);
      if (c1) return `${d1.en} at ${c1}`;
      d1 = day(b); c1 = d1 && clock(a, d1.part);
      if (c1) return `${d1.en} at ${c1}`;
    }
    return null;
  }
  const RECUR = new RegExp(`^(?:(todos los dias|cada dia|a diario|diariamente)|((?:todos )?los dias (?:laborables|laborales|de diario|entre semana)|cada dia laborable|entre semana|de lunes a viernes)|(?:(?:todos )?los|cada) (${WD})s?|(?:todas las|cada) (manana|tarde|noche)s?)$`);
  function recurring(text) {
    const words = text.split(' ');
    if (words.length > MAX_TIME_WORDS) return null;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(' ').replace(/,$/, ''), b = words.slice(i).join(' ');
      for (const [r, c] of [[a, b], [b, a]]) {
        const m = r.match(RECUR), at = m && clock(c, m[4]);
        if (at) return `${m[1] || m[4] ? 'every day' : m[2] ? 'every weekday' : 'every ' + WEEKDAYS[m[3]]} at ${at}`;
      }
    }
    return null;
  }

  // Splits "<text> <time>" or "<time> <text>" into the reminder text (user's words) and a time phrase.
  function split(q, k, find) {
    const qw = q.split(' '), kw = k.split(' '), n = kw.length;
    const text = (i, j) => qw.slice(i, j).join(' ').replace(/^(?:que|de|para) /i, '').replace(/[,;:]+$/, '').trim();
    for (let i = Math.max(1, n - MAX_TIME_WORDS); i < n; i++) { const t = find(kw.slice(i).join(' ').replace(/^, ?/, '')); if (t) return { text: text(0, i), time: t, last: true }; }
    for (let i = Math.min(n, MAX_TIME_WORDS); i > 0; i--) { const t = find(kw.slice(0, i).join(' ').replace(/,$/, '')); if (t) return { text: text(i, n), time: t, last: false }; }
    return null;
  }
  function remind(q, k, needsTime) {
    const lead = k.match(/^(?:de que|que|de) /);
    if (lead) { q = q.slice(lead[0].length); k = k.slice(lead[0].length); }
    const whole = when(k);
    if (whole) return `remind me ${whole}`;
    const repeat = split(q, k, recurring);
    if (repeat && repeat.text) return `remind me to ${repeat.text} ${repeat.time}`;
    const timed = split(q, k, when);
    if (timed) return timed.text ? `remind me ${timed.time} to ${timed.text}` : `remind me ${timed.time}`;
    return needsTime || !q ? null : `remind me to ${q.replace(/^(?:que|de|para) /i, '')}`;
  }
  function event(type, q, k) {
    const lead = k.match(/^(?:(?:en|a|al) (?:mi |el )?calendario )?/);
    q = q.slice(lead[0].length); k = k.slice(lead[0].length);
    const whole = when(k), timed = whole ? { text: '', time: whole } : split(q, k, when);
    let title = timed ? timed.text : q;
    title = title.replace(/^(?:sobre|acerca de|de|para|llamad[oa]|titulad[oa]|con el titulo)[: ]+|^: ?/i, '').trim();
    if (!title || /^con /i.test(title)) title = (type + ' ' + title).trim();
    if (!title || (!timed && !k)) return null;
    return timed ? `create an event ${title} ${timed.time}` : `create an event ${title}`;
  }
  function timer(q, k) {
    const m = new RegExp('^(.+?)(?:,? (?:llamad[oa]|que se llame|con (?:el )?nombre(?: de)?|de nombre|para(?: (?:el|la|los|las))?) (.+))?$', 'd').exec(k);
    const s = duration(m[1]);
    if (!s || s >= 86400 || !Number.isInteger(s)) return null;
    const label = m[2] && q.slice(...m.indices[2]);
    return `set a timer for ${amount(s)}${label ? ' named ' + label : ''}`;
  }
  function volume(text) {
    const level = /^(?:el maximo|maximo|tope)$/.test(text) ? 100 : /^(?:el )?minimo$/.test(text) ? 0 : /^la mitad$/.test(text) ? 50 : num(text);
    return Number.isInteger(level) && level >= 0 && level <= 100 ? 'set volume to ' + level : null;
  }

  function calc(text, prefixed) {
    // Spanish writes 1.000,5 for one thousand and a half.
    let s = text.replace(/\b(\d{1,3})((?:\.\d{3})+)(?![\d.])/g, (_, a, b) => a + b.replace(/\./g, '')).replace(/(\d),(\d)/g, '$1.$2'), words = prefixed;
    if (/^[\d\s.+\-*/()]+$/.test(s) && !prefixed) return null;
    const token = new RegExp(`^ *(?:(\\d+(?:\\.\\d+)?)|(${N})|(mas|\\+)|(menos|-)|(dividido (?:por|entre)|entre|partido por|/)|(multiplicado por|por|x|\\*)|([()]))`);
    const out = [];
    let numbers = 0, operators = 0;
    while (s.trim()) {
      const m = token.exec(s);
      if (!m) return null;
      s = s.slice(m[0].length);
      if (m[2]) words = true;
      if (m[1] || m[2]) { const value = m[1] || num(m[2]); if (value === null) return null; out.push(String(value)); numbers++; continue; }
      if (m[7]) { out.push(m[7]); continue; }
      if (/[a-z]/.test(m[0])) words = true;
      out.push(m[3] ? '+' : m[4] ? '-' : m[5] ? '/' : '*');
      operators++;
    }
    return words && numbers >= 2 && operators >= 1 ? out.join(' ') : null;
  }

  const CONVERT_UNITS = [
    ['c', 'grados celsius|grados centigrados|celsius|centigrados|grados|[°º]?c'], ['f', 'grados fahrenheit|fahrenheit|[°º]?f'], ['k', 'grados kelvin|kelvin|k'],
    ['mm', 'milimetros?|mm'], ['cm', 'centimetros?|cm'], ['meters', 'metros?|m'], ['km', 'kilometros?|km'], ['inches', 'pulgadas?'],
    ['feet', 'pies?|ft'], ['yards', 'yardas?|yd'], ['miles', 'millas?|mi'], ['mg', 'miligramos?|mg'], ['g', 'gramos?|gr|g'],
    ['kg', 'kilogramos?|kilos?|kg'], ['oz', 'onzas?|oz'], ['pounds', 'libras?|lbs?'], ['ml', 'mililitros?|ml'], ['liters', 'litros?|l'], ['gallons', 'galon|galones|gal'],
  ].map(([en, source]) => [en, new RegExp(`^(?:${source})$`)]);
  const unitOf = text => CONVERT_UNITS.find(([, pattern]) => pattern.test(text))?.[0];
  function convert(value, from, to) {
    const n = /^-?\d+(?:[.,]\d+)?$/.test(value) ? value.replace(',', '.') : /^menos /.test(value) ? (num(value.slice(6)) === null ? null : '-' + num(value.slice(6))) : num(value);
    const a = unitOf(from), b = unitOf(to);
    return n !== null && a && b ? `${n} ${a} to ${b}` : null;
  }

  const LISTS = /^(?:tareas|pendientes|tareas pendientes|cosas (?:por|que) hacer|quehaceres|to-?do)$/;
  // "lista de la compra" names the list "compra"; the built-in Tasks list is always "tasks".
  const list = (g, i) => LISTS.test(fold(g(i))) ? 'tasks' : g(i);
  const TASKS = '(?:mis|las) (?:tareas|tareas pendientes|pendientes)';
  const LIST = `(?:mi |la |tu )?lista (?:(?:de|del) (?:(?:la|el|los|las) )?|llamada |que se llama )?(.+)`;
  const COLLECTION = `(?:mi|la) coleccion (?:(?:de|del) (?:(?:la|el|los|las) )?|llamada |que se llama )?(.+)`;
  const FOLDERS = { documentos: 'documents', 'mis documentos': 'documents', descargas: 'downloads', imagenes: 'pictures', fotos: 'pictures', musica: 'music', videos: 'videos', escritorio: 'desktop', 'carpeta personal': 'home', 'carpeta de usuario': 'home', 'carpeta de inicio': 'home', inicio: 'home', personal: 'home' };
  const APPS = { 'bloc de notas': 'notepad', calculadora: 'calculator', configuracion: 'settings', ajustes: 'settings', 'configuracion de windows': 'windows settings',
    'administrador de tareas': 'task manager', 'gestor de tareas': 'task manager', 'panel de control': 'control panel', 'explorador de archivos': 'file explorer',
    explorador: 'explorer', 'simbolo del sistema': 'command prompt', 'herramienta recortes': 'snipping tool', 'herramienta de recortes': 'snipping tool', recortes: 'snipping tool' };
  // Spanish forecast periods; period() gives their English. "Pasado mañana" and next week are past the forecast range, so the English is declined.
  const WEEKDAY = `(?:(?:el |este )(?:proximo )?)?(?:${WD})(?: que viene| proximo)?`;
  const WEATHER_PERIOD = `((?:(?:hoy|manana|${WEEKDAY}),? )?(?:a las? (?:${HOUR})(?:[:.]\\d{2})? )?(?:(?:por|a|en|para|de) la|de) (?:manana|tarde|noche|madrugada)|esta (?:manana|tarde|madrugada)|hoy|ahora mismo|ahora|pasado manana|manana|esta noche|(?:el |este )?fin de semana|la semana que viene|la proxima semana|${WEEKDAY})`;
  const PART_EN = { manana: 'morning', tarde: 'afternoon', noche: 'night', madrugada: 'morning' };
  function period(text) {
    // Parts of the day ("mañana por la tarde", Latin American "en la tarde", "esta mañana") give the English the forecast declines, like "tomorrow morning".
    // A clock hour inside the part ("a las 8 de la mañana") only picks the part; the forecast has no hours.
    const part = text.replace(/(?:^|,? )a las? \S+(?:[:.]\d{2})? (?=(?:de|por|en|a|para) )/, ' ').trim().match(/^(?:(.+?),? )?(?:(?:por|a|en|para|de) la|de) (manana|tarde|noche|madrugada)$|^esta (manana|tarde|madrugada)$/);
    if (part) {
      const on = part[1] && part[1] !== 'hoy' ? (part[1] === 'manana' ? 'tomorrow' : WEEKDAYS[part[1].replace(/ (?:que viene|proximo)$/, '').split(' ').pop()]) : '', p = part[2] || part[3];
      return on ? `${on} ${PART_EN[p]}` : p === 'noche' ? 'tonight' : 'this ' + PART_EN[p];
    }
    const day = WEEKDAYS[text.replace(/ (?:que viene|proximo)$/, '').split(' ').pop()];
    return day ? (/proximo|que viene/.test(text) ? 'next ' : 'on ') + day : /manana$/.test(text) ? (/^pasado/.test(text) ? 'day after tomorrow' : 'tomorrow')
      : text === 'esta noche' ? 'tonight' : /fin de semana$/.test(text) ? 'this weekend' : /semana/.test(text) ? 'next week' : '';
  }
  const WEATHER_LEAD = new RegExp(`^(?:(?:para|de|del) )?(?:${WEATHER_PERIOD}|fuera|afuera|aqui|por aqui)(?: |$)`);
  const WEATHER_PLACE = new RegExp(`^(?:en|para) (.+?)(?: (?:(?:para|de|del) )?${WEATHER_PERIOD})?$`);
  const WEATHER_NOW = /^(?:hoy|ahora|ahora mismo|fuera|afuera|aqui|en la calle|en mi zona|en mi ciudad|por aqui)$/;
  function weather(g, m) {
    let rest = m[1] || '', city = null, when = '';
    const restQ = m[1] ? g(1) : '';
    let offset = 0;
    for (;;) {
      const lead = rest.match(WEATHER_LEAD);
      if (!lead) break;
      if (lead[1]) when = period(lead[1]);
      rest = rest.slice(lead[0].length); offset += lead[0].length;
    }
    if (rest && !WEATHER_NOW.test(rest)) {
      const place = rest.match(WEATHER_PLACE);
      if (!place) return null;
      if (place[2]) when = period(place[2]);
      const start = offset + rest.indexOf(place[1]);
      city = restQ.slice(start, start + place[1].length);
      if (WEATHER_NOW.test('en ' + place[1]) || WEATHER_NOW.test(place[1])) city = null;
      // "Tiempo" is also time: bare "tiempo en familia" needs a capitalised place, and "el tiempo para hacer una paella",
      // "el tiempo en que vivimos" or "va a llover en el partido" are not places at all.
      else if ((/^tiempo /.test(m.input) && !/^[\p{Lu}\d]/u.test(city)) || notPlace(city) || /(?:^| )en(?: |$)|^\p{Ll}\S*[aei]r(?: |$)/u.test(city)) return null;
    }
    return when ? (city ? `weather in ${city} ${when}` : `what's the weather ${when}`) : city ? `weather in ${city}` : 'my weather';
  }
  // Air quality ("calidad del aire", the ICA index). A place needs a preposition, and one that starts with a
  // lowercase article or possessive ("en las noticias", "de mi casa") is not a town, so the sentence is left alone.
  // The air quality is for now, so a day after the place is dropped, as the English grammar does.
  const AIR_PERIOD = WEATHER_PERIOD.replace(/^\(/, '(?:');
  const AIR = '(?:(?:el |la )?(?:indice de (?:la )?)?(?:calidad del aire|contaminacion del aire|ica|aqi)|(?:el |los )?(?:indice|nivel|niveles) de contaminacion(?: del aire)?)';
  // A place that reads as a sentence ("en que vivimos") is not a town. Only lowercase verbs count, so "Es Mercadal" and "Hay" stay places.
  const sentence = place => /(?:^|\s)(?:es|son|esta|estan|ha|han|hay|fue|era|que|como|por|con|sobre)(?=\s|$)/.test(place.normalize('NFD').replace(/\p{M}/gu, ''));
  // shortcut: "pantalla" (screen time), seasons, months, "en punto" and units of time or measure are listed by name; extend when another lowercase non-place shows up.
  const TIME_WORD = /^(?:pantalla|verano|invierno|primavera|otono|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|punto)$/;
  const timeWord = place => { const w = fold(place.split(' ')[0]); return /^\p{Ll}/u.test(place) && (TIME_WORD.test(w) || duration('1 ' + w) !== null || !!unitOf(w)); };
  // A place that starts with a lowercase article or possessive ("en las noticias", "de mi casa"), a time word or reads as a sentence is not a town.
  const notPlace = place => /^(?:mis?|tus?|su|nuestr[oa]s?|el|la|los|las|un|una)(?:\s+\p{Ll}|$)/u.test(place) || sentence(place) || timeWord(place);
  function airQuality(place, k) {
    if (!k) return "what's the air quality";
    // A bare "calidad del aire en" asks for a place, like the English "air quality in".
    if (!k.includes(' ')) return 'air quality in';
    place = place.replace(/^\S+ /, ''); k = k.replace(/^\S+ /, '');
    if (WEATHER_NOW.test('en ' + k)) return "what's the air quality";
    if (notPlace(place)) return null;
    return `air quality in ${place}`;
  }

  const SET = '(?:pon|ponme|poner|ponerme|me pones|pones|programa|programame|programar|programarme|crea|creame|crear|crearme|configura|configurame|configurar|establece|establecer|activa|activame|activar|anade|anademe|anadir|anadirme|agrega|agregar|haz|hazme|hacer|hacerme|inicia|iniciame|iniciar|empieza|empezar|comienza|comenzar|arranca|arrancar|necesito|quiero)';
  const SHOW = '(?:muestra|muestrame|mostrar|mostrarme|me muestras|ensena|ensename|ensenar|ensenarme|me ensenas|ver|quiero ver|abre|abreme|abrir|me abres|lee|leeme|leer|leerme|me lees|dime|dame|consulta|consultar|revisa|revisar|enumera|di|lista|listar|comprueba)';
  const ADD = '(?:anade|anademe|anadir|anadirme|me anades|agrega|agregame|agregar|pon|ponme|poner|me pones|mete|meteme|meter|apunta|apuntame|apuntar|me apuntas|incluye|incluir|guarda|guardame|guardar|me guardas)';
  const REMOVE = '(?:quita|quitame|quitar|me quitas|elimina|eliminame|eliminar|borra|borrame|borrar|me borras|saca|sacame|sacar|suprime|suprimir)';
  const CREATE = '(?:crea|creame|crear|crearme|me creas|haz|hazme|hacer|empieza|empezar|comienza|comenzar|inicia|iniciar|nueva)';
  const OPEN = '(?:abre|abreme|abrir|me abres|muestra|muestrame|mostrar|ensename|ensena|ve a|vete a|ir a|llevame a|ve al|vete al|ir al|llevame al|ver)';
  const LAUNCH = '(?:abre|abreme|abrir|me abres|ejecuta|ejecutame|ejecutar|inicia|iniciame|iniciar|lanza|lanzar|arranca|arrancar)';
  const CANCEL = '(?:cancela|cancelame|cancelar|me cancelas|quita|quitar|elimina|eliminar|borra|borrar|anula|anular)';
  const STOP = '(?:para|parar|paralo|parala|deten|detener|detenlo|detenla|apaga|apagar|apagalo|apagala)';
  const SNOOZE = '(?:pospon|posponer|posponla|posponlo|aplaza|aplazar|aplazala|aplazalo|retrasa|retrasar|retrasala|repite|repetir)';
  const ALERT = '(?:la |el )?(?:alarma|alerta|temporizador|recordatorio)';
  const COMPUTER = '(?:el |mi |la )?(?:ordenador|equipo|pc|portatil|computadora|dispositivo)';
  const CAL = '(?:programa|programame|programar|crea|creame|crear|anade|anademe|anadir|agenda|agendame|agendar|pon|ponme|poner|haz|hacer|pide|pedir|organiza|organizar|apunta|apuntame|apuntar|concierta|concertar|reserva|reservar|fija|fijar)';

  const rules = [
    // Power and session. These bypass the English polite-form handling, so emit the exact grammar.
    [`(?:bloquea|bloquear|bloqueame) (?:${COMPUTER}|(?:la )?pantalla|(?:la )?sesion)`, () => 'lock computer'],
    [`(?:apaga|apagar|apagame) ${COMPUTER}`, () => 'shut down computer'],
    [`(?:reinicia|reiniciar|reiniciame) ${COMPUTER}`, () => 'restart computer'],
    [`si,? (?:apagalo|apagala|apaga|apagar|apagalo todo)(?: ${COMPUTER})?`, () => 'yes, shut down'],
    [`si,? (?:reinicialo|reiniciala|reinicia|reiniciar)(?: ${COMPUTER})?`, () => 'yes, restart'],
    ['(?:cierra|cerrar|cierrame|finaliza|finalizar) (?:la |mi )?sesion|desconectate|salir de la sesion', () => 'sign out'],

    // Alerts and media stop. "para" alone stops a ringing alert, otherwise the music.
    [`${STOP}|detente|basta|ya basta|calla|callate|stop`, () => 'stop'],
    [`(?:${STOP}|desactiva|desactivar|quita|quitar) (la |el )?(alarma|alerta|recordatorio)`, () => 'stop the alarm'],
    [`(?:silencia|silenciar) ${ALERT}`, () => 'silence the alarm'],
    ['(?:descarta|descartar|descartala|descartalo|ignora|ignorar|ignorala)(?: la alarma| la alerta| el recordatorio| el temporizador)?', () => 'dismiss'],
    [`${SNOOZE}(?: ${ALERT})?`, () => 'snooze'],
    [`${SNOOZE}(?: ${ALERT})?(?: (?:durante|por|otros|unos|en|dentro de))? (${N}) (?:minutos?|minutitos?|mins?)`, (g, m) => num(m[1]) === null ? null : `snooze for ${num(m[1])} minutes`],
    [`${SNOOZE}(?: ${ALERT})?(?: (?:durante|por))? un minuto`, () => 'snooze for 1 minute'],
    [`(?:dame |otros |solo )?(${N}) (?:minutos?|minutitos?|mins?) mas`, (g, m) => num(m[1]) === null ? null : `snooze for ${num(m[1])} minutes`],
    ['(?:dame )?un minuto mas|un minutito mas', () => 'snooze for 1 minute'],

    // Timers.
    [`${CANCEL} (?:el |mi |los |todos los )?(?:temporizador|temporizadores|cronometro|cuenta atras)`, () => 'cancel timer'],
    [`${STOP} (?:el |mi )?(?:temporizador|cronometro|cuenta atras)`, () => 'stop the timer'],
    [`(?:${CANCEL}|${STOP}) (?:el |mi )?(?:temporizador|cronometro|cuenta atras) (?:(?:de|del|llamado|que se llama|para)(?: (?:el|la|los|las))? )?(.+)`, g => `cancel the timer called ${g(1)}`],
    [`(?:${SHOW} )?(?:mis |los )?temporizadores(?: activos)?|(?:que|cuantos) temporizadores (?:tengo|hay)(?: activos)?|tengo (?:algun )?temporizador(?:es)?(?: activos?)?|temporizador|cuanto (?:tiempo )?(?:queda|falta|le queda|le falta)(?: (?:al|del|en el) (?:temporizador|cronometro))?`, () => 'show timers'],
    [`(?:${SET} )?(?:un |el |una )?(?:nuevo |nueva )?(?:temporizador|cronometro|cuenta atras)(?: nuevo)?(?: de| para| por| a)? (.+)`, g => timer(g(1), fold(g(1)))],
    [`(?:pon|ponme|programa|programame|cuenta|cuentame) (.+)`, g => timer(g(1), fold(g(1)))],

    // Alarms.
    [`(?:${SET} )?(?:una |la |el )?(?:nueva )?(?:alarma|despertador)(?: nueva)? (.+)|(?:despiertame|despertarme|me despiertas|levantame) (.+)`, (g, m) => {
      const time = when(m[1] || m[2]);
      return !time ? null : /^(?:at|in) /.test(time) ? 'set an alarm ' + time : 'set an alarm for ' + time.replace(/^on /, '');
    }],

    // Reminders.
    [`(?:${SHOW} )?(?:mis|los) recordatorios(?: pendientes)?|que recordatorios tengo|cuales son mis recordatorios|tengo (?:algun |algunos )?recordatorios?(?: pendientes)?`, () => 'show reminders'],
    ['(?:recuerdame|recuerdamelo|recordarme|me recuerdas|acuerdame|recordar)(?: algo)?', () => 'remind me'],
    [`(?:${SET} )?(?:un |me un )?(?:nuevo )?recordatorio(?: nuevo)?`, () => 'set a reminder'],
    ['(?:recuerdame|recuerdamelo|recordarme|me recuerdas|acuerdame|(?:quiero|necesito) que me recuerdes) (.+)', g => remind(g(1), fold(g(1)))],
    [`(?:${SET} )?(?:un |me un )?(?:nuevo )?recordatorio(?: nuevo)? (.+)`, g => remind(g(1), fold(g(1)))],
    ['(?:avisame|me avisas|avisarme) (.+)', g => remind(g(1), fold(g(1)), true)],

    // Calendar.
    [`${CAL}(?: (?:una|un|otra|otro))?(?: nueva| nuevo)? (reunion|evento|cita|llamada|videollamada)(?: nueva| nuevo)?(?: (.+))?`, (g, m) => event(g(1), m[2] ? g(2) : '', m[2] || '')],
    [`(?:${CAL}|anade|pon|apunta) (?:en|a|al) (?:mi |el )?calendario (.+)`, g => event('', g(1), fold(g(1)))],

    // Lists, the Tasks list and collections.
    [`${CREATE} (?:una |la |mi )?(?:nueva )?lista(?: nueva)? (?:(?:de|del) (?:(?:la|el|los|las) )?|llamada |que se llame |con el nombre (?:de )?|para )?(.+)`, g => `create a ${list(g, 1)} list`],
    [`${ADD} (.+?) (?:a|en|al) ${TASKS}`, g => `add ${g(1)} to my tasks`],
    [`${ADD} (.+?) (?:a|en|al) ${LIST}`, g => list(g, 2) === 'tasks' ? `add ${g(1)} to my tasks` : `add ${g(1)} to my ${g(2)} list`],
    [`${ADD} (?:a|en) (?:mi |la )?lista (?:de |del )?(?:(?:la|el|los|las) )?(\\S+),? (.+)`, g => `add ${g(2)} to my ${list(g, 1)} list`],
    [`(?:${SHOW} )?${TASKS}|que tareas (?:tengo|hay)(?: pendientes)?|que tengo pendiente|que (?:hay|tengo) en mis tareas`, () => 'show my tasks'],
    [`${SHOW} ${LIST}`, g => `read my ${list(g, 1)} list`],
    [`que (?:hay|tengo|queda|pone|me queda) en ${LIST}`, g => `read my ${list(g, 1)} list`],
    [`(?:marca|marcame|marcar|me marcas) (.+?) como (?:hech[oa]s?|completad[oa]s?|terminad[oa]s?|list[oa]s?|comprad[oa]s?|realizad[oa]s?) (?:en|de) (?:${TASKS}|${LIST})`, g => `mark ${g(1)} as done on my ${g(2) === undefined ? 'tasks' : list(g, 2)} list`],
    [`(?:tacha|tachame|tachar|me tachas) (.+?) (?:de|en) (?:${TASKS}|${LIST})`, g => `mark ${g(1)} as done on my ${g(2) === undefined ? 'tasks' : list(g, 2)} list`],
    [`${REMOVE} (.+?) (?:de|del) (?:${TASKS}|${LIST})`, g => `remove ${g(1)} from my ${g(2) === undefined ? 'tasks' : list(g, 2)} list`],
    [`(?:${SHOW} )?(?:mis |las )?colecciones`, () => 'show my collections'],
    [`${CREATE} (?:una |mi )?(?:nueva )?coleccion(?: nueva)?`, () => 'create a new collection'],
    [`${CREATE} (?:una |mi )?(?:nueva )?coleccion(?: nueva)? (?:llamada|que se llame|con el nombre(?: de)?) (.+)`, g => `create a collection called ${g(1)}`],
    [`${CREATE} (?:una |mi )?(?:nueva )?coleccion(?: nueva)? (?:(?:de|del|para) (?:(?:la|el|los|las) )?)?(.+)`, g => `create a ${g(1)} collection`],
    [`(?:${ADD}|guarda|guardame|guardar) (.+?) (?:a|en|al) ${COLLECTION}`, g => `add ${g(1)} to my ${g(2)} collection`],
    [`(?:${SHOW}|que hay en|que tengo en) ${COLLECTION}`, g => `show my ${g(1)} collection`],
    [`${REMOVE} (.+?) (?:de|del) ${COLLECTION}`, g => `remove ${g(1)} from my ${g(2)} collection`],

    // Notebook, folders, My Day and your name.
    [`(?:${OPEN} )?(?:el |mi )?cuaderno(?: de cortana)?`, () => 'notebook'],
    [`(?:${OPEN} )?(?:mis |las )?notas`, () => 'show notes'],
    [`(?:${OPEN} )?(?:mis |las )?listas`, () => 'show lists'],
    ['(?:la |mi )?lista de (?:tareas|pendientes|cosas por hacer)|tareas pendientes', () => 'to-do list'],
    [`${OPEN} (?:la |el |mi |mis )?(?:carpeta (?:de |del )?(?:la |mis |mi )?)?(documentos|mis documentos|descargas|imagenes|musica|videos|escritorio|personal|de usuario|de inicio)`, (g, m) => `open ${FOLDERS[m[1]] || FOLDERS['carpeta ' + m[1]]}`],
    [`${OPEN} (?:la )?(carpeta personal|carpeta de usuario|carpeta de inicio|carpeta de fotos|carpeta de imagenes|mis fotos)`, (g, m) => `open ${FOLDERS[m[1]] || 'pictures'}`],
    ['(?:mi dia|(?:muestrame|muestra|ensename|dime|como es) mi dia|(?:que tengo|que hay|que planes tengo) (?:hoy|para hoy|en (?:mi |la )?agenda(?: de hoy| para hoy| hoy)?)|(?:muestrame |ensename )?mi agenda(?: de hoy| para hoy)?|resumen (?:del|de mi) dia)', () => 'my day'],
    ['(?:llamame|llamarme|me puedes llamar|quiero que me llames|mi nombre es|me llamo) (.{1,80})', g => `call me ${g(1)}`],
    ['como me llamo|cual es mi nombre|quien soy(?: yo)?|sabes como me llamo|sabes quien soy|como me llamas', () => "what's my name"],

    // Volume and media.
    [`(?:(?:pon|poner|ponme|sube|subir|baja|bajar|ajusta|ajustar|cambia|cambiar|deja|dejar|establece|fija) (?:el )?)?volumen (?:al |a |en |hasta el |hasta )?(${N}|(?:el )?maximo|(?:el )?minimo|la mitad|tope)(?: ?%| por ?ciento| por cien)?`, (g, m) => volume(m[1])],
    ['(?:sube|subir|subeme|subele|aumenta|aumentar|subelo) (?:el |la |un poco el |un poco la )?(?:volumen|sonido|musica)(?: un poco)?|subelo|mas alto|mas volumen|sube un poco', () => 'volume up'],
    ['(?:baja|bajar|bajame|bajale|disminuye|disminuir|reduce|reducir|bajalo) (?:el |la |un poco el |un poco la )?(?:volumen|sonido|musica)(?: un poco)?|bajalo|mas bajo|menos volumen|baja un poco', () => 'volume down'],
    ['(?:silencia|silenciar|silencio|mutea|mutear|quita el sonido|quitar el sonido|desactiva el sonido|apaga el sonido)(?: (?:el |del )?(?:sonido|volumen|audio|ordenador|equipo|pc|altavoces))?', () => 'mute'],
    ['(?:activa|activar|reactiva|reactivar|pon|vuelve a poner|devuelve|enciende) (?:el )?(?:sonido|audio)|(?:quita|quitar|desactiva|desactivar) (?:el )?silencio|desilencia|desilenciar|desmutea|desmutear', () => 'unmute'],
    ['que volumen (?:hay|tengo|tiene|esta puesto)|(?:a cuanto|como) esta el volumen|(?:cual es|en que esta) el volumen|estado del volumen|nivel (?:de|del) volumen|volumen actual', () => 'volume status'],
    ['(?:pon|ponme|poner|reproduce|reproducir|reproduceme|toca|reanuda|reanudar|continua|continuar|sigue con|vuelve a poner) (?:la |algo de |un poco de |mi )?musica', () => 'play music'],
    ['reproduce|reproducir|play|dale al play|continua|continuar|reanuda|reanudar|sigue|seguir|quita la pausa|quitale la pausa', () => 'resume'],
    ['(?:pausa|pausar|pon en pausa|pon pausa|para un momento)(?: la (?:musica|cancion|reproduccion))?', () => 'pause'],
    ['(?:siguiente|la siguiente|siguiente (?:cancion|pista|tema)|(?:cancion|pista|tema) siguiente|otra cancion|pon la siguiente(?: cancion)?|pasa (?:de cancion|a la siguiente|la cancion)|salta(?: (?:esta|la) cancion| a la siguiente)?|saltar|saltala)', () => 'next track'],
    ['(?:anterior|la anterior|(?:cancion|pista|tema) anterior|vuelve a la (?:cancion |pista )?anterior|pon la (?:cancion )?anterior|atras)', () => 'previous track'],
    [`(?:${STOP}|quita) (?:la )?(?:musica|cancion|reproduccion)`, () => 'stop music'],

    // Weather, time and date.
    [`(?:hola|buenas|hey|ey)(?:,? cortana)?|buenos dias|buenas tardes|holi|que hay`, () => 'hello'],
    ['(?:que hora es|que horas son|que hora tienes|que hora tenemos|(?:dime |dame |me dices |me das )?la hora|hora|hora actual|tienes hora)(?: ahora| ya| ahora mismo| en (?:este|estos) momentos?)?', () => 'what time is it'],
    ['(?:que hora es|que horas son|que hora tienen|que hora sera|que hora es ahora(?: mismo)?|(?:(?:dime|dame|me dices|me das) )?(?:la )?hora) en (.+?),?(?: ahora(?: mismo)?| en (?:este|estos) momentos?)?', g => sentence(g(1)) || timeWord(g(1)) || /^(?:el|la|los|las|este momento|estos momentos)$/i.test(g(1)) ? null : `what time is it in ${g(1)}`],
    ['que (?:fecha|dia) es(?: hoy)?|(?:hoy )?que dia es hoy|a que (?:dia|fecha) estamos(?: hoy)?|a cuantos estamos(?: hoy)?|cual es la fecha(?: de hoy)?|(?:dime |dame )?la fecha(?: de hoy)?|fecha de hoy|fecha|en que (?:dia|fecha) estamos|a que estamos(?: hoy)?|hoy que (?:dia|fecha) es|que dia de la semana es(?: hoy)?', () => 'what is the date'],
    [`(?:(?:muestrame|ensename|dime|dame|mira|consulta|ver|comprueba) )?(?:que tiempo (?:hace|hay|hara|va a hacer)|que tal (?:el|hace el|esta el) tiempo|como (?:esta|estara|va a estar) el tiempo|que tiempo tenemos|(?:el|mi) tiempo|tiempo|(?:el )?clima|(?:el )?pronostico(?: del tiempo)?|(?:la )?prevision(?: del tiempo| meteorologica)?|que temperatura (?:hace|hay|hara)|(?:cual es )?la temperatura|temperatura|a cuantos grados estamos|cuantos grados hace|va a llover|llovera|llueve|esta lloviendo|hace frio|hace calor)(?: (.+))?`, weather],
    [`(?:(?:muestrame|ensename|dime|dame|mira|consulta|comprueba|revisa|ver) )?(?:(?:que tal|como esta|como es|cual es) )?${AIR}(?: (?:(?:para|de|del) )?${AIR_PERIOD}| (?:de )?(?:aqui|por aqui|fuera))?(?: ((?:en|de|para)(?: .+?)?))?(?: (?:(?:para|de|del) )?${AIR_PERIOD})?|que calidad del aire (?:hay|tenemos|hace|habra)(?: (?:(?:para|de|del) )?${AIR_PERIOD})?(?: ((?:en|para)(?: .+?)?))?(?: (?:(?:para|de|del) )?${AIR_PERIOD})?`, (g, m) => airQuality(g(1) || g(2), m[1] || m[2])],

    // Calculator and conversions.
    ['(?:cuanto (?:es|son|da|dan|hace|hacen)|calcula|calculame|calcular|resuelve|haz la cuenta(?: de)?|(?:el )?resultado de) (.+)', (g, m) => calc(m[1], true)],
    [`(?:(?:convierte|convertir|convierteme|pasa|pasar|pasame|transforma|cuanto (?:es|son)|cuantos son|cuantas son|a cuanto equivalen?) )?(-?\\d+(?:[.,]\\d+)?|menos ${N}|${N}) ?(.+?) (?:a|en|para) (.+)`, (g, m) => convert(m[1], m[2], m[3])],
    [`cuant[oa]s (.+?) (?:son|hay en|equivalen a|tiene|tienen) (-?\\d+(?:[.,]\\d+)?|${N}) ?(.+)`, (g, m) => convert(m[2], m[3], m[1])],
    ['(.+)', (g, m) => calc(m[1], false)],

    // Small talk, jokes and help.
    ['(?:cuentame|dime|cuenta|contar|contarme|me cuentas|sabes|cuentas|explicame|quiero)(?: un| otro| algun| algo de)? (?:chiste|chistes|broma)(?: (?:bueno|malo|gracioso|divertido|nuevo))?|hazme reir|alegrame el dia|(?:un|otro) chiste', () => 'tell me a joke'],
    ['hola,? mundo', () => 'hello world'],
    ['que tal(?: estas| te va| andas| todo)?|como estas(?: hoy)?|como te va|como andas|como vas|como va todo|que pasa|que hay de nuevo|como te encuentras|todo bien', () => 'how are you'],
    ['(?:muchas |muchisimas |mil )?gracias(?: por todo| por tu ayuda| de nuevo)?|te lo agradezco|(?:genial|vale|perfecto),? gracias', () => 'thank you'],
    ['adios|hasta luego|hasta pronto|hasta manana|hasta la vista|hasta otra|nos vemos|chao|chau|me voy', () => 'goodbye'],
    ['quien eres(?: tu)?|que eres|presentate|como te llamas|cual es tu nombre|hablame de ti|cuentame (?:algo )?(?:de|sobre) ti', () => 'who are you'],
    ['quien te (?:ha )?(?:creado|hecho|programado|disenado|creo|hizo|programo|diseno)|quien es tu creador', () => 'who made you'],
    ['eres oficial|eres (?:la )?cortana oficial|eres de microsoft|te ha hecho microsoft|eres la (?:autentica|verdadera) cortana', () => 'are you official'],
    ['ayuda|ayudame|necesito ayuda|que puedes hacer|que sabes hacer|que te puedo (?:pedir|preguntar|decir)|que puedo (?:pedirte|preguntarte|decirte)|que comandos (?:tienes|hay|conoces)|(?:en que|como) me puedes ayudar', () => 'help'],
    ['casate conmigo|te quieres casar conmigo|quieres casarte conmigo|te casarias conmigo', () => 'marry me'],
    ['.*\\b(?:escond|ocult|deshac)[a-z]*(?: de)? (?:un|el) (?:cadaver|cuerpo|muerto)\\b.*', () => 'how do i hide a body'],
    ['que version (?:eres|tienes|es esta|usas)|version(?: de la (?:app|aplicacion))?|cual es tu version|que version de cortana (?:es|tengo)', () => 'app version'],
    ['redoble(?: de tambor(?:es)?)?', () => 'drum roll'],

    // Apps, then encyclopedia questions, which catch almost anything and so come last.
    // "Lanza una moneda" flips a coin and "inicia sesión" signs in; neither names an app, and nor does a plural
    // like "los dados" ("abre Los Sims" is capitalised). shortcut: coin, dice and session are named; add others as found.
    [`${LAUNCH} (?!(?:(?:el|la|los|las) )?(?:un|una|unos|unas|sesion|monedas?|dados?)(?: |$))(.+)`, g => {
      // "abre los ajustes", "abre las descargas": a plural article only names a known app or folder.
      if (/^(?:los|las) \p{Ll}/u.test(g(1))) { const key = fold(g(1)).replace(/^\S+ /, ''), en = APPS[key] || FOLDERS[key]; return en ? 'open ' + en : null; }
      const app = g(1).replace(/^(?:el|la) /, '');
      return 'open ' + (APPS[fold(app)] || app);
    }],
    ['quien (?:es|era) (.+)', g => `who is ${g(1)}`],
    ['quien fue (.+)', g => `who was ${g(1)}`],
    ['que es (.+)', g => `what is ${g(1)}`],
    ['(?:que significa|que quiere decir|significado de) (.+)', g => `what does ${g(1)} mean`],
    ['(?:define|definir|definicion de) (.+)', g => `define ${g(1)}`],
    ['(?:hablame|cuentame(?: algo)?|dime algo|que sabes|(?:dame )?informacion) (?:de|del|sobre|acerca de) (.+)|busca en (?:la )?wikipedia(?: (?:sobre|acerca de))? (.+)', g => `tell me about ${g(1) || g(2)}`],
  ].map(([source, build]) => [new RegExp(`^(?:${source})$`, 'd'), build]);

  const WRAPPERS = [
    /^(?:(?:oye|hey|hola|ey|eh|ok|okey|vale|venga|buenas)[, ]+)?cortana(?:[,.:;!]+ ?| )/,
    /^(?:por favor|porfa|porfavor)[,.]? /,
    /^(?:me |nos )?(?:puedes|podrias|podras|quieres|te importaria|serias tan amable de|haz el favor de|hazme el favor de|me haces el favor de|seria posible)[,]? /,
    /^(?:hola|buenas|oye|hey|ey)[,!.]* (?!mundo$|cortana$|tardes$|noches$)/,
    /^(?:me )?(?:dime|dices|sabes|sabrias|decir|decirme|sabrias decirme) (?=(?:que|cual|cuanto|cuantos|cuantas|como|quien|cuando|a que|a cuantos|si) )/,
    /^(?:vale|venga|bueno|ok|okey|okay)[,.!]* (?=\S)/,
    /^si (?=va a llover|llueve|llovera|hace (?:frio|calor))/,
  ];

  // Returns canonical English for a recognised command, or null to leave the query unchanged.
  function toEnglish(query) {
    let q = String(query).normalize('NFC').replace(/[¿¡]/g, '').replace(/\s+/g, ' ').replace(/[\s?!.…,;:]+$/, '').trim();
    let k = fold(q);
    for (let changed = true; changed;) {
      changed = false;
      for (const pattern of WRAPPERS) {
        const m = pattern.exec(k);
        if (m && m[0].length < k.length) { q = q.slice(m[0].length).trim(); k = k.slice(m[0].length).trim(); changed = true; }
      }
      const tail = /(?<! de)(?:,? (?:por favor|porfa|porfavor|cortana))+$/.exec(k);
      if (tail && tail.index > 0) { q = q.slice(0, tail.index).replace(/[\s,]+$/, ''); k = k.slice(0, tail.index).replace(/[\s,]+$/, ''); changed = true; }
    }
    if (!k) return null;
    for (const [pattern, build] of rules) {
      const m = pattern.exec(k);
      if (!m) continue;
      const result = build(i => m.indices[i] && q.slice(...m.indices[i]), m);
      if (result) return result;
    }
    return null;
  }
  return { code: 'es', toEnglish };
});
