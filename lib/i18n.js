(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else {
    root.CortanaI18n = factory();
    // Translate the static markup before renderer.js reads or rewrites it.
    const bundle = root.cortana && root.cortana.translations;
    if (bundle && root.document) { root.CortanaI18n.use(bundle.messages); root.CortanaI18n.translateDocument(root.document, bundle.language); }
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  // English UI text is the message key, so locales/en.json maps each string to itself.
  const attributes = ['aria-label', 'title', 'placeholder', 'alt'];
  const clean = text => String(text).replace(/\s+/g, ' ').trim();
  const translatable = text => /\p{L}/u.test(text);
  let messages = {};

  const use = value => { messages = value && typeof value === 'object' ? value : {}; };
  const localize = text => {
    const key = clean(text);
    return Object.hasOwn(messages, key) && typeof messages[key] === 'string' && messages[key].trim() ? messages[key] : text;
  };

  function translateDocument(document, language) {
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
    if (language) document.documentElement.lang = language;
  }

  // Match "pt-BR" to pt_BR.json, then pt.json, then any pt_*.json; English otherwise.
  function pickLocale(languages, available) {
    const norm = value => String(value).toLowerCase().replace(/_/g, '-');
    const byNorm = new Map(available.map(name => [norm(name), name]));
    for (const language of languages || []) {
      const wanted = norm(language), base = wanted.split('-')[0];
      if (base === 'en') return 'en';
      const match = byNorm.get(wanted) || byNorm.get(base) || available.find(name => norm(name).split('-')[0] === base);
      if (match) return match;
    }
    return 'en';
  }

  return { attributes, clean, translatable, use, localize, translateDocument, pickLocale };
});
