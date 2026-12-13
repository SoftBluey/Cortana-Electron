const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const vm = require('node:vm');
const { fetchLatestRelease } = require('../lib/updater');
const CortanaI18n = require('../lib/i18n');

const source = fs.readFileSync(require.resolve('../main.js'), 'utf8').replace(/\r\n/g, '\n');
const between = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));

// Each reply is sent in two writes that split the UTF-8 bytes of "ü".
const bodies = {
  '/repos/SoftBluey/Cortana-Electron/releases/latest': JSON.stringify({ tag_name: 'v1.0.0', name: 'Zürich',
    html_url: 'https://github.com/SoftBluey/Cortana-Electron/releases/tag/v1.0.0' }),
  '/html/': '<p>Zürich café</p>',
  '/complete/search': JSON.stringify(['z', ['Zürich café']]),
  '/w/api.php?action=opensearch': JSON.stringify(['Zürich', ['Zürich']]),
  '/w/api.php?action=query': JSON.stringify({ query: { pages: { 1: { title: 'Zürich', extract: 'Zürich café' } } } }),
  '/?search=': JSON.stringify({ results: [{ name: 'Zürich café.txt' }] }),
};

async function fixture({ lookupDelay = 0 } = {}) {
  const requested = [];
  const server = http.createServer((req, res) => {
    let posted = ''; req.on('data', chunk => { posted += chunk; }).on('end', () => { if (posted) requested.push(posted); });
    const body = Buffer.from(Object.entries(bodies).find(([prefix]) => req.url.startsWith(prefix))[1]);
    const split = body.indexOf(0xc3) + 1;
    res.write(body.subarray(0, split));
    setTimeout(() => res.end(body.subarray(split)), 20);
  });
  let port;
  // Like https.globalAgent, arms a socket timeout before DNS (scaled down from 5 s);
  // no keep-alive so that every request goes through the slow name lookup.
  const agent = new http.Agent({ timeout: 100 });
  const lookup = (_host, options, callback) => setTimeout(() => options.all
    ? callback(null, [{ address: '127.0.0.1', family: 4 }]) : callback(null, '127.0.0.1', 4), lookupDelay);
  const https = {
    get: (url, options, callback) => {
      if (typeof options === 'function') [options, callback] = [{}, options];
      const target = new URL(url); requested.push(url);
      return http.get(`http://fixture.test:${port}${target.pathname}${target.search}`, { ...options, agent, lookup }, callback);
    },
    request: (options, callback) => http.request({ ...options, hostname: 'fixture.test', port, agent, lookup }, callback),
  };
  const handlers = {};
  const context = {
    https, Buffer, URL, CortanaI18n, setTimeout, clearTimeout, console: { error() {} }, localize: CortanaI18n.localize, isLinux: false, APP_VERSION: '0.0.1',
    parseDuckDuckGoHTML: html => html, ipcMain: { handle: (name, handler) => { handlers[name] = handler; } },
    http: { request: (options, callback) => http.request({ ...options, hostname: '127.0.0.1' }, callback) },
  };
  vm.runInNewContext([
    between('function fetchDuckDuckGoResults', 'function parseDuckDuckGoHTML'),
    between("ipcMain.handle('search-suggestions'", "ipcMain.handle('release-tts-file'"),
    between('function queryEverything', "ipcMain.handle(\n  'open-application-fallback'"),
    between('ipcMain.handle("wikipedia-lookup"', 'ipcMain.handle("create-calendar-event"'),
    'this.fetchDuckDuckGoResults = fetchDuckDuckGoResults; this.queryEverything = queryEverything;',
  ].join('\n'), context);
  // Start listening only after the fixture has compiled successfully.
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
  return {
    port, handlers, requested, ...context, fetchLatestRelease: () => fetchLatestRelease('0.0.1', null, https),
    close: () => { agent.destroy(); server.closeAllConnections(); server.close(); },
  };
}

test('search, suggestion, Wikipedia and Everything replies keep characters split across chunks', async () => {
  const f = await fixture();
  try {
    assert.equal(await f.fetchDuckDuckGoResults('zurich'), '<p>Zürich café</p>');
    assert.deepEqual([...await f.handlers['search-suggestions']({}, 'z')], ['Zürich café']);
    const wiki = await f.handlers['wikipedia-lookup']({}, 'Zurich');
    assert.equal(wiki.success, true);
    assert.equal(wiki.title, 'Zürich');
    assert.equal(wiki.extract, 'Zürich café');
    assert.equal((await f.queryEverything('zurich', f.port)).results[0].name, 'Zürich café.txt');
  } finally { f.close(); }
});

test('a slow name lookup does not cut update, search and Wikipedia requests short at the agent socket timeout', async () => {
  const f = await fixture({ lookupDelay: 300 });
  try {
    const { result: update } = await f.fetchLatestRelease();
    assert.equal(update.error, undefined);
    assert.equal(update.remoteVersion, '1.0.0');
    assert.equal(await f.fetchDuckDuckGoResults('zurich'), '<p>Zürich café</p>');
    assert.equal((await f.handlers['wikipedia-lookup']({}, 'Zurich')).success, true);
  } finally { f.close(); }
});

test('search, suggestion and Wikipedia requests carry the app language outside English', async () => {
  const f = await fixture();
  CortanaI18n.use({}, 'de');
  try {
    await f.fetchDuckDuckGoResults('zurich');
    await f.handlers['search-suggestions']({}, 'z');
    const wiki = await f.handlers['wikipedia-lookup']({}, 'Zurich');
    assert.equal(wiki.url, 'https://de.wikipedia.org/wiki/Z%C3%BCrich');
    assert.ok(f.requested.includes('q=zurich&kl=de-de'));
    assert.ok(f.requested.some(url => url.endsWith('q=z&hl=de')));
    assert.ok(f.requested.filter(url => url.startsWith('https://de.wikipedia.org/w/api.php')).length === 2);
  } finally { CortanaI18n.use({}, 'en'); f.close(); }
});
