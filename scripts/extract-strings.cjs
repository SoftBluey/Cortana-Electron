// Regenerates locales/en.json from index.html text and literal localize('...') / plural('...', '...') calls
// in renderer.js, main.js, preload.js and lib/*.js (except lib/i18n.js itself).
// Usage: node scripts/extract-strings.cjs [--check]
const fs = require('node:fs');
const path = require('node:path');
const { attributes, clean, translatable, PLURAL_CATEGORIES } = require('../lib/i18n');

const root = path.join(__dirname, '..');
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = text => text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (match, code) =>
  code[0] === '#' ? String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1))) : entities[code] ?? match);

const sources = () => ['renderer.js', 'main.js', 'preload.js',
  ...fs.readdirSync(path.join(root, 'lib')).filter(name => /\.js$/.test(name) && name !== 'i18n.js').sort().map(name => `lib/${name}`)];

function extract() {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const body = html.slice(html.indexOf('<body')).replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/gi, '');
  const strings = new Set();
  const add = text => { const value = clean(decode(text)); if (translatable(value)) strings.add(value); };
  for (const text of body.split(/<[^>]*>/)) add(text);
  const attribute = new RegExp(`\\s(?:${attributes.join('|')})="([^"]*)"`, 'g');
  for (const match of body.matchAll(attribute)) add(match[1]);
  const literal = String.raw`(['"])((?:\\.|(?!\1)[^\\])*)\1`;
  const unescape = text => text.replace(/\\(.)/g, '$1');
  const plurals = [];
  for (const file of sources()) {
    const code = fs.readFileSync(path.join(root, file), 'utf8');
    for (const match of code.matchAll(new RegExp(String.raw`\blocalize\(\s*` + literal, 'g'))) add(unescape(match[2]));
    for (const match of code.matchAll(new RegExp(String.raw`\bplural\(\s*` + literal + String.raw`\s*,\s*` + literal.replace(/\\1/g, '\\3'), 'g'))) {
      plurals.push([clean(unescape(match[2])), clean(unescape(match[4]))]);
    }
  }
  const entries = [...strings].map(value => [value, value]);
  for (const [one, other] of plurals) for (const category of PLURAL_CATEGORIES) entries.push([`${other}#${category}`, category === 'one' ? one : other]);
  return Object.fromEntries(entries);
}

const file = path.join(root, 'locales', 'en.json');
const output = JSON.stringify(extract(), null, 2) + '\n';
if (require.main === module) {
  if (process.argv.includes('--check')) {
    if (fs.readFileSync(file, 'utf8') !== output) { console.error('locales/en.json is out of date; run node scripts/extract-strings.cjs'); process.exit(1); }
  } else { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, output); console.log(`Wrote ${Object.keys(JSON.parse(output)).length} strings to locales/en.json`); }
}
module.exports = { extract, output };
