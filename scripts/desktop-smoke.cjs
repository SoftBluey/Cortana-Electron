// Exercise the desktop additions with a disposable profile and deterministic media/search results.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.join(root, '.verification');
fs.mkdirSync(output, { recursive: true });
const classic = process.argv.includes('--classic');
const profile = fs.mkdtempSync(path.join(output, 'desktop-'));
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
  const js = code => win.webContents.executeJavaScript('(async()=>{' + code + '})()');
  const shot = async name => {
    if (!win.isVisible()) win.show();
    await pause(400);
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
    await js("document.documentElement.style.setProperty('--cortana-icon-font', 'Cortana Icons');");
  }
  assert.equal(await js(`
    const symbol = document.querySelector('#music-note span');
    const font = getComputedStyle(symbol).fontFamily;
    const icons = await document.fonts.load('20px "Cortana Icons"', symbol.textContent);
    return icons.length === 1 && font.includes('Cortana Icons') && innerWidth === 392 &&
      innerWidth - symbol.parentElement.getBoundingClientRect().right === ${classic ? 45 : 0};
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
  assert.equal(await js(`
    id('home-suggestions').click(); await pauseTest(200);
    return id('home-example').hidden && !(await cortana.getSettings()).showHomeSuggestions;
  `), true, 'Home switch');
  await js("searchBar.focus(); searchBar.value='cal'; await onSearchInput();");
  await shot('search');
  assert.equal(await js(`
    if (!allPanelItems[0].el.textContent.includes('Calculator')) return false;
    id('search-kind').value='folder'; id('search-kind').onchange(); await pauseTest(100);
    return allPanelItems.length===1 && allPanelItems[0].el.dataset.type==='folder';
  `), true, 'Folder filter');
  await shot('folders');
  await js("hideSearchPanel(); clearSearchBar(); id('music-note').click();");
  await shot('music');
  assert.equal(await js("return document.querySelector('.now-playing-status')?.textContent.includes('Test Player');"), true);
  assert.equal(await js(`
    const toggle = document.querySelectorAll('.track-controls button')[1];
    toggle.focus(); toggle.click();
    for (let i = 0; i < 20 && toggle.isConnected; i++) await pauseTest(75);
    return document.querySelector('.now-playing-status')?.textContent.includes('Paused');
  `), true, 'Pause from card');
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
    openNotebook('collections');showCollection(notebookData.collections[0].id);
    await new Promise(resolve=>setTimeout(resolve,250));
    document.querySelectorAll('.item-reminders button')[1].click();
    await new Promise(resolve=>setTimeout(resolve,150));
    return !(await cortana.getReminders()).length && document.getElementById('home-example').hidden;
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
