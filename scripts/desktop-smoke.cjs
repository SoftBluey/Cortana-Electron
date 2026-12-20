// Exercise the desktop additions with a disposable profile and deterministic media/search results.
const { app, BrowserWindow, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.join(root, '.verification');
fs.mkdirSync(output, { recursive: true });
const classic = process.argv.includes('--classic');
const profile = fs.mkdtempSync(path.join(output, 'desktop-'));
if (process.argv.includes('--bundled-icons') || process.argv.includes('--installed-fonts')) {
  process.env.CORTANA_1607_ASSETS = profile;
} else {
  delete process.env.CORTANA_1607_ASSETS;
}
app.setPath('userData', profile);
app.setAppPath(root);
app.setLoginItemSettings = () => { throw Error('Unexpected startup registration'); };
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
  language: 'en', firstRunComplete: true, firstRunRelease: 'tour-v2', isMovable: !classic, openAtLogin: false,
  heyCortana: false, listeningSounds: false, interfaceRelease: 8, ttsEngine: 'system',
}));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
require('../main.js');
app.whenReady().then(async () => {
  await pause(2900);
  const win = BrowserWindow.getAllWindows()[0];
  // A background test must not dismiss the classic panel when the desktop user changes focus.
  if (classic) win.removeAllListeners('blur');
  win.show(); win.focus(); win.webContents.setBackgroundThrottling(false);
  const expected = classic ? require('../lib/classic-bounds').classicWindowBounds(screen.getDisplayMatching(win.getBounds()))
    : { width: 392, height: 640 };
  const js = code => win.webContents.executeJavaScript('(async()=>{' + code + '})()');
  const shot = async name => {
    if (!win.isVisible()) win.show();
    await pause(['music', 'web'].includes(name) ? 1050 : 400);
    // The Windows compositor can drop a frame as the desktop changes focus.
    for (let attempt = 0; ; attempt++) {
      try {
        const frame = await win.webContents.capturePage(undefined, { stayAwake: true, stayHidden: true });
        assert.ok(!frame.isEmpty(), name);
        fs.writeFileSync(path.join(profile, name + '.png'), frame.toPNG());
        return;
      } catch (error) {
        if (attempt >= 2 || !/UnknownVizError/.test(error.message)) throw error;
        win.webContents.invalidate();
        await pause(250);
      }
    }
  };
  console.log('Evidence', profile);
  if (process.argv.includes('--probe-player')) {
    console.log('Player probe', await js(`
      const s = await cortana.mediaNowPlaying();
      return {success:s.success,session:!!s.hasSession,named:!!(s.playerName||formatPlayerName(s.player)),track:!!s.track?.title,art:!!s.track?.artwork};
    `));
  }
  if (process.argv.includes('--bundled-icons')) {
    assert.equal(await js("return document.documentElement.matches('.classic-rail,.classic-symbols,.classic-music,.classic-folder');"), false);
  }
  if (process.argv.includes('--installed-fonts')) {
    assert.equal(await js("return document.documentElement.matches('.classic-symbols:not(.classic-folder,.classic-music,.classic-tray,.classic-type)');"),
      true, 'The system’s Segoe MDL2 face loads without a local pack');
  }
  if (!process.argv.includes('--bundled-icons') && !process.argv.includes('--installed-fonts')) {
    assert.equal(await js(`
      const root = document.documentElement;
      const notebook = getComputedStyle(document.querySelector('#notebook-btn .rail-icon'), '::before');
      return root.matches('.classic-rail.classic-symbols.classic-search.classic-music.classic-folder.classic-type.classic-soundlines.classic-tray') &&
        Array.from(document.fonts).filter(face => face.family === 'UI 1607' && face.status === 'loaded').length === 5 &&
        notebook.fontFamily.startsWith('"Cortana 1607"') && notebook.content.includes('\\uEB7F') &&
        getComputedStyle(document.querySelector('#music-note span')).fontFamily.startsWith('"Segoe 1607"') &&
        ['Cortana 1607','Segoe 1607'].every(name => document.fonts.check('20px "' + name + '"'));
    `), true, '1607 text, symbol fonts and images');
  }
  assert.equal(await js(`
    const input = document.querySelector('.search-container');
    const mic = document.getElementById('mic-icon');
    if (input.offsetWidth !== innerWidth || input.offsetHeight !== 40 || document.getElementById('search-icon').offsetWidth !== 24 ||
        document.getElementById('search-icon').offsetLeft !== 8 || getComputedStyle(searchBar).paddingLeft !== '36px' ||
        micBtn.offsetWidth !== 40 || getComputedStyle(mic).fontSize !== '16px' ||
        mic.textContent !== '\\uE720' || !(await document.fonts.load('16px "Cortana Icons"', mic.textContent)).length) return false;
    const symbol = document.querySelector('#music-note span');
    const font = getComputedStyle(symbol).fontFamily;
    const icons = await document.fonts.load('20px "Cortana Icons"', symbol.textContent);
    return icons.length === 1 && font.includes('Cortana Icons') && innerWidth === ${expected.width} && innerHeight === ${expected.height} &&
      innerWidth - symbol.parentElement.getBoundingClientRect().right === ${classic ? 48 : 0};
  `), true, 'Content width, music icon font and caption clearance');
  await js(`
    window.id = key => document.getElementById(key);
    window.pauseTest = ms => new Promise(resolve => setTimeout(resolve, ms));
    speak = (text, done) => done?.();
    Audio.prototype.play = async () => {};
    window.mockDesktop = () => {
      const invoke = ipcRenderer.invoke.bind(ipcRenderer);
      let status = 4;
      ipcRenderer.invoke = async (channel, ...args) => {
        if (channel === 'media-now-playing') return { success:true, hasSession:true, player:'Fixture.Player', playerName:'Test Player', playbackStatus:status,
          track:{ title:'Here Comes the Sun', artist:'The Beatles', album:'Abbey Road' } };
        if (channel === 'search-web') return { success:true, results:[
          {title:'Windows 10 desktop tips',url:'https://example.org/desktop',snippet:'Find your documents, photos, and music from the taskbar.'},
          {title:'Cortana and the Anniversary Update',url:'https://example.org/windows/1607',snippet:'Ask a question or type a command. <b>Plain text</b>'},
        ] };
        if (channel === 'media-control') { status = args[0] === 'pause' ? 5 : 4; return {success:true}; }
        if (channel === 'search-applications') return ['Calculator','Calendar'];
        if (channel === 'get-application-icon') return args[0] === 'Calculator' ? cortanaIcon : null;
        if (channel === 'search-files') return [{folder:true,name:'Calculations',path:'/Documents/Calculations'},
          {name:'Calendar.pdf',path:'/Documents/Calendar.pdf'}];
        if (channel === 'search-suggestions') return ['calculator online'];
        if (channel === 'install-update') { window.installVersion = args[0]; return false; }
        return invoke(channel,...args);
      };
    };
    mockDesktop();
  `);
  await shot('home');
  const dragText = async selector => {
    const points = await js(`
      window.getSelection().removeAllRanges();
      const text = document.querySelector(${JSON.stringify(selector)}).firstChild;
      const range = document.createRange();
      range.selectNodeContents(text);
      const { left, right, top, height } = range.getClientRects()[0];
      const y = Math.round(top + height / 2);
      return [{ x: Math.floor(left), y }, { x: Math.ceil(right), y }];
    `);
    const [start, end] = points;
    const send = (type, point, pressed = false) => win.webContents.sendInputEvent({
      type, ...point, button: 'left', clickCount: 1, modifiers: pressed ? ['leftButtonDown'] : [],
    });
    send('mouseMove', start);
    send('mouseDown', start);
    send('mouseMove', { x: Math.round((start.x + end.x) / 2), y: start.y }, true);
    send('mouseMove', end, true);
    send('mouseUp', end);
    await pause(100);
    return js('return window.getSelection().toString();');
  };
  assert.equal(await dragText('.idle-greeting'), '', 'A real drag cannot highlight the Home greeting');
  await js("setStateActive(); displayAndSpeak('Copy this reply.', () => {});");
  await pause(400);
  assert.equal(await dragText('.assistant-reply'), 'Copy this reply.', 'A real drag selects answer text');
  await js("document.addEventListener('copy', event => { event.preventDefault(); window.testCopiedReply = window.getSelection().toString(); }, { once: true });");
  win.webContents.copy();
  await pause(100);
  assert.equal(await js('return window.testCopiedReply;'), 'Copy this reply.', 'The reply selection reaches the native copy action');
  await js(`
    window.getSelection().removeAllRanges();
    setStateIdle();
    searchBar.value = 'Editable text';
    searchBar.focus();
  `);
  for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'A', modifiers: ['control'] });
  await pause(100);
  assert.equal(await js('return searchBar.value.slice(searchBar.selectionStart, searchBar.selectionEnd);'), 'Editable text',
    'The search field still supports keyboard selection');
  await js('searchBar.blur(); clearSearchBar(); hideSearchPanel(); setStateIdle();');
  await js("openNotebook('notes'); const notes = id('notebook-notes-text'); notes.value = 'Notebook draft'; notes.focus();");
  for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'A', modifiers: ['control'] });
  await win.webContents.insertText('Edited note');
  assert.equal(await js("return id('notebook-notes-text').value;"), 'Edited note', 'Notebook notes still support selection and replacement');
  await js('closeNotebook({ immediate: true });');
  assert.equal(await js(`
    setSearchFilter('setting');
    searchBar.value = isLinux ? 'settings' : 'display';
    await onSearchInput();
    const icon = searchPanel.querySelector('[data-type=setting] .search-panel-item-icon');
    const ok = icon?.textContent === '\\uE713' && getComputedStyle(icon).fontSize === '32px' &&
      getComputedStyle(icon).fontFamily.includes('Cortana Icons');
    clearSearchBar();
    hideSearchPanel();
    return ok;
  `), true, 'Settings results use the same full-size glyph as the sidebar');
  if (!classic) {
    win.setContentSize(368, 480);
    await js("document.querySelector('.idle-greeting').textContent = 'Hello! ' + 'A'.repeat(160);");
    await shot('home-short');
    assert.equal(await js(`
      contentWrapper.scrollTop = contentWrapper.scrollHeight;
      return contentWrapper.scrollTop > 0 && contentWrapper.scrollWidth === contentWrapper.clientWidth &&
        id('home-tips').getBoundingClientRect().bottom <= id('home-actions').getBoundingClientRect().top;
    `), true, 'Short windows can scroll through long custom greetings without covering search');
    win.setContentSize(expected.width, expected.height);
    await js("document.querySelector('.idle-greeting').textContent = getIdleMessage(); contentWrapper.scrollTop = 0;");
    await pause(350);
  }
  assert.equal(await js(`
    const tiles = [...id('home-scopes').children];
    if (tiles.map(b => b.dataset.filter).join() !== 'app,file,web') return false;
    for (const tile of tiles) {
      const type = tile.dataset.filter;
      if (type === 'web' && !navigator.onLine) continue;
      tile.click();
      if (!tile.offsetWidth || document.activeElement !== searchBar || searchBar.placeholder !== tile.title) return false;
      searchBar.value = 'cal';
      await onSearchInput();
      if (!allPanelItems.length || allPanelItems.some(item => item.el.dataset.type !== type)) return false;
      searchBar.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}));
      if (searchFilter || searchBar.value || document.querySelector('[data-filter][aria-pressed=true]')) return false;
    }
    tiles[0].click();
    tiles[0].click();
    return !searchFilter && searchBar.placeholder === 'Type here to search';
  `), true, 'Home categories share the search filters and clear with Escape or a second click');
  await js("id('home-tips').querySelector('summary').click();");
  await shot('tips');
  assert.equal(await js(`
    const tips = [...id('home-commands').querySelectorAll('button')].filter(b => b.offsetWidth);
    if (tips.length !== new Set(tips.map(b => b.dataset.query)).size ||
        !tips.every(b => wouldCommandMatch(b.dataset.query))) return false;
    contentWrapper.scrollTop = contentWrapper.scrollHeight;
    if (tips.at(-1).getBoundingClientRect().bottom > id('home-actions').getBoundingClientRect().top) return false;
    tips.find(b => b.dataset.query === 'What can you do?').click();
    await pauseTest(350);
    return resultsDisplay.textContent.includes('show me my day') && !id('home-actions').offsetWidth;
  `), true, 'Tips offer distinct commands and open a real answer');
  await shot('answer');
  await js(`
    displayAndSpeak('A long answer. '.repeat(90) + '\\n' + 'x'.repeat(160) + ' End.', () => {}, { showWebLink:true });
    await pauseTest(350);
  `);
  assert.equal(await js(`
    const reply = resultsDisplay.firstElementChild;
    if (reply.scrollWidth > reply.clientWidth || resultsDisplay.scrollHeight > resultsDisplay.clientHeight ||
        contentWrapper.scrollHeight <= contentWrapper.clientHeight || contentWrapper.scrollTop) return false;
    contentWrapper.scrollTop = contentWrapper.scrollHeight;
    const bottom = contentWrapper.getBoundingClientRect().bottom;
    return reply.getBoundingClientRect().bottom <= bottom && id('web-link').getBoundingClientRect().bottom <= bottom &&
      bottom <= document.querySelector('.search-container').getBoundingClientRect().top;
  `), true, 'The last line of a long reply and its web link scroll above the input');
  await shot('answer-end');
  await js("id('navigation-home').click(); await pauseTest(350);");
  assert.equal(await js(`
    if (contentWrapper.scrollTop || id('home-tips').open) return false;
    id('notebook-btn').click();
    const open = () => document.querySelector('[data-page="reminders"]').click();
    open();
    id('notebook-back').click();
    if (id('reminder-tools').offsetHeight) return false;
    open();
    const bar = id('reminder-tools');
    const sidebar = id('notebook-sidebar');
    const anchored = () => Math.abs(bar.getBoundingClientRect().bottom - sidebar.getBoundingClientRect().bottom) < 1;
    if (!anchored()) return false;
    const start = performance.now();
    while (performance.now() - start < 400) {
      await new Promise(requestAnimationFrame);
      if (!anchored()) return false;
    }
    return id('notebook-reminder-list').textContent.includes('No upcoming reminders.');
  `), true, 'Reminder actions stay at the bottom through interrupted navigation and every entrance frame');
  await shot('reminders-empty');
  await js(`
    const invoke = ipcRenderer.invoke;
    try {
      ipcRenderer.invoke = async key => key === 'get-reminders' ? Array.from({length:12}, (_, i) => ({
        id: i, text: i ? 'Check the shopping list' : 'Call Jo about the weekend plans ' + 'x'.repeat(50),
        time: new Date(Date.now() + (i+1)*3600000).toISOString(), recurrence: i ? null : 'weekly'
      })) : invoke(key);
      await renderNotebookReminders();
    } finally { ipcRenderer.invoke = invoke; }
  `);
  await shot('reminders');
  assert.equal(await js(`
    const scroller = document.querySelector('.notebook-content');
    scroller.scrollTop = scroller.scrollHeight;
    if (!scroller.scrollTop || scroller.scrollWidth > scroller.clientWidth ||
        !id('notebook-reminder-list').textContent.includes('weekly') ||
        id('notebook-reminder-list').getBoundingClientRect().bottom > id('reminder-tools').getBoundingClientRect().top) return false;
    id('notebook-add-reminder').click();
    const ready = reminderContainer.classList.contains('visible') && document.activeElement === reminderTextInput;
    reminderCancelBtn.click();
    await pauseTest(400);
    return ready && id('home-actions').offsetHeight > 0;
  `), true, 'Long reminders scroll clear of Add reminder, which opens the focused editor');
  const hoverMic = async () => {
    win.webContents.sendInputEvent({ type:'mouseMove', x:expected.width-20, y:expected.height-20 });
    await pause(150);
  };
  await hoverMic();
  assert.equal(await js(`
    const button = getComputedStyle(micBtn);
    return button.backgroundColor !== 'rgb(51, 51, 51)' && button.boxShadow !== 'none';
  `), true, 'Tray microphone has a tinted hover border');
  await js("searchBar.focus();");
  await hoverMic();
  assert.equal(await js(`
    const swatch = document.createElement('span');
    swatch.style.color = 'var(--primary-color)';
    document.body.append(swatch);
    const accent = getComputedStyle(swatch).color;
    swatch.remove();
    return getComputedStyle(micBtn).backgroundColor === accent &&
      getComputedStyle(document.querySelector('#mic-icon')).color === 'rgb(255, 255, 255)' &&
      getComputedStyle(micBtn).boxShadow === 'none';
  `), true, 'Focused microphone uses a solid hover fill');
  await shot('mic-hover');
  win.webContents.sendInputEvent({ type:'mouseMove', x:100, y:100 });
  await js("searchBar.blur();");
  assert.equal(await js(`
    const nav = id('cortana-navigation');
    const theme = themeColor;
    const before = getComputedStyle(nav).backgroundColor;
    id('sidebar-accent').click();
    for (let i=0; i<30 && id('sidebar-accent').disabled; ++i) await pauseTest(50);
    return before === 'rgb(16, 16, 16)' && theme === themeColor &&
      before !== getComputedStyle(nav).backgroundColor && (await cortana.getSettings()).useSidebarAccent;
  `), true, 'Sidebar accent is independent of the orb');
  await shot('accent');
  await js(`
    await showSettingsUI();
    id('headset-button-toggle').closest('.setting-item').scrollIntoView({block:'start'});
  `);
  await shot('headset');
  assert.equal(await js(`
    const setup = id('headset-rfcomm-setup');
    const undo = id('headset-rfcomm-revert');
    const help = setup.previousElementSibling;
    help.open = true;
    help.scrollIntoView({ block: 'start' });
    setup.focus({ preventScroll: true });
    const state = await cortana.headsetRfcommSetup('linux-status');
    return help.open && setup === document.activeElement &&
      (isLinux ? undo.hidden === !state.configured : !state.success && undo.hidden);
  `), true, 'Headset help and setup are accessible without changing the Bluetooth profile');
  await shot('headset-setup');
  assert.equal(await js(`
    const toggle = id('headset-button-toggle');
    const direct = id('headset-rfcomm-toggle');
    const output = id('listening-speaker-select');
    if (!toggle.checked || direct.checked || !output.options.length || output.value) return false;
    for (const enabled of [false, true]) {
      toggle.click();
      for (let i = 0; i < 50 && (await cortana.getHeadsetButtonStatus()).enabled !== enabled; ++i) await pauseTest(40);
      if ((await cortana.getSettings()).headsetAssistantButton !== enabled ||
          (await cortana.getHeadsetButtonStatus()).enabled !== enabled) return false;
    }
    return !(await cortana.getHeadsetButtonStatus()).rfcommActive;
  `), true, 'Voice settings persist headset controls and leave direct Bluetooth off');
  await js(`
    id('home-suggestions').closest('.setting-item').scrollIntoView({ block: 'start' });
    id('home-suggestions').focus({preventScroll:true});
  `);
  await shot('switches');
  assert.equal(await js(`
    const pane = document.querySelector('.settings-content');
    return pane.scrollWidth <= pane.clientWidth && [...pane.querySelectorAll('.toggle-switch')].every(toggle => {
      if (!toggle.offsetWidth) return true;
      const input = toggle.querySelector('input');
      const track = toggle.querySelector('.slider').getBoundingClientRect();
      const label = toggle.previousElementSibling.getBoundingClientRect();
      return track.width === 44 && track.height === 20 && label.bottom <= track.top &&
        Math.abs(label.left - track.left) < 1 && getComputedStyle(toggle, '::after').content.includes(input.checked ? 'On' : 'Off');
    });
  `), true, 'Switch tracks and state labels fit below their captions');
  for (const type of ['keyDown','keyUp']) win.webContents.sendInputEvent({type, keyCode:'Space'});
  assert.equal(await js(`
    for (let i=0; i<50 && !id('home-example').hidden; ++i) await pauseTest(40);
    const off = getComputedStyle(id('home-suggestions').parentElement, '::after').content.includes('Off');
    closeSettings();
    await pauseTest(350);
    return off && id('home-example').hidden && id('home-tips').hidden && id('home-scopes').offsetWidth > 0 &&
      !(await cortana.getSettings()).showHomeSuggestions;
  `), true, 'Space toggles the Home switch, changes its state label and saves the setting');
  await js("searchBar.focus(); searchBar.value='cal'; await onSearchInput();");
  await shot('search');
  assert.equal(await js(`
    await document.fonts.ready;
    const buttons = document.querySelectorAll('#search-filters button');
    return buttons.length === 8 && Array.from(buttons).every(button => {
      const visible = Array.from(button.children).filter(span => span.offsetWidth && span.offsetHeight);
      if (visible.length !== 1) return false;
      const [icon] = visible;
      if (icon.querySelector('svg')) return true;
      const font = getComputedStyle(icon).fontFamily;
      return /Cortana Icons|Segoe 1607|Search 1607/.test(font) &&
        document.fonts.check('16px ' + font, icon.textContent);
    });
  `), true, 'Each search filter shows one icon with an icon font or SVG');
  assert.equal(await js(`
    const view = getComputedStyle(id('search-panel-viewport'));
    if (document.documentElement.classList.contains('classic-symbols') &&
        getComputedStyle(document.querySelector('.search-input-wrapper'),'::before').color !== 'rgb(43, 43, 43)') return false;
    if (id('mic-btn').offsetWidth || id('app-container').offsetHeight !== innerHeight ||
        id('search-filters').getBoundingClientRect().bottom !== document.querySelector('.search-container').getBoundingClientRect().top) return false;
    return view.visibility === 'visible' && view.transform === 'none' &&
      (matchMedia('(prefers-reduced-motion: reduce)').matches || view.transitionDuration.startsWith('0.3s'));
  `), true, 'Search reaches its final position');
  assert.equal(await js(`
    if (!allPanelItems[0].el.textContent.includes('Calculator')) return false;
    const [app, fallback] = searchPanel.querySelectorAll('[data-type=app] .search-panel-item-icon');
    if (app.querySelector('img')?.offsetWidth !== 32 || getComputedStyle(app, '::before').content !== 'none' ||
        fallback.querySelector('img') || !fallback.textContent) return false;
    document.querySelector('[data-filter="folder"]').click(); await pauseTest(100);
    return allPanelItems.length===1 && allPanelItems[0].el.dataset.type==='folder';
  `), true, 'Folder filter');
  await shot('folders');
  assert.equal(await js(`
    const panel = id('search-panel-viewport');
    hideSearchPanel();
    clearSearchBar();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const slide = panel.getAnimations().find(a => a.transitionProperty === 'transform');
      if (!slide || slide.effect.getTiming().duration !== 300) return false;
      slide.pause();
      slide.currentTime = 150;
      const y = new DOMMatrix(getComputedStyle(panel).transform).m42;
      if (Math.abs(y - innerHeight * .75) > 2) return false;
      slide.finish();
    }
    return panel.inert;
  `), true, 'Clearing slides the results through three quarters of the full height at 150 ms');
  await js("id('music-note').click();");
  await shot('music');
  assert.equal(await js(`
    const art = document.querySelector('.now-playing-art-wrap');
    return art.offsetWidth === 114 && art.offsetHeight === 114 &&
      document.querySelector('.now-playing-album').textContent === 'on Abbey Road' &&
      document.querySelector('.now-playing-artist').textContent === 'by The Beatles';
  `), true, 'Album, artist and art tile');
  assert.equal(await js("return document.querySelector('.now-playing-status')?.textContent.includes('Test Player');"), true);
  assert.equal(await js(`
    const toggle = document.querySelectorAll('.track-controls button')[1];
    toggle.focus(); toggle.click();
    for (let i = 0; i < 20 && toggle.isConnected; i++) await pauseTest(75);
    return document.querySelector('.now-playing-status')?.textContent.includes('Paused');
  `), true, 'Pause from card');
  assert.equal(await js(`
    const original = ipcRenderer.invoke;
    let finish;
    ipcRenderer.invoke = (key,...args) => key === 'media-now-playing'
      ? new Promise(resolve => { finish = resolve; }) : original(key,...args);
    document.querySelector('.music-action').click();
    document.querySelector('.music-action').click();
    ipcRenderer.invoke = original;
    finish({success:true,hasSession:true,playerName:'Stale'});
    await pauseTest(60);
    return !document.querySelector('.now-playing-card') && animationContainer.className === 'idle';
  `), true, 'Cancelled music checks cannot replace Home');
  await js(`
    searchBar.blur();
    setStateActive();
    await performWebSearch('desktop tips');
  `);
  await shot('web');
  assert.equal(await js(`
    const item = document.querySelector('.search-result-item');
    return item?.children[1].className === 'search-result-url' &&
      !document.querySelector('.search-result-snippet b') && searchBar.placeholder === 'desktop tips';
  `), true, 'Web captions remain text and show the current query');
  assert.equal(await js(`
    const query = 'Windows 10\\n' + 'a very long search '.repeat(18) + 'last word';
    searchBar.value = query;
    autoResizeSearchBar();
    if (searchBar.offsetHeight <= 40) return false;
    const invoke = ipcRenderer.invoke;
    let sent;
    try {
      ipcRenderer.invoke = (channel, ...args) => {
        if (channel === 'search-web') sent = args[0];
        return invoke(channel, ...args);
      };
      await performWebSearch(query);
    } finally { ipcRenderer.invoke = invoke; }
    const style = getComputedStyle(searchBar, '::placeholder');
    return sent === query && searchBar.offsetHeight === 40 && searchBar.scrollHeight <= searchBar.clientHeight &&
      style.textOverflow === 'ellipsis' && style.whiteSpace === 'nowrap' && !searchBar.placeholder.includes('\\n');
  `), true, 'Long requests reach search intact and the submitted caption fits one line');
  await shot('long-query');
  await js(`
    setStateIdle();
    await handleCollectionCommand('create a recipes collection');
    await handleCollectionCommand('save Banana bread to my recipes collection');
    processQuery('remind me about banana bread in my recipes collection tomorrow at 5 pm');
    await pauseTest(200);
  `);
  await shot('form');
  assert.equal(await js(`
    if (reminderTextInput.value!=='Banana bread' || !reminderTimeInput.value) return false;
    await onSaveReminder();
    return (await cortana.getReminders())[0]?.collectionItem?.itemId === notebookData.collections[0].items[0].id;
  `), true, 'Voice request linked to item');
  await js("openNotebook('collections');showCollection(notebookData.collections[0].id);");
  await shot('collection');
  assert.equal(await js(`
    document.querySelector('.item-reminders button').click();
    reminderTextInput.value='Bake banana bread';await onSaveReminder();
    const saved=await cortana.getReminders();
    return saved.length===1 && saved[0].text==='Bake banana bread' && !!saved[0].collectionItem;
  `), true, 'Edit reminder');
  const [stored] = JSON.parse(fs.readFileSync(path.join(profile, 'reminders.json'), 'utf8'));
  assert.ok(stored.collectionItem?.itemId && stored.collectionItem?.collectionId && stored.text === 'Bake banana bread');
  win.webContents.reload();
  await pause(2800);
  assert.equal(await js(`
    if (!document.getElementById('sidebar-accent').checked || !document.documentElement.classList.contains('sidebar-accent')) return false;
    document.getElementById('sidebar-accent').click();
    openNotebook('collections');showCollection(notebookData.collections[0].id);
    await new Promise(resolve=>setTimeout(resolve,250));
    document.querySelectorAll('.item-reminders button')[1].click();
    await new Promise(resolve=>setTimeout(resolve,150));
    return !(await cortana.getReminders()).length && document.getElementById('home-example').hidden &&
      !document.documentElement.classList.contains('sidebar-accent') && !(await cortana.getSettings()).useSidebarAccent;
  `), true, 'Remove reminder after reload');
  await js(`
    closeNotebook({immediate:true}); setStateIdle();
    ipcRenderer.emit('trigger-enter-animation', {}, {timeSinceHidden: 1000});
    ipcRenderer.emit('update-status', {}, {available:true, currentVersion:'9.1.0', remoteVersion:'99.0.0'});
  `);
  await shot('update');
  assert.equal(await js(`
    const button = document.getElementById('update-install');
    if (isLinux) return button.hidden;
    ipcRenderer.invoke = async (channel,version) => { window.installVersion=version; return false; };
    await button.onclick();
    return !button.hidden && !button.disabled && window.installVersion==='99.0.0' && !document.getElementById('update-hint').hidden;
  `), true, 'Platform update actions');
  console.log('Desktop checks passed');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
setTimeout(() => app.exit(1), 45000).unref();
