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
  if (process.argv.includes('--original-assets')) {
    assert.equal(await js(`
      const root = document.documentElement;
      const notebook = getComputedStyle(document.querySelector('#notebook-btn .rail-icon'), '::before');
      return root.matches('.classic-rail.classic-symbols.classic-search.classic-music.classic-folder.classic-type.classic-soundlines.classic-tray') &&
        Array.from(document.fonts).filter(face => face.family === 'UI 1607' && face.status === 'loaded').length === 5 &&
        notebook.fontFamily.startsWith('"Cortana 1607"') && notebook.content.includes('\\uEB7F') &&
        getComputedStyle(document.querySelector('#music-note span')).fontFamily.startsWith('"Segoe 1607"') &&
        ['Cortana 1607','Segoe 1607'].every(name => document.fonts.check('20px "' + name + '"'));
    `), true, '1607 symbol fonts and private images');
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
  assert.equal(await js(`
    id('home-suggestions').click(); await pauseTest(200);
    return id('home-example').hidden && !(await cortana.getSettings()).showHomeSuggestions;
  `), true, 'Home switch');
  await js("searchBar.focus(); searchBar.value='cal'; await onSearchInput();");
  await shot('search');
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
