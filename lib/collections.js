(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CortanaCollections = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const categories = { websites: 'Websites', books: 'Books', recipes: 'Recipes', movies: 'Movies & TV', restaurants: 'Restaurants', shopping: 'Shopping', places: 'Places', ideas: 'Ideas', other: 'Other' };
  // Websites come before books so "bookmarks" is not shelved with them.
  const hints = [['recipes', /\b(?:recipe|cook|bak|meal|food|dinner)/], ['websites', /\b(?:web|site|link|bookmark|article)/],
    ['movies', /\b(?:movie|tv\b|film|show|watch)/], ['restaurants', /\b(?:restaurant|cafe|dining)/], ['shopping', /\b(?:shop|wish)/],
    ['books', /\b(?:book|read|novel)/], ['places', /\b(?:place|travel|trip|visit|holiday|vacation)/],
    ['ideas', /\b(?:idea|inspiration|project|gift)/]];
  const key = value => String(value).normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const filled = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
  const categoryFor = name => hints.find(([, pattern]) => pattern.test(key(name)))?.[0] || 'other';
  // Only web addresses become links. Anything else is kept as plain text.
  function link(value) {
    const candidate = String(value ?? '').trim();
    if (candidate.length > 2048 || !/^(?:https?:\/\/|www\.)\S+$/i.test(candidate)) return null;
    try {
      const url = new URL(/^www\./i.test(candidate) ? 'https://' + candidate : candidate);
      return ['http:', 'https:'].includes(url.protocol) && url.href.length <= 2048 ? url.href : null;
    } catch (_) { return null; }
  }
  function valid(collections) {
    return collections === undefined || (Array.isArray(collections) && collections.length <= 20 &&
      collections.every(collection => collection && typeof collection.id === 'string' && collection.id.length <= 64 &&
        filled(collection.name, 80) && typeof collection.category === 'string' && Object.hasOwn(categories, collection.category) &&
        Array.isArray(collection.items) && collection.items.length <= 200 &&
        collection.items.every(item => item && typeof item.id === 'string' && item.id.length <= 64 && filled(item.title, 512) &&
          (item.url === undefined || (typeof item.url === 'string' && link(item.url) === item.url)) &&
          (item.note === undefined || filled(item.note, 512))) &&
        new Set(collection.items.map(item => item.id)).size === collection.items.length) &&
      new Set(collections.map(collection => collection.id)).size === collections.length &&
      new Set(collections.map(collection => key(collection.name))).size === collections.length);
  }
  const find = (data, name) => (data.collections || []).find(collection => key(collection.name) === key(name));
  const patterns = [
    ['open', '^(?:show|open)(?: me)?(?: my)? collections'],
    ['create', '^(?:create|make|start)(?: an?| my)?(?: new)? collection(?: (?:called|named|for) (.+?))?'],
    ['create', '^(?:create|make|start)(?: an?| my)?(?: new)? (.+?) collection'],
    // With "my" or "the" the last one divides the request, so "how to bake bread" and "places to visit" both survive.
    ['add', '^(?:add|save|put) (.+) (?:to|in|into) (?:my|the) (.+?) collection'],
    ['add', '^(?:add|save|put) (.+?) (?:to|in|into) (.+?) collection'],
    // Reading needs "my", so "show me the Louvre collection" is still a search.
    ['read', '^(?:show|read|open)(?: me)? my (.+?) collection'],
    ['remove', '^(?:remove|delete) (.+) from (?:my|the) (.+?) collection'],
    ['remove', '^(?:remove|delete) (.+?) from (.+?) collection'],
  ].map(([action, source]) => [action, new RegExp(source + '[.!?]*$', 'i')]);
  const commandPattern = new RegExp(patterns.map(([, pattern]) => pattern.source).join('|'), 'i');
  function parse(query) {
    const text = query.trim().replace(/\s+/g, ' ');
    for (const [action, pattern] of patterns) {
      const m = text.match(pattern);
      if (m) return action === 'open' ? { action } : action === 'create' || action === 'read' ? { action, name: m[1] || '' } : { action, name: m[2], text: m[1] };
    }
    return null;
  }
  function addItem(collection, fields, id) {
    const title = String(fields.title || '').trim().replace(/\s+/g, ' '), note = String(fields.note || '').trim();
    if (!title || title.length > 512) return { success: false, message: 'Titles can be up to 512 characters.' };
    if (note.length > 512) return { success: false, message: 'Notes can be up to 512 characters.' };
    const address = String(fields.url || '').trim();
    const url = link(address || title);
    if (address && !url) return { success: false, message: 'Links need to start with http://, https:// or www.' };
    if (collection.items.length >= 200) return { success: false, message: 'This collection has 200 items. Remove one before saving another.' };
    collection.items.push({ id: id(), title, ...(url && { url }), ...(note && { note }) });
    return { success: true, changed: true, message: `Saved ${title} to your ${collection.name} collection.` };
  }
  function apply(data, command, id) {
    if (command.action === 'open') return { success: true, message: (data.collections || []).length ? 'Here are your collections.' : "You don't have any collections yet. Say “create a recipes collection” to start one." };
    const name = String(command.name || '').trim().replace(/\s+/g, ' ');
    if (!name) return { success: false, message: 'What should I call it? Try “create a recipes collection”.' };
    if (name.length > 80) return { success: false, message: 'Collection names can be up to 80 characters.' };
    let collection = find(data, name);
    if (command.action === 'create') {
      if (collection) return { success: false, collectionId: collection.id, message: `You already have a ${collection.name} collection.` };
      if ((data.collections || []).length >= 20) return { success: false, message: 'You can keep up to 20 collections.' };
      collection = { id: id(), name, category: categoryFor(name), items: [] };
      data.collections ||= []; data.collections.push(collection);
      return { success: true, changed: true, collectionId: collection.id, message: `Created your ${name} collection.` };
    }
    if (!collection) return { success: false, message: `I couldn't find your ${name} collection. Say “create a ${name} collection” first.` };
    if (command.action === 'read') {
      return { success: true, collectionId: collection.id, message: collection.items.length ? `${collection.name}: ${collection.items.map(item => item.title).join('; ')}.` : `Your ${collection.name} collection is empty.` };
    }
    if (command.action === 'add') return { ...addItem(collection, { title: command.text }, id), collectionId: collection.id };
    if (command.action !== 'remove') return { success: false, message: 'Unknown collection request.' };
    const wanted = key(command.text || ''), matches = collection.items.filter(item => key(item.title) === wanted);
    if (matches.length !== 1) return { success: false, collectionId: collection.id, message: matches.length ? 'There is more than one matching item. Choose the item in your collection.' : `I couldn't find ${command.text} in your ${collection.name} collection.` };
    collection.items.splice(collection.items.indexOf(matches[0]), 1);
    return { success: true, changed: true, collectionId: collection.id, message: `Removed ${matches[0].title} from your ${collection.name} collection.` };
  }
  return { categories, starters: ['books', 'movies', 'recipes', 'restaurants', 'shopping'], categoryFor, commandPattern, link, valid, find, parse, addItem, apply };
});
