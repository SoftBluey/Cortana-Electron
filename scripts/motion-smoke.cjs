// Samples actual rendered navigation frames with a disposable, microphone-free profile.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const output = path.join(root, '.verification');
fs.mkdirSync(output, { recursive: true });
const classic = process.argv.includes('--classic');
const baseline = process.argv.includes('--baseline');
const label = process.argv.find(arg => arg.startsWith('--label='))?.slice(8) ||
  `motion-${classic ? 'classic' : 'movable'}${baseline ? '-before' : ''}`;
if (!/^[\w.-]+$/.test(label)) throw new Error('Use a simple report label');
app.setPath('userData', fs.mkdtempSync(path.join(output, 'motion-profile-')));
app.setAppPath(root);
app.setLoginItemSettings = () => {};
fs.writeFileSync(path.join(app.getPath('userData'), 'settings.json'), JSON.stringify({
  firstRunComplete: true, firstRunRelease: 'tour-v2', openAtLogin: false, heyCortana: false, isMovable: !classic, ttsEngine: 'system', listeningSounds: false, interfaceRelease: 8,
}));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
require('../main.js');
app.whenReady().then(async () => {
  try {
    for (let i = 0; i < 100 && !BrowserWindow.getAllWindows()[0]; i++) await delay(100);
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) throw new Error('No application window');
    await delay(6000);
    win.show(); win.focus();
    const samples = await win.webContents.executeJavaScript(`(async () => {
      closeNotebook({immediate:true}); closeSettings(true); setStateIdle();
      collapseNavigation();
      const frames = [];
      void showSettingsUI();
      const start = performance.now();
      while (performance.now() - start < 450) {
        const pane = settingsContainer.getBoundingClientRect();
        const back = document.getElementById('settings-back-btn').getBoundingClientRect();
        const rail = document.querySelector('#settings-btn .rail-icon').getBoundingClientRect();
        const content = document.querySelector('.settings-main-content').getBoundingClientRect();
        frames.push({ms:performance.now()-start, paneX:pane.x, backX:back.x, railX:rail.x, contentX:content.x,
          scrollX:document.documentElement.scrollLeft, paneScrollX:settingsContainer.scrollLeft,
          animations:settingsContainer.getAnimations({subtree:true}).map(animation => ({
            target:animation.effect.target.id || animation.effect.target.className,
            frames:animation.effect.getKeyframes().map(frame => ({transform:frame.transform,opacity:frame.opacity}))
          }))});
        await new Promise(requestAnimationFrame);
      }
      return frames;
    })()`);
    const range = field => Math.max(...samples.map(frame => frame[field])) - Math.min(...samples.map(frame => frame[field]));
    const results = { label, frames: samples, displacement: {pane:range('paneX'),back:range('backX'),rail:range('railX')} };
    fs.writeFileSync(path.join(output, `${label}.json`), JSON.stringify(results, null, 2));
    fs.writeFileSync(path.join(output, `${label}.png`), (await win.webContents.capturePage()).toPNG());
    if (!baseline && (results.displacement.pane > 0.1 || results.displacement.back > 0.1 || results.displacement.rail > 0.1 || samples.some(frame => frame.scrollX || frame.paneScrollX))) {
      throw new Error(`Navigation moved stationary controls: ${JSON.stringify(results.displacement)}`);
    }
    if (!baseline) {
      const navigation = await win.webContents.executeJavaScript(`(async () => {
        const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
        const rail = document.getElementById('cortana-navigation');
        collapseNavigation(); await wait(200);
        if (document.elementFromPoint(100,24)?.closest('#cortana-navigation')) return {stage:'collapsed hit area'};
        document.getElementById('navigation-toggle').click(); await wait(350);
        if (!document.elementFromPoint(100,24)?.closest('#cortana-navigation')) return {stage:'expanded hit area'};
        closeSettings(true);
        void showSettingsUI();
        const body = document.querySelector('.settings-main-content');
        const first = body.getAnimations()[0];
        void showSettingsUI();
        if (first !== body.getAnimations()[0]) return {stage:'repeat restarted entrance'};
        const backX = document.getElementById('settings-back-btn').getBoundingClientRect().x;
        const titleX = document.querySelector('#settings-container h1').offsetLeft;
        openNotebook();
        const back = document.getElementById('notebook-back');
        if (back.getBoundingClientRect().x !== backX || document.getElementById('notebook-title').offsetLeft !== titleX) return {stage:'shared header alignment'};
        selectNotebookPage('notes');
        const notebookBody = document.querySelector('.notebook-body');
        const forward = notebookBody.getAnimations()[0];
        selectNotebookPage('notes');
        if (forward !== notebookBody.getAnimations()[0]) return {stage:'same page restarted entrance'};
        await wait(50);
        const before = notebookBody.getBoundingClientRect().x;
        selectNotebookPage('about');
        const after = notebookBody.getBoundingClientRect().x;
        if (Math.abs(before-after) > 0.1) return {stage:'interrupted motion jumped',before,after};
        closeNotebook(); openNotebook();
        await wait(400);
        if (document.getElementById('notebook-sidebar').hidden || back.getBoundingClientRect().x !== backX || rail.scrollLeft || document.documentElement.scrollLeft) return {stage:'rapid reopen or scroll'};
        return true;
      })()`);
      if (navigation !== true) throw new Error(`Navigation regression: ${JSON.stringify(navigation)}`);
      results.navigation = true;
      const exits = await win.webContents.executeJavaScript(`(async () => {
        const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
        const moved = el => new DOMMatrixReadOnly(getComputedStyle(el).transform);
        const firstTransform = el => el.getAnimations()[0]?.effect.getKeyframes()[0].transform;
        const lastTransform = el => el.getAnimations()[0]?.effect.getKeyframes().at(-1).transform;
        const notebook = document.getElementById('notebook-sidebar');
        const notebookBody = notebook.querySelector('.notebook-body');
        const settingsBody = settingsContainer.querySelector('.settings-main-content');

        selectNotebookPage('notes');
        await wait(370);
        document.getElementById('notebook-back').click();
        if (notebookPage !== 'overview' || firstTransform(notebookBody) !== 'translateX(-40px)') return {stage:'Notebook parent enters from the left'};
        await wait(370);
        document.getElementById('notebook-back').click();
        if (lastTransform(notebookBody) !== 'translateX(40px)' || notebook.hidden || !notebook.inert) return {stage:'Notebook stays visible and inert during its exit'};
        await wait(78);
        if (moved(notebookBody).m41 <= 0 || notebook.hidden) return {stage:'Notebook did not visibly move right'};
        await wait(170);
        if (!notebook.hidden) return {stage:'Notebook exit did not settle'};

        await showSettingsUI();
        await wait(370);
        showCustomActionForm();
        await wait(240);
        document.getElementById('settings-back-btn').click();
        if (firstTransform(settingsBody) !== 'translateX(-40px)' || customActionFormContainer.classList.contains('visible')) return {stage:'Settings parent enters from the left'};
        await wait(370);
        document.getElementById('settings-back-btn').click();
        if (lastTransform(settingsBody) !== 'translateX(40px)' || settingsContainer.hidden || !settingsContainer.inert) return {stage:'Settings Back did not start exit'};
        await wait(78);
        if (moved(settingsBody).m41 <= 0 || settingsContainer.hidden) return {stage:'Settings did not visibly move right'};
        await wait(170);
        if (!settingsContainer.hidden) return {stage:'Settings exit did not settle'};
        await showSettingsUI();
        await wait(370);
        document.getElementById('navigation-home').click();
        if (lastTransform(settingsBody) !== 'translateX(40px)') return {stage:'Home skipped the Settings exit'};

        const alert = document.getElementById('cortana-alert');
        const makeAlert = id => ({ alert: { id, kind:'timer', label:'Motion fixture ' + id, played:true }, waiting:0 });
        renderAlert(makeAlert('first'));
        await wait(330);
        renderAlert({ alert:null, waiting:0 });
        if (!alert.inert || alert.hidden || !alert.getAnimations().some(item => item.animationName === 'alertExit')) return {stage:'Alert exit did not start'};
        await wait(78);
        if (moved(alert).m42 <= 0 || alert.hidden) return {stage:'Alert did not visibly move down'};
        renderAlert(makeAlert('second'));
        await wait(330);
        if (alert.hidden || alert.inert) return {stage:'An interrupted alert exit hid the new alert'};
        renderAlert(makeAlert('queued'));
        if (!alert.inert || !alert.getAnimations().some(item => item.animationName === 'alertExit') ||
            document.getElementById('cortana-alert-label').textContent !== 'Motion fixture second') return {stage:'Queued alert skipped the outgoing card'};
        await wait(240);
        if (alert.hidden || alert.inert ||
            document.getElementById('cortana-alert-label').textContent !== 'Motion fixture queued') return {stage:'Queued alert did not replace the old card'};
        renderAlert({ alert:null, waiting:0 });
        await wait(240);
        return alert.hidden || {stage:'Alert exit did not settle'};
      })()`);
      if (exits !== true) throw new Error(`Exit motion regression: ${JSON.stringify(exits)}`);
      results.exitMotion = true;
      await win.webContents.debugger.attach('1.3');
      await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'reduce'}]});
      const reduced = await win.webContents.executeJavaScript(`(async () => {
        closeSettings(true); openNotebook(); selectNotebookPage('notes');
        const notebook = document.getElementById('notebook-sidebar');
        if (notebook.getAnimations({subtree:true}).some(animation => animation.playState === 'running')) return false;
        await showSettingsUI();
        if (settingsContainer.getAnimations({subtree:true}).some(animation => animation.playState === 'running') || !notebook.hidden || settingsContainer.hidden) return false;
        closeSettings();
        const alert = document.getElementById('cortana-alert');
        renderAlert({alert:{id:'reduced',kind:'timer', label:'Reduced motion',played:true}, waiting:0});
        renderAlert({alert:null,waiting:0});
        return settingsContainer.hidden && alert.hidden && !alert.getAnimations().length;
      })()`);
      await win.webContents.debugger.detach();
      if (!reduced) throw new Error('Reduced-motion navigation animated');
      results.reducedMotion = true;
      fs.writeFileSync(path.join(output, `${label}.json`), JSON.stringify(results, null, 2));
    }
    console.log('MOTION_RESULT', JSON.stringify({label, sampledFrames:samples.length, displacement:results.displacement, exitMotion:results.exitMotion, reducedMotion:results.reducedMotion}));
    app.quit();
  } catch (error) { console.error(error); app.exit(1); }
});
setTimeout(() => { console.error('Motion verification timed out'); app.exit(1); }, 30000).unref();
