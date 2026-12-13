const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validNotebook } = require('../lib/preferences');
const collections = require('../lib/collections');

function notebook() {
  const data = { notes: 'keep', todos: [{ id: 'old', text: 'Existing', done: false }], lists: [{ id: 'shop', name: 'Shopping', items: [] }], introduced: true };
  let counter = 0;
  return { data, apply: query => collections.apply(data, collections.parse(query), () => String(++counter)) };
}
test('collection commands save, read and remove without touching notes, tasks or lists', () => {
  const { data, apply } = notebook();
  assert.equal(apply('create a Recipes collection').message, 'Created your Recipes collection.');
  assert.equal(apply('save Banana bread to my recipes collection').success, true);
  assert.equal(apply('add how to bake bread to my recipes collection').success, true);
  assert.equal(apply('save https://example.com/pie?size=9 to my recipes collection.').success, true);
  assert.deepEqual(data.collections, [{ id: '1', name: 'Recipes', category: 'recipes', items: [
    { id: '2', title: 'Banana bread' }, { id: '3', title: 'how to bake bread' },
    { id: '4', title: 'https://example.com/pie?size=9', url: 'https://example.com/pie?size=9' }] }]);
  assert.equal(apply('read my recipes collection').message, 'Recipes: Banana bread; how to bake bread; https://example.com/pie?size=9.');
  assert.equal(apply('remove banana bread from my recipes collection').message, 'Removed Banana bread from your Recipes collection.');
  assert.equal(apply('remove banana bread from my recipes collection').success, false);
  assert.equal(data.collections[0].items.length, 2);
  assert.equal(data.notes, 'keep'); assert.equal(data.todos[0].id, 'old'); assert.equal(data.lists[0].name, 'Shopping');
  assert.equal(validNotebook(data), true);
});
test('names divide at the last "my", and unnamed or unknown collections explain what to say', () => {
  const { data, apply } = notebook();
  assert.equal(apply('make a new Places to visit collection').success, true);
  assert.equal(apply('save Kyoto to my places to visit collection').success, true);
  assert.equal(apply('create a collection called Gift ideas!').success, true);
  assert.deepEqual(data.collections.map(collection => [collection.name, collection.category, collection.items.length]), [['Places to visit', 'places', 1], ['Gift ideas', 'ideas', 0]]);
  assert.equal(apply('create a places to visit collection').success, false);
  assert.match(apply('create a collection').message, /What should I call it/);
  assert.match(apply('save soup to my dinners collection').message, /couldn't find your dinners collection/);
  assert.equal(apply('show my collections').message, 'Here are your collections.');
  assert.equal(apply('read my gift ideas collection').message, 'Your Gift ideas collection is empty.');
  assert.equal(data.collections.length, 2);
});
test('duplicate titles are never removed by guesswork, and limits are enforced', () => {
  const { data, apply } = notebook();
  apply('create a Books collection'); apply('save Dune to my books collection'); apply('save dune to my books collection');
  assert.match(apply('remove Dune from my books collection').message, /more than one matching item/);
  assert.equal(data.collections[0].items.length, 2);
  const books = data.collections[0];
  assert.equal(collections.addItem(books, { title: 'T'.repeat(513) }, () => 'x').success, false);
  assert.equal(collections.addItem(books, { title: 'Guide', note: 'N'.repeat(513) }, () => 'x').success, false);
  assert.equal(collections.addItem(books, { title: 'Guide', url: 'notes about it' }, () => 'x').success, false);
  assert.deepEqual(collections.addItem(books, { title: ' The  Guide ', url: 'www.example.com/guide', note: ' borrowed ' }, () => 'guide').success, true);
  assert.deepEqual(books.items.at(-1), { id: 'guide', title: 'The Guide', url: 'https://www.example.com/guide', note: 'borrowed' });
  books.items = Array.from({ length: 200 }, (_, index) => ({ id: String(index), title: 'Book ' + index }));
  assert.equal(collections.addItem(books, { title: 'One more' }, () => 'x').success, false);
  data.collections = Array.from({ length: 20 }, (_, index) => ({ id: 'c' + index, name: 'Shelf ' + index, category: 'other', items: [] }));
  assert.equal(apply('create a Maps collection').success, false);
  assert.equal(validNotebook(data), true);
});
test('only web addresses become links', () => {
  assert.equal(collections.link('https://example.com'), 'https://example.com/');
  assert.equal(collections.link('www.example.com/x'), 'https://www.example.com/x');
  for (const value of ['example.com', 'banana bread', 'www.example.com/a b', 'ftp://example.com', 'javascript:alert(1)', 'file:///etc/passwd', 'https://' + 'a'.repeat(2048), '', undefined]) {
    assert.equal(collections.link(value), null, String(value).slice(0, 40));
  }
});
test('categories are guessed from the name and fall back to Other', () => {
  for (const [name, category] of [['Recipes', 'recipes'], ['Weeknight dinners', 'recipes'], ['Reading list', 'books'], ['Bookmarks', 'websites'],
    ['Places to visit', 'places'], ['Gift ideas', 'ideas'], ['Bread', 'other'], ['Stamps', 'other']]) {
    assert.equal(collections.categoryFor(name), category, name);
  }
});
test('collection requests do not steal lists, searches or questions', () => {
  for (const query of ['add milk to my shopping list', 'show me the Louvre collection', 'explain garbage collection', 'what is a collection',
    'delete the recipes collection', 'remind me to start a stamp collection', 'open my documents']) {
    assert.equal(collections.commandPattern.test(query), false, query);
    assert.equal(collections.parse(query), null, query);
  }
  for (const query of ['create a recipes collection', 'show my collections', 'open collections.', 'save Dune to books collection', 'open my music collection?']) {
    assert.equal(collections.commandPattern.test(query), true, query);
    assert.notEqual(collections.parse(query), null, query);
  }
});
test('Notebook accepts data without collections and rejects malformed ones', () => {
  const original = { notes: '', todos: [], introduced: false };
  assert.equal(validNotebook(original), true);
  const good = { id: 'a', name: 'Recipes', category: 'recipes', items: [{ id: 'x', title: 'Pie', url: 'https://example.com/pie', note: 'Sunday' }] };
  assert.equal(validNotebook({ ...original, collections: [good] }), true);
  for (const bad of [
    [{ ...good, category: 'toString' }], [{ ...good, category: ['recipes'] }], [{ ...good, name: ' ' }], [good, { ...good, id: 'b', name: ' recipes ' }], [good, good],
    [{ ...good, items: [{ id: 'x', title: '' }] }], [{ ...good, items: [{ id: 'x', title: 'Pie', url: 'javascript:alert(1)' }] }],
    ...[42, ['https://example.com/'], 'www.example.com'].map(url => [{ ...good, items: [{ id: 'x', title: 'Pie', url }] }]), [{ ...good, items: [{ id: 'x', title: 'Pie', note: '' }] }],
    [{ ...good, items: [{ id: 'x', title: 'Pie' }, { id: 'x', title: 'Tart' }] }], [{ ...good, items: 'none' }], 'none',
  ]) assert.equal(validNotebook({ ...original, collections: bad }), false, JSON.stringify(bad).slice(0, 80));
});
