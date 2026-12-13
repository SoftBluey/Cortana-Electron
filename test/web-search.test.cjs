const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../main.js'), 'utf8');
const code = source.slice(source.indexOf('function decodeHTMLEntities('), source.indexOf('// Desktop entries Cortana found'));
const context = vm.createContext({ URL });
vm.runInContext(code, context);

const block = (classes, href, title, snippet) => `<div class="result results_links results_links_deep ${classes}">
  <h2 class="result__title"><a rel="nofollow" class="result__a" href="${href}">${title}</a></h2>
  ${snippet === undefined ? '' : `<a class="result__snippet" href="${href}">${snippet}</a>`}
</div>`;

test('DuckDuckGo results skip ads, decode hrefs and keep snippets on their own result', () => {
  const html = `<div id="links" class="results">
${block('result--ad ', 'https://duckduckgo.com/y.js?ad_domain=shop.example&amp;ad_provider=bing', 'Sponsored shoes', 'ad snippet')}
${block('web-result ', 'https://maps.example.com/api/js?v=3&amp;sensor=false', 'Maps &amp; more', '<b>Maps</b> snippet')}
${block('web-result ', 'https://nosnippet.example/', 'No snippet')}
${block('web-result ', '//duckduckgo.com/l/?uddg=https%3A%2F%2Fold.example%2F%3Fa%3D1%26b%3D2&amp;rut=abc', 'Old redirect', 'old snippet')}
${block('web-result ', 'https://duckduckgo.com/y.js?ad_domain=untagged.example&amp;u3=x', 'Untagged ad', 'tracker snippet')}
${block('web-result ', '//duckduckgo.com/l/?rut=abc', 'Unresolved redirect', 'redirect snippet')}
${block('web-result ', 'https://duckduckgo.com/privacy', 'DuckDuckGo Privacy Policy', 'official page')}
${block('web-result ', 'https://help.duckduckgo.com/x', 'DuckDuckGo Help', 'help page')}
</div>`;
  const results = JSON.parse(JSON.stringify(vm.runInContext('parseDuckDuckGoHTML(html)', Object.assign(context, { html }))));
  assert.deepEqual(results, [
    { title: 'Maps & more', url: 'https://maps.example.com/api/js?v=3&sensor=false', snippet: 'Maps snippet' },
    { title: 'No snippet', url: 'https://nosnippet.example/', snippet: '' },
    { title: 'Old redirect', url: 'https://old.example/?a=1&b=2', snippet: 'old snippet' },
    { title: 'DuckDuckGo Privacy Policy', url: 'https://duckduckgo.com/privacy', snippet: 'official page' },
    { title: 'DuckDuckGo Help', url: 'https://help.duckduckgo.com/x', snippet: 'help page' },
  ]);
});

test('DuckDuckGo results stay capped at eight', () => {
  const html = Array.from({ length: 10 }, (_, i) => block('web-result ', `https://site${i}.example/`, `T${i}`, `S${i}`)).join('\n');
  const results = vm.runInContext('parseDuckDuckGoHTML(html)', Object.assign(context, { html }));
  assert.equal(results.length, 8);
  assert.equal(results[7].snippet, 'S7');
});

test('HTML entities decode once, including astral characters', () => {
  const decode = text => vm.runInContext('decodeHTMLEntities(text)', Object.assign(context, { text }));
  assert.equal(decode('Tom &amp;lt;3 &lt;b&gt; &#39;x&#x27; &amp;#39;'), "Tom &lt;3 <b> 'x' &#39;");
  assert.equal(decode('&#38;lt; &#x26;gt; &#X26;amp;'), '&lt; &gt; &amp;');
  assert.equal(decode('smile &#x1F600; &#128512;'), 'smile \u{1F600} \u{1F600}');
  assert.equal(decode('bad &#xD800; &#x110000; &#0;'), 'bad &#xD800; &#x110000; &#0;');
});
