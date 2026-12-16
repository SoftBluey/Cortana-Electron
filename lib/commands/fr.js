(function(root, factory) {
  const language = factory();
  if (typeof module === 'object' && module.exports) module.exports = language;
  else (root.CortanaCommandLanguages = root.CortanaCommandLanguages || {})[language.code] = language;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  // French (France) commands, with "vous" or "tu", typed with or without accents or spoken with numbers as words.
  // Matching runs on a folded copy of the query (lowercase, no accents, hyphens between letters as spaces) that
  // has exactly the original's length, so user content is sliced from the original with its own spelling and case.
  const fold = text => Array.from(text, c => c.length > 1 ? c : /[’‘ʼ´`]/.test(c) ? "'" : c.toLowerCase().normalize('NFD')[0])
    .join('').replace(/(?<=[a-z])-(?=[a-z])/g, ' ');
  const pair = o => ({ o, f: fold(o) });
  const cut = (p, start, end = p.f.length) => ({ o: p.o.slice(start, end), f: p.f.slice(start, end) });
  const trim = p => cut(p, p.f.length - p.f.trimStart().length, p.f.trimEnd().length);
  const stripStart = (p, re) => { const m = p.f.match(re); return m && m[0].length < p.f.length ? trim(cut(p, m[0].length)) : p; };
  const stripEnd = (p, re) => { const m = p.f.match(re); return m && m.index > 0 ? trim(cut(p, 0, m.index)) : p; };
  // Apostrophes are optional in typed and spoken input: "qu'est-ce", "quest ce", "qu est ce".
  const R = source => new RegExp('^(?:' + source.replace(/'/g, "['\\s]?") + ')$', 'd');
  function grab(p, re) {
    const m = re.exec(p.f);
    return m && { o: m.indices.map(range => range && p.o.slice(range[0], range[1])), f: m };
  }
  const article = text => text.replace(/^(?:le |la |les |l['’] ?|un |une |des |du |de la |de l['’] ?)/i, '');
  const pronoun = /^(?:tu|vous|je|j'|moi|toi|il|elle|on|nous|ils|elles|c'|ce|ca|cela|ceci|t'|m'|en|y|ton|ta|tes|votre|vos|mon|ma|mes|qu)(?:\b|$)|^la$/;

  // Numbers: digits or French words, including vingt et un, soixante-dix-sept, quatre-vingt-dix-sept, deux cents.
  const VALUES = { zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11,
    douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50,
    soixante: 60, septante: 70, huitante: 80, octante: 80, nonante: 90, cent: 100, cents: 100, mille: 1000 };
  const WORD = '(?:' + Object.keys(VALUES).sort((a, b) => b.length - a.length).join('|') + ')(?![a-z])';
  const NUM = `(?:\\d+(?:[.,]\\d+)?|${WORD}(?: (?:et )?${WORD})*)`;
  function num(text) {
    text = text.trim();
    if (/^\d+(?:[.,]\d+)?$/.test(text)) return Number(text.replace(',', '.'));
    const words = text.split(/[\s-]+/).filter(word => word !== 'et');
    let total = 0, current = 0;
    for (const [index, word] of words.entries()) {
      const value = VALUES[word];
      if (value === undefined || !words.length) return null;
      if (value === 1000) { total += (current || 1) * 1000; current = 0; }
      else if (value === 100) { if (current >= 100) return null; current = (current || 1) * 100; }
      else if (value === 20 && words[index - 1] === 'quatre' && current % 100 === 4) current += 76;
      else if (value < 10) { if (current % 10) return null; current += value; }
      else if (value < 20) { if (![0, 60, 80].includes(current % 100)) return null; current += value; }
      else { if (current % 100) return null; current += value; }
    }
    return words.length ? total + current : null;
  }
  const spaced = text => text.replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').replace(/\s+/g, ' ').trim();

  // Durations: "5 minutes", "1h30", "une heure et demie", "un quart d'heure", "deux minutes trente". Returns seconds.
  const UNIT = { h: 3600, heure: 3600, heures: 3600, hr: 3600, hrs: 3600, minute: 60, minutes: 60, min: 60, mins: 60, mn: 60,
    seconde: 1, secondes: 1, sec: 1, secs: 1, s: 1, jour: 86400, jours: 86400, j: 86400 };
  const unitPart = new RegExp(`^(?:et )?(${NUM}) (${Object.keys(UNIT).join('|')})(?: |$)`);
  function duration(text) {
    text = spaced(text);
    if (/^(?:une |1 )?demi heure$/.test(text)) return 1800;
    const quarter = text.match(/^(un|1|trois|3) quarts? d'? ?heure$/);
    if (quarter) return /^(?:un|1)$/.test(quarter[1]) ? 900 : 2700;
    let total = 0, last = null, m;
    while (text) {
      if ((m = text.match(unitPart))) {
        const amount = num(m[1]), unit = UNIT[m[2]];
        if (amount === null || (last && unit >= last)) return null;
        total += amount * unit; last = unit; text = text.slice(m[0].length);
      } else if (last >= 60 && (m = text.match(/^et (demie?|quart)$/))) {
        total += last * (m[1] === 'quart' ? 0.25 : 0.5); text = '';
      } else if (last >= 60 && last <= 3600 && (m = text.match(new RegExp(`^(?:et )?(${NUM})$`)))) {
        const amount = num(m[1]);
        if (amount === null || amount >= 60) return null;
        total += amount * last / 60; text = '';
      } else return null;
    }
    return Number.isInteger(total) && total > 0 ? total : null;
  }
  const durationText = seconds => seconds % 3600 === 0 ? `${seconds / 3600} hours` : seconds % 60 === 0 ? `${seconds / 60} minutes` : `${seconds} seconds`;

  // Clock: "15h30", "15:30", "7 h", "sept heures et demie", "midi", "quatre heures moins le quart".
  const clockPattern = new RegExp(`^(?:(midi|minuit)|(${NUM}) (?:h|heures?))(?: (?:(et demie?|et quart)|moins (?:(le quart)|(${NUM})(?: minutes?)?)|(?:et )?(${NUM})(?: minutes?)?))?(?: pile)?$`);
  function clock(text) {
    text = spaced(text);
    let m = text.match(/^(\d{1,2}) ?[:.] ?(\d{2})$/), hour, minute = 0;
    if (m) { hour = Number(m[1]); minute = Number(m[2]); }
    else {
      if (!(m = text.match(clockPattern))) return null;
      hour = m[1] ? (m[1] === 'midi' ? 12 : 0) : num(m[2]);
      if (m[3]) minute = /demi/.test(m[3]) ? 30 : 15;
      else if (m[4] || m[5]) {
        const before = m[4] ? 15 : num(m[5]);
        if (!(before >= 1 && before <= 30)) return null;
        hour = (hour + 23) % 24; minute = 60 - before;
      } else if (m[6]) minute = num(m[6]);
    }
    return Number.isInteger(hour) && Number.isInteger(minute) && hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 ? { hour, minute } : null;
  }
  const hhmm = ({ hour, minute }) => String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');

  const DAYS = { lundi: 'monday', mardi: 'tuesday', mercredi: 'wednesday', jeudi: 'thursday', vendredi: 'friday', samedi: 'saturday', dimanche: 'sunday' };
  const DAY = Object.keys(DAYS).join('|');
  const PART_HOUR = { matin: 9, mat: 9, 'apres midi': 15, aprem: 15, soir: 21, soiree: 21, nuit: 21 };
  const evening = part => part && !/^mat/.test(part);
  const night = part => /^(?:soir|soiree|nuit)$/.test(part);
  // A time phrase in canonical English that parseDateTime accepts, e.g. "tomorrow at 07:45", "in 90 minutes".
  function when(text) {
    text = spaced(text).replace(/^(?:pour|a|vers) (?=dans|d'ici)/, '');
    let m = text.match(/^(?:dans|d'? ?ici) (.+)$/);
    if (m) {
      const seconds = duration(m[1]);
      return seconds && (seconds % 86400 === 0 ? `in ${seconds / 86400} days` : seconds % 60 ? `in ${seconds} seconds` : `in ${seconds / 60} minutes`);
    }
    let day = null, part = null, here = false;
    if ((m = text.match(new RegExp(`(?:^| )(?:(?:pour|le|ce|des|a partir de) )?(aujourd'? ?hui|demain|${DAY})(?: (?:prochain|qui vient))?(?= |$)`)))) {
      day = m[1] === 'demain' ? 'tomorrow' : DAYS[m[1]] || 'today';
      text = (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).trim();
    }
    if ((m = text.match(/(?:^| )(?:(ce|cet|cette) |du |de l'? ?|dans l'? ?|dans la |de la |en |le |la |au )?(matin|mat|apres midi|aprem|soir|soiree|nuit)(?= |$)/))) {
      part = m[2]; here = !!m[1];
      text = (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).trim();
    }
    text = text.replace(/^(?:a|vers|pour|des|sur|de|aux alentours de|sur le coup de|sur les coups de) /, '').trim();
    const time = text ? clock(text) : null;
    if (text && !time) return null;
    if (!day && !part && !time) return null;
    if (time && evening(part) && time.hour < 12) time.hour += 12;
    if (!day && here) day = night(part) ? 'tonight' : 'today';
    if (day === 'today' && night(part)) day = 'tonight';
    if (!time) {
      if (!part || day === 'tonight') return day;
      return `${day ? day + ' ' : ''}at ${hhmm({ hour: PART_HOUR[part], minute: 0 })}`;
    }
    return `${day ? day + ' ' : ''}at ${hhmm(time)}`;
  }
  const withOn = time => new RegExp(`^(?:${Object.values(DAYS).join('|')})`).test(time) ? 'on ' + time : time;

  // Repeating reminders: "tous les jours à 8h", "en semaine à 7h30", "tous les lundis à 7h", "chaque soir".
  function recurrence(text) {
    text = spaced(text);
    const m = text.match(new RegExp(`^((?:tous )?les jours (?:de (?:la )?semaine|ouvres|ouvrables)|chaque jour (?:de (?:la )?semaine|ouvre|ouvrable)|tous les jours|chaque jour|quotidiennement|tous les (matins|soirs)|chaque (matin|soir)|en semaine|du lundi au vendredi|(?:tous )?les (${DAY})s?|chaque (${DAY}))(?: (.+))?$`));
    if (!m) return null;
    const part = (m[2] || m[3] || '').replace(/s$/, '');
    let time = m[6] ? when(m[6]) : `at ${part === 'soir' ? '21' : '09'}:00`;
    if (!time || !/^at \d\d:\d\d$/.test(time)) return null;
    if (part === 'soir' && Number(time.slice(3, 5)) < 12) time = `at ${Number(time.slice(3, 5)) + 12}${time.slice(5)}`;
    const weekday = m[4] || m[5];
    return `${weekday ? 'every ' + DAYS[weekday] : /semaine|ouvr|lundi au/.test(m[1]) ? 'on weekdays' : 'every day'} ${time}`;
  }

  // The reminder after "rappelle-moi": time first ("demain à 9h d'appeler la banque"), time last
  // ("d'appeler maman dans 20 minutes"), repeating ("de prendre mes cachets tous les jours à 8h") or no time.
  function reminder(p) {
    if (!p.f) return 'remind me';
    const whole = when(p.f);
    if (whole) return 'remind me ' + withOn(whole);
    // The longest time phrase wins: "à cinq heures de l'après-midi d'appeler Anna".
    let found = null;
    for (const m of p.f.matchAll(/ ?: | (?:de |d'|d |que |qu'|pour )/g)) {
      const left = p.f.slice(0, m.index), text = trim(cut(p, m.index + m[0].length)).o;
      const repeat = text && recurrence(left), time = text && !repeat && when(left);
      if (repeat) found = `remind me to ${text} ${repeat}`;
      else if (time) found = `remind me ${withOn(time)} to ${text}`;
    }
    if (found) return found;
    p = stripStart(p, /^(?:de |d'|d |qu'|qu |que |a |pour )/);
    for (const m of p.f.matchAll(/ /g)) {
      const text = p.o.slice(0, m.index).trim(), rest = p.f.slice(m.index + 1);
      const repeat = recurrence(rest);
      if (repeat) return `remind me to ${text} ${repeat}`;
      const time = when(rest);
      if (time) return `remind me ${withOn(time)} to ${text}`;
    }
    return 'remind me to ' + p.o;
  }

  // Calendar title and time: "Déjeuner avec Anna vendredi à 13h", "à propos du budget demain à 15h".
  function calendarEvent(p, type) {
    p = stripStart(p, /^(?:(?:a propos|au sujet) (?:de la |de l'? ?|du |des |de |d'? ?)|concernant (?:le |la |les |l'? ?)?|sur (?:le |la |les |l'? ?)?|(?:intitule|appele|nomme)e? |pour (?:le |la |les |l'? ?)?|: ?)/);
    let title = p.o, time = when(p.f);
    if (time) title = '';
    else for (const m of p.f.matchAll(/ /g)) {
      const found = when(p.f.slice(m.index + 1));
      if (found) { title = p.o.slice(0, m.index).trim(); time = found; break; }
    }
    if (!time) return title ? `schedule a meeting about ${title}` : null;
    if (/^(?:today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/.test(time)) time += time === 'tonight' ? ' at 21:00' : ' at 09:00';
    return `create an event ${title || type} ${time}`;
  }

  const TASKS = /^(?:taches?|to ?do(?: list)?|choses a faire|trucs a faire|a faire)$/;
  function listName(text) {
    const name = text.replace(/^(?:ma |la |mon |mes )?(?:liste(?: (?:de la |de l['’] ?|de |d['’] ?|des |du ))?)?/i, '').trim();
    return TASKS.test(fold(name)) ? 'tasks' : name;
  }
  const collectionName = text => text.replace(/^(?:ma |la |mes |mon )?collection(?: (?:de la |de l['’] ?|de |d['’] ?|des |du ))?/i, '').trim();
  const LIST = "((?:ma |la |mon )?liste .+|(?:ma |la |mes )(?:taches|to do list|todo list|choses a faire))";
  const COLLECTION = '((?:ma |la |mon )?collection .+)';
  const item = text => text.replace(/^(?:du |de la |de l['’] ?|des |le |la |les |l['’] ?)/i, '');

  const FOLDERS = { documents: 'documents', telechargements: 'downloads', images: 'pictures', photos: 'pictures', musique: 'music', videos: 'videos', bureau: 'desktop' };
  const APPS = { 'bloc notes': 'notepad', calculatrice: 'calculator', parametres: 'settings', reglages: 'settings', 'parametres windows': 'settings',
    'gestionnaire des taches': 'task manager', 'gestionnaire de taches': 'task manager', 'explorateur de fichiers': 'file explorer',
    explorateur: 'explorer', 'invite de commandes': 'command prompt', 'panneau de configuration': 'control panel', 'outil capture': 'snipping tool' };
  const UNITS = { km: 'km', kilometre: 'km', kilometres: 'km', m: 'meters', metre: 'meters', metres: 'meters', cm: 'cm', centimetre: 'cm', centimetres: 'cm',
    mm: 'mm', millimetre: 'mm', millimetres: 'mm', pouce: 'inches', pouces: 'inches', pied: 'feet', pieds: 'feet', yard: 'yards', yards: 'yards',
    mile: 'miles', miles: 'miles', mg: 'mg', milligramme: 'mg', milligrammes: 'mg', g: 'g', gramme: 'g', grammes: 'g', kg: 'kg', kilo: 'kg', kilos: 'kg',
    kilogramme: 'kg', kilogrammes: 'kg', once: 'oz', onces: 'oz', oz: 'oz', livre: 'pounds', livres: 'pounds', lb: 'pounds', lbs: 'pounds',
    ml: 'ml', millilitre: 'ml', millilitres: 'ml', l: 'liters', litre: 'liters', litres: 'liters', gallon: 'gallons', gallons: 'gallons', gal: 'gallons' };
  const UNIT_NAMES = Object.keys(UNITS).sort((a, b) => b.length - a.length).join('|');
  const TEMPERATURE = '(?:(?:en )?degres? |° ?)?(celsius|fahrenheit|kelvin|c|f|k)';
  const DECIMAL = `((?:-|moins )?${NUM})`;
  const decimal = text => { const sign = /^(?:-|moins )/.test(text) ? '-' : '', value = num(text.replace(/^(?:-|moins )/, '')); return value === null ? null : sign + value; };

  // Arithmetic with French operators and numbers, e.g. "combien font vingt et un plus cinq" or "2,5 multiplié par 4".
  function calculation(original) {
    const text = original.replace(/^(?:combien (?:font|fait|ca fait|egale?)|ca fait combien|calcule|c'? ?est combien|quel est le resultat de|resultat de) /, '');
    // English already reads plain symbols the same way; only French words or a decimal comma need rewriting.
    if (/^[\d\s.,+\-*/()]+$/.test(text)) return text === original && !/\d,\d/.test(text) ? null : text.replace(/(\d),(\d)/g, '$1.$2');
    if (text.length > 200) return null;
    const ops = { plus: '+', moins: '-', fois: '*', sur: '/', x: '*', '×': '*', '*': '*', 'multiplie par': '*', 'divise par': '/', '÷': '/', '/': '/', '+': '+', '-': '-' };
    const tokens = [];
    const token = new RegExp(`^\\s*(?:(\\d+(?:,\\d+)?(?:\\.\\d+)?)|(multiplie par|divise par|plus|moins|fois|sur|x(?![a-z])|[×*÷/+()-])|(${WORD}(?: (?:et )?${WORD})*))`);
    let rest = text, m;
    while (rest.trim()) {
      if (!(m = rest.match(token))) return null;
      if (m[1]) tokens.push(m[1].replace(',', '.'));
      else if (m[2]) tokens.push(ops[m[2]] || m[2]);
      else { const value = num(m[3]); if (value === null) return null; tokens.push(String(value)); }
      rest = rest.slice(m[0].length);
    }
    const expression = tokens.join(' ');
    return /^[(\s]*-?[\s(]*\d+(?:\.\d+)?(?:[\s)]*[+\-*/][\s(]*-?\s*\d+(?:\.\d+)?)+[\s)]*$/.test(expression) ? expression : null;
  }

  const VERBS = [
    ['rappelle moi de', "fais moi penser a|faites moi penser a|me faire penser a|fais moi penser|faites moi penser"],
    ['rappelle moi', "(?:n'? ?)?oubliez? pas de me rappeler|rappelle moi|rappelez moi|me rappeler|me rappelles|me rappelle|me rappeliez"],
    ['reveille moi', 'reveille moi|reveillez moi|me reveiller|me reveilles'],
    ['dis moi', 'dis moi|dites moi|me dire'],
    ['raconte moi', 'raconte moi|racontez moi|me raconter|raconte|racontez|raconter'],
    ['parle moi', 'parle moi|parlez moi|me parler'],
    ['appelle moi', "appelle moi|appelez moi|m'? ?appeler"],
    ['donne moi', 'donne moi|donnez moi|me donner'],
    ['fais moi rire', 'fais moi rire|faites moi rire|me faire rire'],
    ['deconnecte moi', 'deconnecte moi|deconnectez moi|me deconnecter|deconnecte|deconnectez|deconnecter'],
    ['epouse moi', "epouse moi|epousez moi|m'? ?epouser"],
    ['aide moi', "aide moi|aidez moi|m'? ?aider"],
    ['affiche', 'affiche moi|affichez moi|m\'? ?afficher|affiche|affichez|afficher|montre moi|montrez moi|me montrer|montre|montrez|montrer|fais voir|faites voir|fais moi voir|faites moi voir'],
    ['lis', 'lis moi|lisez moi|me lire|lis|lisez|lire'],
    ['ouvre', "ouvre moi|ouvrez moi|m'? ?ouvrir|ouvre|ouvrez|ouvrir"],
    ['lance', 'lance moi|lancez moi|me lancer|lance|lancez|lancer'],
    ['demarre', 'demarre|demarrez|demarrer'],
    ['execute', 'execute|executez|executer'],
    ['mets', 'mets moi|mettez moi|me mettre|mets|mettez|mettre|met'],
    ['regle', 'regle moi|reglez moi|me regler|regle|reglez|regler'],
    ['programme', 'programme moi|programmez moi|me programmer|programme|programmez|programmer'],
    ['cree', 'cree moi|creez moi|me creer|cree|creez|creer'],
    ['fais', 'fais|faites|faire'],
    ['ajoute', 'ajoute moi|ajoutez moi|ajoute|ajoutez|ajouter|rajoute|rajoutez|rajouter|note|notez|noter|inscris|inscrivez|inscrire'],
    ['supprime', 'supprime|supprimez|supprimer|efface|effacez|effacer'],
    ['retire', 'retire|retirez|retirer|enleve|enlevez|enlever|ote|otez|oter'],
    ['coche', 'coche|cochez|cocher|raye|rayez|rayer|barre|barrez|barrer|valide|validez|valider'],
    ['marque', 'marque|marquez|marquer'],
    ['annule', 'annule|annulez|annuler'],
    ['arrete', 'arrete|arretez|arreter|stoppe|stoppez|stopper'],
    ['eteins', 'eteins|eteignez|eteindre|eteint'],
    ['redemarre', 'redemarre|redemarrez|redemarrer'],
    ['verrouille', 'verrouille|verrouillez|verrouiller|bloque|bloquez|bloquer'],
    ['joue', 'joue moi|jouez moi|me jouer|joue|jouez|jouer|ecoute|ecoutez|ecouter|remets de la|remettez de la'],
    ['monte', 'monte|montez|monter|augmente|augmentez|augmenter|remonte|remontez|remonter'],
    ['baisse', 'baisse|baissez|baisser|diminue|diminuez|diminuer|reduis|reduisez|reduire'],
    ['coupe', 'coupe|coupez|couper'],
    ['remets', 'remets|remettez|remettre|reactive|reactivez|reactiver|retablis|retablissez|retablir'],
    ['convertis', 'convertis|convertissez|convertir|converti'],
    ['calcule', 'calcule|calculez|calculer'],
    ['planifie', 'planifie|planifiez|planifier|organise|organisez|organiser|prevois|prevoyez|prevoir|fixe|fixez|fixer|cale|calez|caler|prends|prenez|prendre'],
    ['enregistre', 'enregistre|enregistrez|enregistrer|sauvegarde|sauvegardez|sauvegarder|garde|gardez|garder|range|rangez|ranger'],
    ['passe', 'passe|passez|passer'],
    ['reprends', 'reprends|reprenez|reprendre|reprend'],
    ['active', 'active|activez|activer'],
    ['desactive', 'desactive|desactivez|desactiver'],
    ['definis', 'definis|definissez|definir'],
  ].map(([verb, forms]) => [verb, new RegExp(`^(?:${forms})(?= |$)`)]);

  const DAYWORDS = `demain (?:matin|soir|apres midi)|demain|ce soir|cette nuit|(?:ce |le |du )?week ?end|cette semaine|la semaine prochaine|apres demain|(?:ce |le )?(?:${DAY})`;
  const NOW = "aujourd'hui|maintenant|dehors|ici|en ce moment|actuellement|ce matin|cet apres midi|chez moi|pres de chez moi|dans le coin";
  // The English forecast period for a day word. Parts of days, ranges and later days stay in English so the forecast declines them.
  const PERIODS = { demain: 'tomorrow', 'ce soir': 'tonight', 'cette nuit': 'tonight', 'cette semaine': 'this week', 'la semaine prochaine': 'next week',
    'apres demain': 'the day after tomorrow', 'demain matin': 'tomorrow morning', 'demain soir': 'tomorrow night', 'demain apres midi': 'tomorrow afternoon' };
  function forecastPeriod(f) {
    if (!f) return '';
    const day = f.match(new RegExp(`(?:^| )(${DAY})$`));
    return day ? 'on ' + DAYS[day[1]] : /week ?end$/.test(f) ? 'this weekend' : PERIODS[f] || '';
  }
  const AIR = "(?:la |ma |notre )?(?:(?:l'|l )?indice (?:de (?:la )?)?)?qualite de l'air|(?:le |l'|mon )?(?:indice|niveau|taux) de pollution(?: de l'air)?|(?:la )?pollution (?:de l'air|atmospherique)|(?:l')?(?:aqi|iqa)";
  // "en ville", "dans les journaux", "pollution de l'air en hausse" or "il fait froid au bureau" name no town.
  // shortcut: a fixed word list for lowercase places after a preposition; extend it when another everyday word shows up as a place.
  const NOT_PLACE = /^(?:mon|ma|mes|ton|ta|tes|son|sa|ses|votre|vos|notre|nos|leur|leurs|ce|cet|cette|ces|un|une|des|du|de|d'|et|ou|est|sont|a|au|aux|en|dans|sur|pour|par|avec|sans|selon|chez|qui|que|ville|hausse|baisse|interieure?|exterieure?|maison|bureau|travail|ecole|voiture|general|moyenne|bonne|mauvaise|polluee?|sante|mondiale?|soleil|sol|ombre)(?: |$)/;
  // A proper name: "Lyon", "le Var", "l'Est", but not "OMS", ": définition" or "l'eau".
  const named = text => /^\p{Lu}(?!\p{Lu})/u.test(article(text));
  // "la température du Soleil" or "il fait chaud sur Mars" is a science question, not weather.
  // shortcut: planets, the Sun, Moon and Earth and the big seas only; people's names ("la température de Léa") still read as towns.
  const NOT_TOWN = /^(?:soleil|terre|lune|mercure|venus|mars|jupiter|saturne|uranus|neptune|pluton|mer|ocean|mediterranee|atlantique|pacifique)(?: |$)/;
  // "la Terre" or "le soleil" is no town, but a capitalised or hyphenated name is (Terre-Neuve, Mars-la-Tour, Mer).
  const notTown = place => NOT_TOWN.test(fold(article(place))) && !/-/.test(place) && (/^(?:le|la|les|l['’])/.test(place) || /^\p{Ll}/u.test(place));

  // Each rule: [pattern on the folded text, canonical English from the original (o) and folded (f) captures].
  const rules = [
    // Power and session. These must be exact: the English grammar takes them without unwrapping.
    [R("verrouille(?: (?:l'|le |la |mon |ma |cet |cette |ce )?(?:ordinateur|ordi|pc|ecran|session|appareil|poste))?"), () => 'lock computer'],
    [R("(?:eteins|arrete) (?:l'|le |mon |ma |cet |ce )?(?:ordinateur|ordi|pc|appareil|machine|poste)"), () => 'shut down computer'],
    [R("oui,? (?:eteins|arrete|eteindre|arreter|vas y eteins|tu peux eteindre|extinction)(?: le| l'ordinateur| l'ordi| le pc| tout)?"), () => 'yes, shut down'],
    [R("(?:redemarre|relance) (?:l'|le |mon |ma |cet |ce )?(?:ordinateur|ordi|pc|appareil|machine|poste)"), () => 'restart computer'],
    [R("oui,? (?:redemarre|redemarrer|vas y redemarre|tu peux redemarrer)(?: le| l'ordinateur| l'ordi| le pc)?"), () => 'yes, restart'],
    [R("deconnecte moi(?: de (?:windows|ma session|la session))?|deconnexion|(?:ferme|fermer) (?:ma|la) session|se deconnecter"), () => 'sign out'],

    // Ringing alarms and timers.
    [R("(?:arrete|stop|coupe|eteins|desactive|fais taire) (?:l'alarme|l'alerte|le reveil|le rappel|cette alarme|ce reveil|l'alarme qui sonne)"), () => 'stop the alarm'],
    [R("(?:arrete|stop|coupe|eteins|fais taire) (?:la|cette) sonnerie"), () => 'turn off the ringing'],
    [R("(?:arrete|stop|coupe|eteins) (?:la|le|ca|cela)|arrete toi|arrete(?:z)? de sonner|tais toi|taisez vous|chut|silence"), () => 'stop it'],
    [R("ignore|ignorer|rejette|rejeter|ignore l'alarme|ignore l'alerte|ferme l'alerte|ferme l'alarme"), () => 'dismiss'],
    [R(`(?:(?:repete|repeter|reporte|reporter|repousse|repousser|decale|decaler|snooze|snoozer|rappelle moi plus tard)(?: (?:l'alarme|l'alerte|le rappel|le minuteur|le reveil|la sonnerie|ca|la|le))?(?: (?:de|dans|pour|a))?|dans) (${NUM}) ?(?:minutes?|mins?|mn)`), c => `snooze for ${num(c.f[1])} minutes`],
    [R("repete|repeter|repetition|reporte|reporter|repousse|repousser|snooze|snoozer|rappelle moi plus tard|rappel differe|mode snooze|(?:repete|reporte|repousse) (?:l'alarme|l'alerte|le rappel|le reveil)"), () => 'snooze'],
    [R("(?:(?:donne|laisse|accorde) moi (?:dormir )?|je veux )?(?:(?:encore|juste) (.+?)(?: de plus)?|(.+?) de plus)"), c => {
      const seconds = duration(c.f[1] || c.f[2]);
      return seconds && seconds % 60 === 0 ? `give me ${seconds / 60} more minutes` : null;
    }],

    // Timers.
    [R("(annule|arrete|stop|supprime|eteins|coupe)(?: (?:le|mon|ce))? (?:minuteur|timer|compte a rebours|minuterie)(?: (?:(?:appele|nomme|intitule)e?|pour|des|du|de) (?:les |le |la |l')?(.+)| (.+))?"),
      c => c.o[2] || c.o[3] ? `cancel the timer called ${c.o[2] || c.o[3]}` : /annule|supprime/.test(c.f[1]) ? 'cancel the timer' : 'stop the timer'],
    [R("(?:(?:mets|lance|demarre|regle|programme|cree|active|fais|commence|enclenche|donne moi) )?(?:un |une |le |mon |ma )?(?:minuteur|timer|compte a rebours|minuterie|chrono|chronometre)(?: (?:de|pour|sur|a|d'))? ?(.+)"), c => {
      const rest = trim({ o: c.o[1], f: c.f[1] });
      const label = rest.f.match(/ (?:(?:appele|nomme|intitule|baptise)e? |pour (?:les |le |la |l'? ?)?)/);
      const seconds = duration(label ? rest.f.slice(0, label.index) : rest.f);
      const name = label && rest.o.slice(label.index + label[0].length).trim();
      return seconds && seconds < 86400 ? `set a timer for ${durationText(seconds)}${name ? ' named ' + name : ''}` : null;
    }],
    [R("(?:(?:affiche|lis|ouvre|donne moi) )?(?:mes|les) (?:minuteurs|timers)(?: en cours| actifs)?|mes minuteurs|quels? (?:sont (?:mes|les) )?minuteurs?(?: ai je| est ce que j'ai| j'ai| sont en cours| en cours| sont actifs| tournent)?|(?:est ce que j'ai|ai je) des minuteurs(?: en cours)?|(?:combien de temps|combien) (?:reste t il|il reste|me reste t il|reste il|il me reste)(?: (?:sur|au|dans) (?:le |mon )?minuteur)?|il (?:me )?reste combien(?: de temps)?(?: (?:sur|au) (?:le |mon )?minuteur)?|(?:le )?temps restant|ou en est (?:le|mon) minuteur"), () => 'show timers'],

    // Alarms.
    [R("((?:mets|regle|programme|cree|active|ajoute|fixe|lance|definis) )?(?:une |un |l'|le |mon |ma )?(?:alarme|reveil|sonnerie) (.+)|reveille moi (.+)"), c => {
      if (!c.f[1] && c.f[2] && !/^(?:(?:a|pour|vers|dans|sur|de|demain|aujourd|ce|cette|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(?![a-z])|\d)/.test(c.f[2])) return null;
      const rest = (c.f[2] || c.f[3]).replace(/^(?:pour|sur|de|a) (?=demain|aujourd|ce|cette|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|dans)/, '');
      const time = when(rest);
      if (!c.f[1] && c.f[2] && !time) return null;
      return 'set an alarm for ' + (time || spaced(rest).replace(/^(?:a|pour|vers) /, ''));
    }],

    // Reminders.
    [R("(?:(?:affiche|lis|ouvre|donne moi|liste) )?(?:tous )?(?:mes|les) rappels(?: a venir| en cours| prevus)?|quels sont (?:mes|les) rappels|quels rappels (?:ai je|j'ai|est ce que j'ai)|(?:ai je|est ce que j'ai|j'ai) des rappels"), () => 'show reminders'],
    [R("(?:(?:cree|mets|ajoute|programme|regle|definis|fais|enregistre) (?:moi )?(?:un |le )?(?:nouveau )?rappel|nouveau rappel|un rappel)(?: (?:pour|de|d'|qui dit|:))?(?: (.*))?|rappelle moi(?: de)?(?: (.*))?"),
      (c, p) => {
        const index = c.f.indices[1] || c.f.indices[2];
        return reminder(index ? trim(cut(p, index[0], index[1])) : { o: '', f: '' });
      }],

    // Calendar.
    [R("(?:planifie|programme|cree|ajoute|mets|note|organise) (?:moi )?(?:un |une |l')?(?:nouvel |nouveau |nouvelle )?(reunion|evenement|rendez vous|rdv|appel|rencontre|entretien|seance)(?: (?:dans|a) (?:mon|le) (?:agenda|calendrier))?(?: (.+))?"),
      (c, p) => c.f.indices[2] ? calendarEvent(trim(cut(p, c.f.indices[2][0], c.f.indices[2][1])), c.o[1]) : null],
    [R("(?:ajoute|mets) (.+?) (?:a|dans|sur) (?:mon |l'|le )(?:agenda|calendrier)(?: (.+))?"), c => pronoun.test(c.f[1]) ? null : calendarEvent(pair(c.o[1] + (c.o[2] ? ' ' + c.o[2] : '')), '')],

    // Lists and tasks.
    [R(`(?:cree|fais|commence|demarre|ajoute|nouvelle) (?:une |ma |la )?(?:nouvelle )?liste(?: (?:appelee|nommee|intitulee) (.+)| (?:de la |de l'|de |d'|des |du |pour (?:les |le |la |l')?)?(.+))`), c => `create a ${listName(c.o[1] || c.o[2])} list`],
    [R(`(?:ajoute|mets) (.+) (?:a|sur|dans|en|au) ${LIST}`), c => `add ${item(c.o[1])} to my ${listName(c.o[2])} list`],
    [R(`(?:coche|marque|termine) (.+?)(?: comme (?:fait|faite|faits|faites|termine|terminee|termines|terminees|fini|finie|finis|finies|accompli|complete|completee))? (?:sur|dans|de|en) ${LIST}`), c => `mark ${item(c.o[1])} as done on my ${listName(c.o[2])} list`],
    [R(`(?:retire|supprime) (.+) (?:de|des|du) ${LIST}`), c => `remove ${item(c.o[1])} from my ${listName(c.o[2])} list`],
    [R(`(?:lis|affiche|ouvre|donne moi|consulte) ${LIST}|(?:qu'est ce qu'il y a|qu'y a t il|qu'il y a t il|que contient|quoi|c'est quoi|il y a quoi) (?:sur |dans |a )?${LIST}`), c => `read my ${listName(c.o[1] || c.o[2])} list`],
    [R("(?:qu'est ce que j'ai a faire|j'ai quoi a faire|qu'ai je a faire)(?: aujourd'hui)?|quelles sont (?:mes|les) taches"), () => 'show my tasks'],
    [R("ajoute (?:une )?(?:nouvelle )?tache :? ?(.+)"), c => `add ${c.o[1]} to my tasks`],

    // Collections.
    [R("(?:(?:affiche|ouvre|donne moi) )?(?:mes|les) collections"), () => 'show my collections'],
    [R("(?:cree|fais|commence|demarre|ajoute|nouvelle) (?:une |ma )?(?:nouvelle )?collection(?: (?:appelee|nommee|intitulee) (.+)| (?:de la |de l'|de |d'|des |du )?(.+))?"),
      c => c.o[1] || c.o[2] ? `create a collection called ${c.o[1] || c.o[2]}` : 'create a new collection'],
    [R(`(?:ajoute|enregistre|mets) (.+) (?:a|dans|sur|en) ${COLLECTION}`), c => `add ${c.o[1]} to my ${collectionName(c.o[2])} collection`],
    [R(`(?:retire|supprime) (.+) de ${COLLECTION}`), c => `remove ${c.o[1]} from my ${collectionName(c.o[2])} collection`],
    [R(`(?:affiche|lis|ouvre|donne moi|consulte) ${COLLECTION}|(?:qu'est ce qu'il y a|qu'y a t il|que contient|il y a quoi) (?:dans |sur )?${COLLECTION}`), c => {
      const name = collectionName(c.o[1] || c.o[2]);
      return name ? `show my ${name} collection` : null;
    }],

    // Notebook and folders.
    [R("(?:(?:ouvre|affiche) )?(?:le |mon )?carnet(?: de notes)?"), () => 'open notebook'],
    [R("(?:ouvre|affiche) (?:mes|les) notes"), () => 'show notes'],
    [R("(?:ouvre|affiche) (?:mes|les) listes"), () => 'show lists'],
    [R("(?:ma |la )?liste (?:de |des )?taches|(?:ma |la )?(?:to do list|todo list)"), () => 'to-do list'],
    [R("(ouvre|affiche)(?: (?:le|mon))?(?: dossier)? (?:mes |les |la |le |ma |mon )?(documents|telechargements|images|photos|musique|videos|bureau|dossier personnel|repertoire personnel|dossier utilisateur)"),
      c => (c.f[1] === 'affiche' && c.f[2] === 'bureau' ? 'show ' : 'open ') + (FOLDERS[c.f[2]] || 'home')],

    // My day, name, date, time and weather.
    [R("(?:(?:affiche|ouvre|donne moi) )?ma journee|qu'est ce que j'ai (?:de prevu |au programme )?aujourd'hui|qu'est ce qui est prevu aujourd'hui|(?:quel est |c'est quoi )?mon programme(?: du jour| d'aujourd'hui| aujourd'hui)?|qu'est ce qui m'attend(?: aujourd'hui)?|qu'y a t il (?:a|dans|sur) mon (?:agenda|programme)(?: aujourd'hui)?|(?:mon )?(?:resume|bilan) (?:du jour|quotidien)|qu'est ce qu'il y a (?:a|dans|sur) mon (?:agenda|programme)(?: aujourd'hui)?"), () => 'my day'],
    [R("(?:appelle moi|je m'appelle|mon (?:nom|prenom) (?:est|c'est)) (.{1,80})"), c => /^(?:un |une |le |la |les |demain|plus tard|ce soir|dans |quand |si |a |au |pour )/.test(c.f[1]) ? null : `call me ${c.o[1]}`],
    [R("(?:quel est|c'est quoi) mon (?:nom|prenom)|comment (?:je m'appelle|est ce que je m'appelle|m'appelle je)|(?:tu sais|vous savez|sais tu|savez vous) comment je m'appelle|(?:tu connais|vous connaissez|connais tu|connaissez vous) mon (?:nom|prenom)|qui suis je|je suis qui"), () => "what's my name"],
    [R("quelle est la date(?: d'aujourd'hui| du jour| aujourd'hui)?|quelle date (?:sommes nous|on est|est on|est ce|nous sommes|on est aujourd'hui)(?: aujourd'hui)?|(?:aujourd'hui )?(?:on est|nous sommes|c'est) quel jour(?: aujourd'hui)?|quel jour (?:sommes nous|on est|est on|est ce|c'est|nous sommes|est il)(?: aujourd'hui)?|(?:on est|nous sommes) le combien(?: aujourd'hui)?|(?:on est|nous sommes|c'est) quelle date(?: aujourd'hui)?|(?:donne moi |c'est quoi )?(?:la )?date(?: d'aujourd'hui| du jour| aujourd'hui)?|(?:la )?date et l'heure"), () => 'what is the date'],
    [R("(?:quelle heure (?:est il|il est|c'est|est ce|qu'il est)|(?:il est|c'est) quelle heure|(?:tu as|vous avez|t'as|as tu|avez vous|tu aurais|vous auriez|aurais tu|auriez vous) l'heure|(?:donne moi )?l'heure(?: actuelle| exacte)?|(?:quelle est )?l'heure actuelle|heure actuelle)(?: (?:maintenant|actuellement|en ce moment|exactement|la))?(?: (?:a|au|aux|en) (.+?))?(?: (?:maintenant|actuellement|en ce moment|la bas))?"),
      c => c.o[1] ? `what time is it in ${c.o[1]}` : 'what time is it'],
    [R(`(?:(?:affiche|donne moi|lis) )?(quel temps (?:fait il|il fait|est ce qu'il fait|va t il faire|fera t il|il va faire|il fera|fait il dehors)|quelle (?:est la |sera la )?meteo|c'est quoi la meteo|(?:la |ma )?meteo(?: locale| actuelle| du jour)?|(?:les |mes )?previsions(?: meteo)?|quelle (?:est la )?temperature(?: fait il| il fait| est il| exterieure)?|(?:la )?temperature(?: actuelle| exterieure)?|il fait (?:combien|quelle temperature|quel temps)|(?:est ce qu'il va|va t il|il va) (?:pleuvoir|neiger|faire (?:beau|chaud|froid|mauvais))|(?:est ce qu'il|il) (?:pleut|neige)|pleut il|neige t il|(?:est ce qu'il fait|fait il|il fait) (?:beau|chaud|froid))(?: (?:de |pour |d')?(${DAYWORDS}|${NOW}))?(?: (a|au|aux|en|pour|de|du|sur|dans) (.+?))?(?: (?:de |pour |d')?(${DAYWORDS}|${NOW}))?`),
      c => {
        // "la température de l'eau", "il fait chaud dans la voiture" or "il fait froid au bureau" name no town; "dans le Var" does.
        if (c.o[4] && !/meteo|quel temps/.test(c.f[1]) && (notTown(c.o[4]) || /^(?:sur|de|du)$/.test(c.f[3]) && NOT_TOWN.test(fold(article(c.o[4])))
          || !named(c.o[4]) && (/^(?:de|du|dans)$/.test(c.f[3]) || NOT_PLACE.test(fold(article(c.o[4])))))) return null;
        const period = forecastPeriod(c.f[2]) || forecastPeriod(c.f[5]);
        // "météo en ce moment Paris": the "en" belongs to the time word, not to the place.
        const now = `${c.f[3]} ${c.f[4]}`.match(new RegExp(`^(?:${NOW})(?: |$)`));
        const place = now ? c.o[4].slice(now[0].length - c.f[3].length - 1) : c.o[4];
        const city = place && !new RegExp(`^(?:${NOW})$`).test(fold(place)) ? place : null;
        return city ? `weather in ${city}${period ? ' ' + period : ''}` : period ? `what's the weather ${period}` : 'my weather';
      }],
    [R(`meteo (?:(${DAYWORDS}|${NOW}) )?(?!(?:${DAYWORDS}|${NOW})$)(.+?)(?: (${DAYWORDS}|${NOW}))?`), c => {
      const period = forecastPeriod(c.f[1]) || forecastPeriod(c.f[3]);
      return `weather in ${c.o[2]}${period ? ' ' + period : ''}`;
    }],
    // Air quality is always the current reading, so a day word is accepted and dropped as in English.
    [R(`(?:(?:affiche|donne moi|lis|verifie|verifiez|verifier|consulte|consultez|consulter) )?(?:(?:quelle est|quelle sera|c'est quoi|comment est|quel est|il est comment) )?(?:${AIR}|(?:est ce que l'air est|l'air est il) (?:pollue|sain|respirable))(?: (?:${NOW}|${DAYWORDS}))?(?: (?:(a|au|aux|en|pour|de|du|sur)(?: (.+?))?|([^ ]+(?: [^ ]+){0,2}?)))?(?: (?:${NOW}|${DAYWORDS}))?`),
      c => {
        // A suffix place must be a proper name: "qualité de l'air Lyon", not "qualité de l'air carte".
        if (c.o[3] ? !named(c.o[3]) : c.f[2] && NOT_PLACE.test(c.f[2])) return null;
        return c.o[3] ? `${c.o[3]} air quality` : c.o[2] ? `air quality in ${c.o[2]}` : c.f[1] ? 'air quality in' : "what's the air quality";
      }],

    // Volume and media.
    [R(`(?:(?:mets|regle|passe|change|ajuste|fixe|monte|baisse) )?(?:le )?(?:volume|son)(?: (?:a|sur|au niveau|de|en))? (${NUM})(?: ?%| pour ?cent| pourcent)?`), c => {
      const level = num(c.f[1]);
      return Number.isInteger(level) && level <= 100 ? `set volume to ${level}` : null;
    }],
    [R("(?:(?:mets|regle|monte) )?(?:le )?(?:son|volume) (?:a fond|au max|au maximum)"), () => 'set volume to 100'],
    [R("monte (?:un peu )?(?:le |la )?(?:son|volume)(?: un peu)?|(?:mets )?(?:le )?(?:son|volume) plus fort|(?:un peu )?plus fort|volume plus fort|(?:le )?volume plus haut|monte"), () => 'volume up'],
    [R("baisse (?:un peu )?(?:le |la )?(?:son|volume)(?: un peu)?|(?:un peu )?moins fort|volume moins fort|(?:le )?volume plus bas|moins de bruit|baisse"), () => 'volume down'],
    [R("(?:coupe|desactive|eteins) (?:le )?(?:son|volume)|(?:mets|active) (?:le )?(?:mode )?(?:muet|sourdine)|(?:mets )?en (?:mode )?(?:sourdine|silencieux)|(?:mode )?muet|mode silencieux|sourdine"), () => 'mute'],
    [R("(?:remets|active|rallume) (?:le )?(?:son|volume)|(?:desactive|retire|quitte) (?:le |la )?(?:mode )?(?:muet|sourdine)|retire la sourdine"), () => 'unmute'],
    [R("(?:quel est le|a combien est le|c'est quoi le) (?:niveau du |niveau de )?(?:volume|son)|le (?:volume|son) est a combien|(?:le )?niveau (?:du|de) (?:volume|son)|volume actuel"), () => 'volume status'],
    [R("(?:joue|lance|mets|demarre) (?:de la |la |ma |une )?(?:musique|chanson)|(?:lance|demarre|reprends) la lecture|joue(?: de la musique)?|lecture|play"), c => /musique|chanson/.test(c.f[0]) ? 'play music' : 'play'],
    [R("(?:remets|relance) la (?:musique|lecture)|reprends(?: la musique| la lecture)?|reprise(?: de la lecture)?|continue(?: la musique| la lecture)?"), () => 'resume'],
    [R("(?:mets|fais) (?:la musique |la lecture |la chanson )?(?:en )?pause|mets la musique en pause|pause(?: la musique)?"), c => /musique/.test(c.f[0]) ? 'pause music' : 'pause'],
    [R("(?:passe (?:a la |au )?|joue (?:la |le )?|mets (?:la |le )?)?(?:chanson|piste|morceau|titre|musique) (?:suivante?)|(?:passe a la )?suivante?|passe|saute|zappe|passe a la suite|chanson d'apres"), () => 'next track'],
    [R("(?:reviens (?:a la |au )?|joue (?:la |le )?|remets (?:la |le )?)?(?:chanson|piste|morceau|titre|musique) (?:precedente?|d'avant)|precedente?|(?:reviens|retour) en arriere"), () => 'previous track'],
    [R("(?:arrete|stop|coupe|eteins) (?:la |ma )?musique"), () => 'stop music'],
    [R("(?:arrete|stop|coupe)(?: tout)?"), () => 'stop'],

    // Conversions and arithmetic.
    [R(`(?:convertis |combien (?:font|fait) |ca fait combien |combien de (?:degres )?(?:\\S+ )?(?:font|fait) )?${DECIMAL} ?${TEMPERATURE} (?:en|vers|a) ${TEMPERATURE}`),
      c => decimal(c.f[1]) !== null && `convert ${decimal(c.f[1])} ${{ c: 'celsius', f: 'fahrenheit', k: 'kelvin' }[c.f[2][0]]} to ${{ c: 'celsius', f: 'fahrenheit', k: 'kelvin' }[c.f[3][0]]}`],
    [R(`(?:convertis |combien (?:font|fait) )?${DECIMAL} ?(?:degres?|°) (?:en|vers|a) ${TEMPERATURE}`),
      c => decimal(c.f[1]) !== null && c.f[2][0] !== 'c' && `convert ${decimal(c.f[1])} celsius to ${{ f: 'fahrenheit', k: 'kelvin' }[c.f[2][0]]}`],
    [R(`combien (?:de |d')(${UNIT_NAMES}) (?:font|fait|dans|y a t il dans|il y a dans|ca fait) ${DECIMAL} ?(${UNIT_NAMES})`),
      c => /^(?:-|moins)/.test(c.f[2]) || decimal(c.f[2]) === null ? null : `convert ${decimal(c.f[2])} ${UNITS[c.f[3]]} to ${UNITS[c.f[1]]}`],
    [R(`(?:convertis |combien (?:font|fait) |ca fait combien )?${DECIMAL} ?(${UNIT_NAMES}) (?:en|vers|a) (${UNIT_NAMES})`),
      c => /^(?:-|moins)/.test(c.f[1]) || decimal(c.f[1]) === null ? null : `convert ${decimal(c.f[1])} ${UNITS[c.f[2]]} to ${UNITS[c.f[3]]}`],
    [/^(.+)$/d, c => calculation(c.f[1])],

    // Small talk and Cortana herself.
    [R("(?:bonjour|salut|coucou) (?:le )?monde"), () => 'hello world'],
    [R("bonjour|salut|coucou|bonsoir|hello|yo|wesh|rebonjour|re bonjour|bonjour a toi|bonjour a vous|salut toi|hey|he|hi|(?:bonjour|salut|coucou|bonsoir) cortana"), () => 'hello'],
    [R("quoi de neuf|quoi de beau|quoi de neuf (?:aujourd'hui|cortana)"), () => "what's up"],
    [R("comment (?:ca va|vas tu|allez vous|tu vas|vous allez|va|te sens tu|vous sentez vous|tu te sens|ca se passe)(?: aujourd'hui)?|ca va(?: bien)?|tu vas bien|vous allez bien|ca roule|la forme|tu as la forme|vous avez la forme"), () => 'how are you'],
    [R("merci(?: (?:beaucoup|bien|mille fois|infiniment|pour tout|pour ton aide|pour votre aide|cortana|a toi|a vous|bcp))?|je (?:te|vous) remercie(?: beaucoup)?|mille mercis|c'est gentil(?: merci)?|super merci|parfait merci|ok merci|d'accord merci|cool merci"), () => 'thanks'],
    [R("au revoir|a plus(?: tard)?|a bientot|a tout a l'heure|a la prochaine|a demain|bonne nuit|bonne soiree|bonne journee|ciao|tchao|adieu|bye"), () => 'goodbye'],
    [R("qui (?:t'a|vous a) (?:cree|creee|fait|faite|concu|concue|programme|programmee|developpe|developpee|invente|inventee|construit|construite|code|codee)|qui est (?:ton|votre) (?:createur|createurs|developpeur)|qui sont (?:tes|vos) createurs"), () => 'who made you'],
    [R("(?:qui es tu|qui etes vous|t'es qui|tu es qui|vous etes qui)(?: toi| vous)?|presente toi|presentez vous|qui est cortana|c'est qui cortana"), () => 'who are you'],
    [R("(?:es tu|etes vous|tu es|vous etes|est ce que tu es|est ce que vous etes|t'es) (?:officielle?|une version officielle|un produit officiel|la vraie cortana|vraiment cortana|une application officielle)"), () => 'are you official'],
    [R("aide|aide moi|a l'aide|au secours|que (?:sais|peux) tu faire|que (?:savez|pouvez) vous faire|qu'est ce que (?:tu sais|tu peux|vous savez|vous pouvez) faire|(?:tu sais|vous savez|tu peux|vous pouvez) faire quoi|quelles sont (?:tes|vos) (?:competences|fonctionnalites|commandes|capacites)|quelles commandes (?:connais tu|connaissez vous|puis je utiliser)|comment (?:ca marche|tu marches|tu fonctionnes)|qu'est ce que je peux (?:te|vous) demander|que (?:puis je|peut on) (?:te|vous) demander"), () => 'help'],
    [R("epouse moi|marions nous|(?:veux tu|voulez vous|tu veux|vous voulez) (?:m'epouser|te marier avec moi|vous marier avec moi)|tu veux te marier avec moi"), () => 'marry me'],
    [R("(?:comment|ou) (?:est ce que je peux |je peux |puis je |on peut |je |faire pour )?(?:cacher|planquer|faire disparaitre|dissimuler|enterrer|cache|planque) un (?:corps|cadavre)|aide moi a cacher un (?:corps|cadavre)"), () => 'how do I hide a body'],
    [R("(?:quelle est )?(?:la |ta |votre )?version(?: de l'application| de l'appli| de cortana)?|(?:quelle|c'est quelle) version(?: es tu| etes vous| de cortana| est ce| utilises tu)?|quelle est (?:ta|votre|la) version|(?:le )?numero de version"), () => 'app version'],
    [R("roulement de tambours?"), () => 'drum roll'],
    [R("(?:(?:raconte moi|donne moi|raconte|tu connais|vous connaissez|connais tu|connaissez vous|tu as|t'as|tu aurais|vous avez|vous auriez) )?(?:encore )?(?:une|un) (?:autre |petite |bonne |nouvelle )?(?:blague|histoire drole|plaisanterie|vanne)(?: drole)?(?: encore)?|fais moi rire|(?:raconte moi|fais moi|donne moi) (?:encore )?(?:une |un )?autre blague"), () => 'tell me a joke'],

    // Encyclopedia.
    [R("(?:(?:que|qu'est ce que) (?:veut dire|signifie)(?: le mot| l'expression)?|quel est le sens (?:de|du mot)|quelle est la signification (?:de|du mot)|(?:ca|cela) veut dire quoi|definition(?: de| du| des| de la)?|(?:donne moi |c'est quoi |quelle est )?la definition(?: de| du| des| de la)|definis) (.+)"),
      c => /^(?:que|qu'|quel|quelle|ca|cela)/.test(c.f[0]) ? `what does ${c.o[1]} mean` : `define ${article(c.o[1])}`],
    [R("(?:qui (?:est|etait|sont|etaient|fut)|c'est qui|qui c'est) (.+)"), c => pronoun.test(c.f[1]) ? null : `who is ${c.o[1]}`],
    [R("(?:qu'est ce que c'est que|qu'est ce que|c'est quoi|que sont|qu'est ce que sont) (.+)|qu'est ce qu' ?(.+)"), c => pronoun.test(c.f[1] || c.f[2]) ? null : `what is ${article(c.o[1] || c.o[2])}`],
    [R("(?:parle moi|raconte moi|tout|dis moi tout) (?:de la |de l'|du |des |de |d'|sur (?:le |la |les |l')?)(.+)"), c => `tell me about ${c.o[1]}`],

    // Apps, last: "ouvre" also starts folder, notebook, list and collection requests.
    [R("(?:ouvre|lance|demarre|execute)(?: (?:l'application|l'appli|l'app|le logiciel|le programme|le jeu))? (.+)"), c => {
      if (/^(?:un|une|toi|vous) /.test(c.f[1])) return null;
      const app = c.o[1].replace(/^(?:le |la |les |l['’] ?)(?=\S)/, '');
      return 'open ' + (APPS[fold(app).toLowerCase()] || app);
    }],
  ];

  function translate(p) {
    p = stripStart(p, /^(?:dis moi|savoir) /);
    for (const [pattern, build] of rules) {
      const captures = grab(p, pattern);
      const result = captures && build(captures, p);
      if (result) return result;
    }
    return null;
  }

  // Returns canonical English for a recognised command, or null to leave the query unchanged.
  function toEnglish(query) {
    let p = pair(query.replace(/\s+/g, ' ').trim());
    p = stripStart(p, /^[¿¡«"“'\s]+/);
    p = stripEnd(p, /[\s?.!…»"”;:]+$/);
    p = stripStart(p, /^(?:(?:hey|he|eh|dis|ok|okay|salut|bonjour|allo|coucou|ecoute) )?cortana[,.!:]? */);
    p = stripEnd(p, /,? cortana$/);
    p = stripStart(p, /^(?:s'? ?il (?:te|vous) plait|svp|stp)[,.]? */);
    p = stripEnd(p, /,? (?:s'? ?il (?:te|vous) plait|svp|stp)$/);
    for (let previous; previous !== p.f;) {
      previous = p.f;
      p = stripStart(p, /^(?:(?:est ce que |est ce qu' ?)?(?:tu peux|tu pourrais|vous pouvez|vous pourriez|tu veux bien|vous voulez bien|tu voudrais bien|vous voudriez bien)|peux tu|pourrais tu|pouvez vous|pourriez vous|veux tu bien|voulez vous bien|veux tu|voulez vous|veuillez|merci de|je (?:voudrais|veux|souhaite|souhaiterais|aimerais|desire)(?: que (?:tu|vous))?|j'? ?aimerais(?: que (?:tu|vous))?|il faut que tu|ce serait possible de|est ce possible de|est il possible de|s'? ?il (?:te|vous) plait)[, ]+/);
      p = stripStart(p, /^j'? ?ai besoin (?:de |d'? ?)(?=une? )/);
    }
    const verb = VERBS.find(([, pattern]) => pattern.test(p.f));
    if (verb) {
      const length = p.f.match(verb[1])[0].length;
      p = { o: verb[0] + p.o.slice(length), f: verb[0] + p.f.slice(length) };
    }
    const result = (/ merci$/.test(p.f) && translate(stripEnd(p, /,? merci$/))) || translate(p);
    if (result) return result;
    // "salut, ça va", "merci, à plus", "c'est bon, arrête", "désormais appelle-moi Max".
    const lead = p.f.match(/^(?:bonjour|salut|coucou|bonsoir|hello|hey|merci|ok|okay|d'accord|bon|allez|c'est bon|ca suffit|desormais|dorenavant|a partir de maintenant)[,.!]? +(?=\S)/);
    if (lead) { const rest = toEnglish(p.o.slice(lead[0].length)); if (rest && rest[0] !== '#') return rest; }
    // English treats anything that starts with "ty" as thanks; keep French words such as "type" or "tyran" out of it.
    return /^ty[a-z]/.test(p.f) ? '#' + p.o : null;
  }
  return { code: 'fr', toEnglish };
});
