(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CortanaAirQuality = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const keyword = '(?:air\\s+(?:quality(?:\\s+index)?|pollution)|aqi)';
  // Typed requests often drop the apostrophe: "whats the aqi".
  const be = '(?:[\u0027\u2019]?s|\\s+is)';
  const prefix = '(?:(?:what|how)' + be + '\\s+|(?:show|tell|give)(?:\\s+me)?\\s+|(?:check|get)\\s+(?:me\\s+)?)?';
  const term = '(?:(?:the|my)\\s+)?(?:(?:local|current|today[\u0027\u2019]?s)\\s+)?' + keyword;
  // Forecasts are not offered, so "tomorrow" or "tonight" is answered with the current reading, which the reply says is for right now.
  const when = '(?:today|tonight|right\\s+now|now|tomorrow|this\\s+(?:morning|afternoon|evening|week(?:end)?))';
  const local = '(?:like|' + when + '|here|outside|outdoors|near\\s+me|in\\s+my\\s+(?:area|city|location))';
  // Indoor and personal places are not towns, so they are left to search instead of being geocoded.
  const indoor = '(?:(?:my|the|at)\\s+)?(?:home|house|office|work|workplace|school|classroom|car|room|bedroom|bathroom|kitchen|living\\s+room|garage|basement|apartment|flat|inside|indoors)';
  // A place needs a preposition, so "air quality monitor" and similar questions are left to search.
  // A short number ("aqi of 150", "in 2024") is not a place; the geocoder prefix-matches it to a postcode such as A Coruña's.
  const explicit = prefix + term + '(?:\\s+' + local + ')*(?:\\s+(?:in|for|of|at|near)\\b\\s*(?!\\s*(?:' + indoor + '|\\d{1,4})(?:\\s+' + when + ')?[?!.]*\\s*$)(.*?))?';
  // A place in front of the keyword is at most three words without function words, so "effects of air pollution" is not a town.
  const word = '(?!(?:of|about|to|and|or|with|without|by|from|for|on|in|at|into|than|that|vs|versus)\\s)\\S+';
  // shortcut: topics the geocoder fuzzily matches to real towns (Dangerous Park, Ozone, El Palomar); extend when another one shows up.
  const topic = '(?:google|explain|wikipedia|epa|who|purpleair|clean(?:er|est)?|better|worse|dangerous|(?:un)?healthy|hazardous|(?:un)?safe|toxic|high|low|ozone|smoke|wildfire(?:\\s+smoke)?|pollen|dust|mold|radon|covid|traffic|weather|forecast|global|world|national|(?:national\\s+|state\\s+)?park|beach|us|u\\.s\\.?|usa|eu|nasa|smog|live|real\\s+time|humidity)';
  const suffix = '(?!(?:what|whats|how|hows|why|is|does|show|tell|give|get|check|remind|set|create|write|search|open|launch|start|run|play|improve|define|indoor|outdoor|good|bad|poor|best|worst)\\b|(?:' + indoor + '|' + topic + ')\\s+' + keyword + ')(' + word + '(?:\\s+' + word + '){0,2})\\s+' + keyword + '(?:\\s+' + when + ')?';
  // "What is air quality" asks for a definition; "what is the air quality" asks for a reading.
  // "In my office" or "in the kitchen" is personal, unlike "in The Hague" or "in My Tho". The pattern ignores case, so exec checks the place.
  const personal = /^(?:[Mm]y\s+(?!(?:area|city|location)$)|[Tt]he\s+)\p{Ll}/u;
  class Pattern extends RegExp {
    exec(text) {
      const match = super.exec(text);
      return match && personal.test((match[1] ?? match[2] ?? '').trim()) ? null : match;
    }
  }
  const commandPattern = new Pattern('^\\s*(?!what' + be + '\\s+' + keyword + '[?!.]*\\s*$)(?:' + explicit + '|' + suffix + ')[?!.]*\\s*$', 'i');
  const trailingWhen = new RegExp('(?:^|\\s+)' + when + '$', 'i');
  function parse(query) {
    const match = query.trim().replace(/\s+/g, ' ').match(commandPattern);
    if (!match) return null;
    const place = match[1] ?? match[2];
    if (place === undefined) return { location: null };
    const spoken = place.trim();
    const location = spoken.replace(trailingWhen, '');
    // A missing place or personal location phrase must never become a city lookup.
    if (!spoken || /^the$/i.test(spoken)) return { location: '' };
    if (!location || /^(?:me|us|my|here|outside|outdoors|my (?:area|city|location))$/i.test(location)) return { location: null };
    // Nearly any word before the keyword geocodes to some town by prefix ("right" to Rightangle), so that form needs the exact name.
    return match[2] === undefined ? { location } : { location, exact: true };
  }
  // Compares a spoken place with a geocoded name, ignoring case, accents and punctuation ("St. Louis" and "St Louis").
  const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const sameName = (spoken, name) => fold(spoken) === fold(name);
  // United States AQI bands.
  const category = index => index <= 50 ? 'good' : index <= 100 ? 'moderate' : index <= 150 ? 'unhealthy for sensitive groups'
    : index <= 200 ? 'unhealthy' : index <= 300 ? 'very unhealthy' : 'hazardous';
  return { commandPattern, parse, sameName, category };
});
