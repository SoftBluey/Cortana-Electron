(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(code => require(`./commands/${code}.js`), () => require('./i18n'));
  else root.CortanaCommandLanguage = factory(code => root.CortanaCommandLanguages && root.CortanaCommandLanguages[code], () => root.CortanaI18n);
})(typeof globalThis !== 'undefined' ? globalThis : this, (load, i18n) => {
  // Rewrites a command in the active language into the canonical English the built-in grammar understands.
  // Anything a language module does not recognise passes through unchanged, so English commands, custom
  // actions, AI questions and web searches keep the user's original words.
  // Speech often mishears the wake word at the start of a mic-button request ("Hey Cortany,", "Hikortany").
  const wake = /^\s*(?:(?:hey|hej|hi|hallo|hola|oye|dis|hé|hoi|ok(?:ay)?)[\s,]*)?[ck]h?or?t[aá]n[aoyi](?=[\s,.!?]|$)[\s,.!?]*/iu;
  function toEnglish(query, code = i18n().current()) {
    if (typeof query !== 'string' || code === 'en' || query.length > 2048 || !i18n().LANGUAGES.includes(code)) return query;
    const language = load(code);
    // A bare greeting ("Hallo Cortana") is small talk, so keep it whole.
    const text = query.replace(wake, '') || query;
    const result = language && language.toEnglish(text);
  // An unrecognized command still loses its native wake words, which the English grammar does not know.
  return typeof result === 'string' && result.trim() ? result : text;
  }
  return { toEnglish };
});
