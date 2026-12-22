const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../renderer.js'), 'utf8').replace(/\r\n/g, '\n');
const css = fs.readFileSync(require.resolve('../style.css'), 'utf8');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const { localize } = require('../lib/i18n');
const CortanaVoicePolicy = require('../lib/voice-policy');
const between = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));

// Declarations of the first rule whose selector list contains `selector`.
function rule(selector, text = css) {
  for (const match of text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (match[1].split(',').map(part => part.trim()).includes(selector)) return match[2];
  }
  assert.fail('No rule for ' + selector);
}
function declaration(selector, property, text) {
  const value = rule(selector, text).match(new RegExp('(?:^|[;\\s])' + property + '\\s*:\\s*([^;]+)'))?.[1].trim();
  const variable = value?.match(/^var\((--[\w-]+)\)$/)?.[1];
  return variable ? declaration(':root', variable) : value;
}
function contrast(foreground, background) {
  const luminance = hex => {
    const [r, g, b] = (hex.length === 4 ? [...hex.slice(1)].map(c => c + c) : hex.slice(1).match(/../g))
      .map(part => parseInt(part, 16) / 255).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [high, low] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

function element(id = '') {
  const attributes = new Map(), classes = new Set(), children = [];
  return {
    id, style: {}, dataset: {}, children, hidden: false, inert: false, offsetTop: 0, offsetHeight: 0, scrollTop: 0, clientHeight: 0,
    classList: { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name),
      toggle: name => classes.has(name) ? (classes.delete(name), false) : (classes.add(name), true) },
    setAttribute: (name, value) => attributes.set(name, String(value)), getAttribute: name => attributes.get(name) ?? null,
    removeAttribute: name => attributes.delete(name), hasAttribute: name => attributes.has(name),
    appendChild: child => children.push(child), addEventListener() {},
    set innerHTML(_) { children.length = 0; },
  };
}

test('every toggle switch and grouped accent-bordered field shows keyboard focus', () => {
  assert.match(declaration('.toggle-switch input:focus-visible + .slider', 'outline'), /^2px solid /);
  for (const id of ['#reminder-text-input', '#reminder-time-input', '#custom-action-trigger-input']) {
    assert.match(declaration(id + ':focus-visible', 'outline'), /^2px solid /, id);
  }
});

test('default theme text colours meet WCAG AA contrast on their backgrounds', () => {
  const dark = '#171717';
  const checks = [
    ['#search-bar:focus::placeholder', '#f3f3f3'],
    ['#app-container.search-panel-open .search-container #search-bar::placeholder', '#f3f3f3'],
    ['#search-bar::placeholder', declaration('#search-bar', 'background-color')],
    ['.search-panel-item-subtitle', '#fff'],
    ['.search-panel-item-subtitle', '#b3d7f3'],
    ['.settings-footer p', dark], ['.settings-footer a', dark],
    ['.saved-toast', dark], ['.update-message', dark], ['.reminder-title', dark],
    ['#results-display > .search-result-title', dark],
    ['#reminder-text-input::placeholder', dark], ['#custom-action-trigger-input::placeholder', dark],
  ];
  for (const [selector, background] of checks) {
    const ratio = contrast(declaration(selector, 'color'), background);
    assert.ok(ratio >= 4.5, `${selector} is ${ratio.toFixed(2)}:1 on ${background}`);
  }
});

test('forced colours keep toggle state, the current page and the selected suggestion visible', () => {
  const block = css.slice(css.indexOf('@media (forced-colors: active)'));
  const forced = block.slice(0, block.indexOf('\n}') + 2);
  assert.match(forced, /\.todo-item input\[type="checkbox"\] \{ appearance: auto; \}/);
  assert.equal(declaration('.slider:before', 'background', forced), 'CanvasText');
  assert.equal(declaration('input:checked + .slider', 'background', forced), 'Highlight');
  assert.equal(declaration('input:checked + .slider:before', 'background', forced), 'HighlightText');
  for (const selector of ['.search-panel-item.selected', '#cortana-navigation button[aria-current="page"]']) {
    assert.match(declaration(selector, 'outline', forced), /Highlight/, selector);
  }
});

test('labels name form controls rather than replacing a button\'s own action text', () => {
  const buttons = new Set([...html.matchAll(/<button\b[^>]*\bid="([^"]+)"/g)].map(match => match[1]));
  for (const [, target] of html.matchAll(/<label\b[^>]*\bfor="([^"]+)"/g)) assert.ok(!buttons.has(target), target);
});

test('search suggestions expose the arrow-key selection to assistive technology', () => {
  assert.match(html, /<div id="search-panel"[^>]*role="listbox"/);
  assert.match(html, /id="search-bar"[^>]*role="combobox"[^>]*aria-controls="search-panel"/s);
  const searchBar = element('search-bar'), searchPanel = element('search-panel'), app = element('app-container');
  searchBar.value = 'note';
  const context = vm.createContext({
    searchBar, searchPanel, micBtn: element(), searchIconPng: 'search.png', documentPng: 'document.png',
    selectedPanelIndex: -1, allPanelItems: [], searchPanelQuery: '', searchPanelGeneration: 0, searchFilter: '',
    document: { createElement: () => element(), getElementById: () => app },
  });
  vm.runInContext(between('function showSearchPanel(', 'function onSearchKeyDown(')
    + between('function updatePanelSelection(', 'function renderSpeechErrors('), context);
  vm.runInContext(`showSearchPanel([{ name: 'Apps', items: [
    { title: 'Notepad', subtitle: 'App', icon: 'app', action() {} },
    { title: 'Notes', subtitle: 'Windows setting', icon: 'setting', action() {} }] }])`, context);
  // A listbox may only own options and groups, so each category heading labels a group of its options.
  assert.deepEqual(searchPanel.children.map(child => child.getAttribute('role')), ['group']);
  const [header, ...items] = searchPanel.children[0].children;
  assert.equal(header.className, 'search-panel-category');
  assert.equal(searchPanel.children[0].getAttribute('aria-labelledby'), header.id);
  assert.ok(header.id);
  assert.equal(searchBar.getAttribute('aria-expanded'), 'true');
  assert.deepEqual(items.map(item => item.getAttribute('role')), ['option', 'option']);
  assert.equal(searchBar.getAttribute('aria-activedescendant'), items[0].id);
  assert.deepEqual(items.map(item => item.getAttribute('aria-selected')), ['true', 'false']);
  vm.runInContext('selectedPanelIndex = 1; updatePanelSelection()', context);
  assert.equal(searchBar.getAttribute('aria-activedescendant'), items[1].id);
  assert.notEqual(items[0].id, items[1].id);
  assert.deepEqual(items.map(item => item.getAttribute('aria-selected')), ['false', 'true']);
  vm.runInContext('selectedPanelIndex = -1; updatePanelSelection()', context);
  assert.equal(searchBar.hasAttribute('aria-activedescendant'), false);
  vm.runInContext('selectedPanelIndex = 0; updatePanelSelection(); hideSearchPanel()', context);
  assert.equal(searchBar.getAttribute('aria-expanded'), 'false');
  assert.equal(searchBar.hasAttribute('aria-activedescendant'), false);
  assert.equal(searchPanel.inert, true);
});

test('collapsing the navigation rail restores the toggle\'s Expand label', () => {
  const ids = ['cortana-navigation', 'navigation-toggle', 'navigation-home', 'notebook-btn', 'navigation-collections', 'settings-btn'];
  const elements = Object.fromEntries(ids.map(id => [id, element(id)]));
  const context = vm.createContext({ localize: require('../lib/i18n').localize, document: { getElementById: id => elements[id] } });
  vm.runInContext(between('function setNavigationPage(', '// Period UWP page transitions')
    + between("document.getElementById('navigation-toggle').onclick", "document.getElementById('navigation-home').onclick"), context);
  const toggle = elements['navigation-toggle'];
  toggle.onclick();
  assert.equal(toggle.getAttribute('aria-label'), 'Collapse navigation');
  vm.runInContext("setNavigationPage('settings')", context);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(toggle.getAttribute('aria-label'), 'Expand navigation');
  toggle.onclick(); vm.runInContext('collapseNavigation()', context);
  assert.equal(toggle.getAttribute('aria-label'), 'Expand navigation');
});

test('Tab from the Notebook reaches a visible alert before wrapping to the rail', () => {
  const sidebar = element('notebook-sidebar'), navigation = element('cortana-navigation');
  sidebar.classList.add('visible');
  const control = (group, id) => ({ id, group, disabled: false, getClientRects: () => [1], focus() { document.activeElement = this; } });
  const controls = [control('#cortana-navigation button', 'navigation-home'), control('#notebook-sidebar input', 'notebook-input'),
    control('.search-container button', 'alert-dismiss'), control('.search-container button', 'alert-snooze')];
  let handler;
  const document = {
    activeElement: null, addEventListener: (_, listener) => { handler = listener; },
    getElementById: id => ({ 'notebook-sidebar': sidebar, 'cortana-navigation': navigation }[id] || element(id)),
    querySelectorAll: selector => controls.filter(item => selector.split(',').map(part => part.trim()).includes(item.group)),
  };
  const context = vm.createContext({ document, settingsContainer: element(), customActionFormContainer: element() });
  vm.runInContext(between("document.addEventListener('keydown', event => {\n        const sidebar", "for (const [id, key] of [['close-to-tray-toggle'"), context);
  const press = (activeId, shiftKey = false) => {
    document.activeElement = controls.find(item => item.id === activeId);
    let prevented = false;
    handler({ key: 'Tab', shiftKey, preventDefault: () => { prevented = true; }, target: { matches: () => false } });
    return prevented ? document.activeElement.id : 'browser';
  };
  assert.equal(press('notebook-input'), 'browser');
  assert.equal(press('alert-snooze'), 'navigation-home');
  assert.equal(press('navigation-home', true), 'alert-snooze');
});

test('the open Notebook keeps the covered results pane out of the Tab order', () => {
  // Results links sit between the Notebook and the alert in document order but are covered by the Notebook.
  const sidebar = element('notebook-sidebar'), elements = { 'notebook-sidebar': sidebar };
  const animationContainer = element('animation-container'), reminderContainer = element('reminder-container');
  const context = vm.createContext({
    localize, animationContainer, reminderContainer, searchBar: element('search-bar'), firstRun: null, _stopSpeechFromOutside: null,
    assistantRequestGeneration: 0, blurCleanupTimer: 0, firstRunNeeded: false, collectionView: 0,
    notebookPage: 'overview', notebookPreviousFocus: null, document: { activeElement: null, getElementById: id => (elements[id] ??= element(id)) },
    ipcRenderer: { send() {} }, cancelSpeechOutput() {}, resetSearchInput() {}, closeSettings() {}, setNavigationPage() {},
    selectNotebookPage() {}, showPane: el => el.classList.add('visible'), hidePane: el => el.classList.remove('visible'),
    refreshVisualActivity() {}, renderTodos() {}, renderNotebookReminders() {}, setStateIdle() {}, clearTimeout() {},
  });
  for (const id of ['notebook-back', 'notebook-btn']) context.document.getElementById(id).focus = () => {};
  vm.runInContext(between('function openNotebook(', 'async function setupNotebookAndSystemControls('), context);
  vm.runInContext('openNotebook()', context);
  assert.equal(animationContainer.inert, true);
  assert.equal(reminderContainer.inert, true);
  vm.runInContext('closeNotebook()', context);
  assert.equal(animationContainer.inert, false);
  assert.equal(reminderContainer.inert, false);
});

test('Linux Settings hides guidance for Windows-only Everything search and the Zira voice', () => {
  const elements = {};
  const get = id => (elements[id] ??= Object.assign(element(id), { closest: () => (elements[id + ' row'] ??= element()) }));
  const document = { getElementById: get, querySelectorAll: () => [] };
  const block = source.slice(source.indexOf('    if (isLinux) {\n        // Same layout'), source.indexOf('    movableToggle = document.getElementById'));
  vm.runInNewContext(block, { isLinux: true, document });
  assert.equal(get('everything-hint').hidden, true);
  assert.equal(get('windows-clock-hint').hidden, true);
  assert.equal(get('windows-clock-toggle row').hidden, true);
  assert.match(html, /<p id="everything-hint" class="setting-hint">File searches can use Everything/);

  const tts = between('function setupTTS(', 'let currentSpeechAudio =');
  const run = (isLinux, names) => {
    const voiceWarning = element('voice-warning');
    vm.runInNewContext(tts + ';setupTTS()', {
      isLinux, voiceWarning, CortanaVoicePolicy, localize, voiceSelect: element(), preferredVoiceName: 'Microsoft Zira', availableVoices: [], currentVoice: null,
      window: { speechSynthesis: { getVoices: () => names.map(name => ({ name, lang: 'en-US' })) } },
      document: { createElement: () => element() }, saveSetting() {}, findDefaultVoice: voices => voices[0], resolveVoice: voices => voices[0],
    });
    return voiceWarning.style.display;
  };
  assert.equal(run(true, ['English (America)']), 'none');
  assert.equal(run(false, ['Microsoft David']), 'block');
  assert.equal(run(false, ['Microsoft Zira']), 'none');
});

test('reorganized Settings keeps every control, skill anchor and spoken reply control intact', () => {
  const settingsHtml = html.slice(html.indexOf('<div id="settings-container"'), html.indexOf('<div id="search-panel-viewport"'));
  const ids = new Set([...settingsHtml.matchAll(/<(?:input|select|textarea|button)\b[^>]*\bid="([^"]+)"/g)].map(m => m[1]));
  for (const id of [
    'orb-skin', 'theme-color-picker', 'use-accent-toggle', 'sidebar-accent', 'home-suggestions',
    'language-select', 'time-format-select', 'idle-greeting-mode-select', 'specific-greeting-select', 'custom-greeting-input',
    'recognition-mode-select', 'speech-input-select', 'refresh-speech-inputs', 'listening-sounds-toggle', 'hey-cortana-toggle',
    'headset-button-toggle', 'headset-fallback-select', 'headset-rfcomm-toggle',
    'tts-engine-select', 'edge-voice-select', 'voice-select', 'preview-eva-voice-btn',
    'speaker-select', 'refresh-speakers', 'listening-speaker-select', 'pitch-slider', 'rate-slider',
    'ring-until-dismissed', 'reminder-sound-setting', 'reminder-sound-browse-setting',
    'search-engine-select', 'everything-toggle', 'everything-port-input', 'weather-city-input', 'weather-units-select',
    'ai-toggle', 'ai-preset-select', 'openai-api-key-input', 'ai-model-input', 'ai-api-url-input', 'ai-system-prompt-input',
    'add-custom-action-btn', 'startup-toggle', 'movable-toggle', 'close-to-tray-toggle', 'assistant-hotkey', 'clear-assistant-hotkey', 'hotkey-listen-toggle',
    'install-update', 'update-button', 'copy-update', 'check-updates-button', 'first-run-replay', 'community-discord',
    'copy-speech-diagnostics', 'reset-voice-btn', 'reset-reminder-sound-btn', 'reset-theme-btn', 'reset-all-btn',
  ]) {
    assert.ok(ids.has(id), 'missing settings control: ' + id);
  }
  for (const skill of ['skill-voice', 'skill-notifications', 'skill-search', 'skill-ai', 'skill-custom']) {
    assert.ok(settingsHtml.includes(`id="${skill}"`), 'missing skill anchor: ' + skill);
  }
  const voiceSection = settingsHtml.slice(settingsHtml.indexOf('id="skill-voice"'), settingsHtml.indexOf('id="skill-notifications"'));
  assert.ok(voiceSection.includes('id="tts-engine-select"'), 'spoken replies should live in Voice');
  assert.ok(voiceSection.includes('id="listening-speaker-select"'), 'listening speaker should live in Voice');
});
