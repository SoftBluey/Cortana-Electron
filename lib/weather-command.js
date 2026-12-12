(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CortanaWeather = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const keyword = '(?:weather(?:\\s+forecast)?|forecast)';
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const periods = 'tomorrow|tonight|weekend|' + days.join('|');
  const when = group => '(?:(?:for|on|at|over|during)\\s+)?(?:all\\s+)?(?:(?:this|the)\\s+)?(?:(?:coming|upcoming|whole|entire)\\s+)?' + group + '(?:[\u0027\u2019]s)?';
  const prefix = '(?:(?:what|how)(?:[\u0027\u2019]?s|\\s+is)\\s+|(?:show|tell|give)(?:\\s+me)?\\s+|(?:check|get)\\s+(?:me\\s+)?)?';
  const subject = '(?:(?:the|my|this)\\s+)?(?:(?:local|current|today[\u0027\u2019]?s|(?:' + periods + ')(?:[\u0027\u2019]s)?)\\s+)?' + keyword;
  // "will" asks for the weather only before be or look: "how will the weather affect my flight" is a question about it.
  const term = '(?:' + prefix + subject + '(?:\\s+(?:(?:going\\s+to|gonna)\\s+(?:be|do|look)|be|look(?:ing)?|doing|say(?:ing)?|supposed\\s+to\\s+(?:be|look)))?|' +
    '(?:what|how)\\s+will\\s+' + subject + '\\s+(?:be(?:\\s+(?:doing|looking))?|look))';
  const local = '(?:like|right\\s+now|now|today|here|near\\s+me|in\\s+my\\s+(?:area|city|location))';
  const generic = term + '(?:\\s+' + local + '){0,3}';
  // "weather channel" names a service, but "weather Channel Islands" is a place.
  const explicit = term + '(?:\\s+like)?(?:\\s+(?:today|now))?\\s+(?!(?:alerts?|apps?|channel|maps?|news|radar|reports?|station|updates?|warnings?|widget)(?:\\s+' + when('(?:' + periods + ')') + ')?[?!.]*\\s*$)(?:(in|for|of|at)\\s+)?(.+?)';
  // A place before "weather" never holds sentence words, so "best jacket for cold weather" is not a lookup.
  // Nearly any word geocodes to some town ("bad" to Bade, "golf" to Golfe), so "bad weather" or "golf weather" is not a lookup.
  const descriptive = 'bad|good|nice|great|fine|lovely|beautiful|perfect|terrible|awful|horrible|crazy|weird|strange|wild|extreme|severe|' +
    'cold|hot|warm|cool|mild|wet|dry|rainy|stormy|snowy|sunny|windy|cloudy|foggy|icy|freezing|humid|wintry|summer|autumn|fall|winter|' +
    'golf|ski|skiing|picnic|running|hiking|football|travel|flying|driving|fishing|camping|hunting|boating|sailing|surfing|cycling|biking|walking|swimming|outdoors?|wedding';
  const activity = new RegExp('^(?:the\\s+)?(?:' + descriptive + '|beach|spring)$', 'i');
  // "beach" and "spring" end real places (Virginia Beach, Silver Spring), so they are turned away only on their own.
  const suffix = '(?!(?:\\S+\\s+)*(?:' + descriptive + ')\\s+' + keyword + '|(?:beach|spring)\\s+' + keyword + ')(?!(?:what|whats|how|hows|will|is|are|there|do|does|can|could|should|would|any|we|expect\\w*|show|tell|give|get|check|remind|set|create|write|search|open|play|ok|okay|so|and|also|please|hey|cortana|siri|alexa)\\b)' +
    '((?:(?!\\b(?:for|in|to|it|i|my|your|this|that|about|with|during)\\b).)+?)\\s+' + keyword + '(?:\\s+(?:today|now))?';
  // Politeness or a vocative at the end is not part of the place: "weather tomorrow, please".
  const filler = '(?:,?\\s+(?:please|pls|thanks|thank\\s+you|thx|cortana))*';
  const wrap = value => new RegExp('^\\s*(?!what(?:[\u0027\u2019]?s|\\s+is)\\s+weather[?!.]*\\s*$)(?:' + value + ')' + filler + '[?!.]*\\s*$', 'i');
  const fillerPattern = new RegExp(filler + '$', 'i');
  const genericPattern = wrap(generic), explicitPattern = wrap(explicit), suffixPattern = wrap(suffix);
  // A period may also trail a place: "Paris weather for the weekend".
  const commandPattern = wrap('(?:' + generic + '|' + explicit + '|' + suffix + ')(?:\\s+' + when('(?:' + periods + ')') + ')?');
  // A day is a period only at the edge of the request or before a place, so "Friday Harbor" stays a city.
  const periodPattern = new RegExp('(^|\\s)' + when('(' + periods + ')') + '(?=$|\\s+(?:in|for|at|of)(?:\\s|$)|\\s+' + keyword + '|\\s+' + local + '(?:\\s|$))', 'i');
  // The forecast covers seven whole days, so past, later, part-of-day or ranged requests are declined rather than guessed.
  // Words that set which day is meant ("last", "every") belong to the period, never the place: "last" geocodes to Last, Armenia.
  // A time of day or a range word is part of the period too: "at noon", "in the morning", "until Friday". A time of day counts
  // only at the end or before a period, place, local or weather word, so "weather at Sunset Beach" and "weather in Midnight" stay places.
  const timeTail = '(?=$|,|\\s+(?:in|for|at|of|on|near|here|now|today|this|next|all|and|or|weather|forecast|' + periods + ')\\b)';
  const unsupportedPattern = new RegExp('\\b(?:yesterday|day\\s+after\\s+tomorrow|(?:next|last|past|previous|following|every|each)\\s+(?:week|weekend|month|night|weather|forecast|' + days.join('|') +
    ')|this\\s+(?:week|month|morning|afternoon|evening)|(?:tomorrow|' + days.join('|') + ')\\s+(?:morning|afternoon|evening|night)' +
    '|(?:(?:in\\s+the|at|around|by|before|after|until|till)\\s+(?:morning|afternoon|evening|night|dawn|dusk|sunrise|sunset|breakfast|dinner(?:\\s*time)?)' +
    '|(?<!\\bin\\s)(?:noon|midday|midnight|lunch(?:\\s*time)?|overnight|later))' + timeTail +
    '|\\d{1,2}(?::\\d\\d)?\\s*(?:[ap]\\.?m|o[\u0027\u2019]?clock)|(?:at|around|by|before|after|until|till)\\s+\\d+' +
    '|(?:an?|\\d+|few|couple(?:\\s+of)?)\\s+(?:hours?|hrs?|minutes?|mins?)' +
    '|(?:early|late|until|till|through|thru|after|before|by|from|since|vs|versus|rest\\s+of)\\.?\\s+(?:(?:the|this)\\s+)?(?:today|' + periods + '))\\b', 'i');
  // Names are compared without case, accents or punctuation: "sao paulo" is São Paulo and "St. Louis" is St Louis.
  const fold = value => String(value).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const sameName = (spoken, name) => fold(spoken) === fold(name);
  function parse(query) {
    let text = query.trim().replace(/\s+/g, ' ').replace(/[?!.]+$/, '').replace(fillerPattern, '');
    if (!commandPattern.test(text)) return null;
    if (unsupportedPattern.test(text)) return { unsupportedPeriod: true };
    let period, joined;
    text = text.replace(periodPattern, (_all, lead, word, offset, whole) => {
      period = word.toLowerCase();
      // "today and tomorrow (in Paris)" would leave the conjunction behind as a place.
      joined = /(?:\s(?:and|or)|&)\s*$/i.test(whole.slice(0, offset));
      return lead;
    }).trim();
    if (joined) return { unsupportedPeriod: true };
    // A period said in the middle ("weather tomorrow Paris") leaves no clear place, though the period itself is in range.
    if (/\b(?:tomorrow|tonight|weekend)\b/i.test(text)) return /\s(?:and|or|vs|versus|compared)\b|&/i.test(text) ? { unsupportedPeriod: true } : { unsupportedPeriod: true, unclearPlace: true };
    const timing = period ? { period } : {};
    // "what's tomorrow's weather" leaves the definition question "what's weather", which is a forecast here.
    if (genericPattern.test(text) || period && /^what(?:[\u0027\u2019]?s|\s+is)\s+weather$/i.test(text)) return { location: null, ...timing };
    const explicitMatch = text.match(explicitPattern), suffixMatch = !explicitMatch && text.match(suffixPattern);
    if (!explicitMatch && !suffixMatch) return null;
    const via = explicitMatch?.[1];
    const location = (explicitMatch ? explicitMatch[2] : suffixMatch[1]).trim().replace(/\s+(?:today|right now|now)$/i, '');
    // A missing place or personal location phrase must never become a city lookup.
    if (/^(?:in|for|of|at|like(?: in| for)?)$/i.test(location)) return { location: '', ...timing };
    if (/^(?:my|me|the|local|current|today|today['\u2019]s|now|right now|here|home|near me|town|(?:my|this) town|the (?:area|city)|my (?:area|city|location))$/i.test(location)) return { location: null, ...timing };
    // Removing the period can leave any word behind, and nearly any word geocodes to some town ("noon" to Moon, "fishing" to
    // Fishing Creek). So with a period, only a place after in or of is trusted; anywhere else the geocoder's name must match.
    if (period && !/^(?:in|of)$/i.test(via || '')) timing.exact = true;
    // Some of those words are exact town names too ("wedding" is Wedding, Berlin), so "weather for camping tomorrow" is unclear.
    if (timing.exact && activity.test(location)) return { unsupportedPeriod: true, unclearPlace: true };
    return { location, ...timing };
  }
  // Open-Meteo parameters for a period: hourly values for tonight, daily values otherwise.
  const forecastQuery = period => period === 'tonight'
    ? 'hourly=weather_code,temperature_2m,precipitation_probability&forecast_days=2&timezone=auto'
    : 'daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto';
  const numbers = values => values.filter(Number.isFinite);
  // Returns [{ label, code, high, low, rain }] for the period, or [] when the response does not cover it.
  function forecast(period, data, now = Date.now()) {
    const local = new Date(now + (Number(data?.utc_offset_seconds) || 0) * 1000).toISOString();
    if (period === 'tonight') {
      const hourly = data?.hourly;
      if (!Array.isArray(hourly?.time)) return [];
      const today = local.slice(0, 10), hour = local.slice(0, 13), evening = today + 'T18';
      const late = Number(local.slice(11, 13)) < 6;
      // After midnight "tonight" is the rest of this night; otherwise it runs from the evening to 6 a.m.
      const from = late || hour > evening ? hour : evening;
      const until = (late ? today : new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10)) + 'T06';
      const hours = hourly.time.map((time, index) => index).filter(index => {
        const time = String(hourly.time[index]).slice(0, 13);
        return time >= from && time < until;
      });
      const pick = key => numbers(hours.map(index => hourly[key]?.[index]));
      const temperatures = pick('temperature_2m'), rain = pick('precipitation_probability');
      if (!temperatures.length) return [];
      // WMO codes rise with severity, so the highest one names the most notable conditions of the night.
      return [{ label: 'Tonight', code: Math.max(...pick('weather_code')), low: Math.min(...temperatures), rain: rain.length ? Math.max(...rain) : null }];
    }
    const daily = data?.daily;
    if (!Array.isArray(daily?.time)) return [];
    const weekday = index => new Date(daily.time[index] + 'T00:00Z').getUTCDay();
    const first = weekday(0);
    let indexes;
    if (period === 'tomorrow') indexes = [1];
    else if (period === 'weekend') indexes = first === 0 ? [0] : [6 - first, 7 - first];
    else indexes = [(days.indexOf(period) - first + 7) % 7];
    return indexes.filter(index => Number.isFinite(daily.temperature_2m_max?.[index]) && Number.isFinite(daily.temperature_2m_min?.[index])).map(index => ({
      label: period === 'tomorrow' ? 'Tomorrow' : index === 0 ? 'Today' : days[weekday(index)].replace(/^./, letter => letter.toUpperCase()),
      code: daily.weather_code?.[index],
      high: daily.temperature_2m_max[index],
      low: daily.temperature_2m_min[index],
      rain: Number.isFinite(daily.precipitation_probability_max?.[index]) ? daily.precipitation_probability_max[index] : null,
    }));
  }
  return { commandPattern, parse, sameName, forecastQuery, forecast };
});
