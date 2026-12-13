(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else {
    root.CortanaI18n = factory();
    // Translate the static markup before renderer.js reads or rewrites it.
    const bundle = root.cortana && root.cortana.translations;
    if (bundle) root.CortanaI18n.use(bundle.messages, bundle.language);
    if (bundle && root.document) root.CortanaI18n.translateDocument(root.document, bundle.language);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  // English UI text is the message key, so locales/en.json maps each string to itself.
  // Plural keys add #one/#few/#many/#other to the English plural form; see plural().
  const LANGUAGES = ['en', 'es', 'de', 'fr', 'nl', 'pl'];
  const PLURAL_CATEGORIES = ['one', 'few', 'many', 'other'];
  const attributes = ['aria-label', 'title', 'placeholder', 'alt', 'data-linux'];
  const clean = text => String(text).replace(/\s+/g, ' ').trim();
  const translatable = text => /\p{L}/u.test(text);
  let messages = {};
  // language is the base code ("pt"); tag is the file's BCP 47 tag ("pt-BR").
  let language = 'en';
  let tag = 'en';
  const englishPlural = new Intl.PluralRules('en');
  let pluralRules = englishPlural;

  const use = (value, code = 'en') => {
    messages = value && typeof value === 'object' ? value : {};
    tag = typeof code === 'string' && code ? code.replace(/_/g, '-') : 'en';
    language = tag.split('-')[0].toLowerCase();
    try { pluralRules = new Intl.PluralRules(tag); } catch { pluralRules = englishPlural; }
  };
  const lookup = key => Object.hasOwn(messages, key) && typeof messages[key] === 'string' && messages[key].trim() ? messages[key] : null;
  const fill = (text, values) => values ? String(text).replace(/\{(\w+)\}/g, (match, name) => Object.hasOwn(values, name) ? String(values[name]) : match) : text;
  // localize('Added {item} to your list.', { item }) looks up the English text and fills {placeholders}.
  const localize = (text, values) => fill(lookup(clean(text)) ?? text, values);
  // plural('{count} minute', '{count} minutes', n) picks the language's plural form; values.count defaults to n.
  const plural = (one, other, count, values) => {
    const all = { count, ...values };
    const key = clean(other) + '#' + pluralRules.select(count);
    const value = lookup(key) ?? lookup(clean(other) + '#other');
    return fill(value ?? (englishPlural.select(count) === 'one' ? one : other), all);
  };
  // BCP 47 tag for Intl date/number formatting. English returns undefined so Intl keeps the system's own English format.
  const locale = () => language === 'en' ? undefined : tag;
  const current = () => language;

  function translateDocument(document, code) {
    const walker = document.createTreeWalker(document.body, 4 /* NodeFilter.SHOW_TEXT */);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const key = clean(node.nodeValue);
      if (!translatable(key)) continue;
      const value = localize(key);
      if (value !== key) node.nodeValue = node.nodeValue.replace(/\S[\s\S]*\S|\S/, () => value);
    }
    for (const element of document.body.querySelectorAll(attributes.map(name => `[${name}]`).join(','))) {
      for (const name of attributes) if (element.hasAttribute(name)) element.setAttribute(name, localize(element.getAttribute(name)));
    }
    if (code) document.documentElement.lang = String(code).replace(/_/g, '-');
  }

  // Match "pt-BR" to pt_BR.json, then pt.json, then any pt_*.json; English otherwise.
  function pickLocale(languages, available) {
    const norm = value => String(value).toLowerCase().replace(/_/g, '-');
    const byNorm = new Map(available.map(name => [norm(name), name]));
    for (const wanted of (languages || []).map(norm)) {
      const base = wanted.split('-')[0];
      if (base === 'en') return 'en';
      const match = byNorm.get(wanted) || byNorm.get(base) || available.find(name => norm(name).split('-')[0] === base);
      if (match) return match;
    }
    return 'en';
  }

  return { LANGUAGES, PLURAL_CATEGORIES, attributes, clean, translatable, use, localize, plural, locale, current, translateDocument, pickLocale };
});
