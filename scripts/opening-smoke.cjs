// Exercise the native window and sample its rendered Metro transition.
const { app, BrowserWindow, ipcMain } = require('electron');
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const output = path.join(root, '.verification');
const classic = process.argv.includes('--classic');
const reduced = process.argv.includes('--reduced');
const label = 'opening-' + (classic ? 'classic' : 'movable') + (reduced ? '-reduced' : '');
fs.mkdirSync(output, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(output, 'opening-profile-')));
app.setAppPath(root);
if (reduced) app.commandLine.appendSwitch('force-prefers-reduced-motion');
fs.writeFileSync(path.join(app.getPath('userData'), 'settings.json'), JSON.stringify({
  firstRunComplete: true, firstRunRelease: '8.1.0', openAtLogin: false, heyCortana: false,
  ttsEngine: 'system', isMovable: !classic,
}));

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const handle = ipcMain.handle.bind(ipcMain);
let settingsReplied = false;
ipcMain.handle = (channel, listener) => handle(channel, async (...args) => {
  if (channel === 'get-settings') await delay(4000);
  const result = await listener(...args);
  if (channel === 'get-settings') settingsReplied = true;
  return result;
});

let nativeTransition;
const execFile = cp.execFile;
cp.execFile = (file, args, options, callback) => {
  if (!args?.includes('-WindowHandle')) return execFile(file, args, options, callback);
  const started = performance.now();
  return execFile(file, args, options, (error, ...result) => {
    nativeTransition = { applied: !error, elapsedMs: Math.round(performance.now() - started), error: error?.message };
    callback(error, ...result);
  });
};

let firstShow;
const sample = `(() => {
  const panel = document.getElementById('app-container');
  window.openingFrames = [];
  const sampleOpening = () => {
    const started = performance.now();
    const sample = () => {
      const style = getComputedStyle(panel);
      openingFrames.push({ y: new DOMMatrixReadOnly(style.transform).m42, opacity: Number(style.opacity),
        visible: panel.classList.contains('visible') });
      if (performance.now() - started < 650) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  };
  new MutationObserver((_, observer) => {
    if (panel.classList.contains('visible')) {
      observer.disconnect();
      sampleOpening();
    }
  }).observe(panel, { attributes: true, attributeFilter: ['class'] });
})()`;
app.on('browser-window-created', (_event, win) => {
  win.once('show', () => { firstShow = { settingsReplied, nativeTransition }; });
  win.webContents.once('dom-ready', () => { void win.webContents.executeJavaScript(sample); });
});

require('../main.js');

function hasSlide(frames) {
  return frames.some(frame => frame.visible && frame.y > 2 && frame.opacity < 1) &&
    frames.some(frame => frame.visible && frame.y < 0.1 && frame.opacity === 1);
}
app.whenReady().then(async () => {
  try {
    while (!firstShow) await delay(20);
    const win = BrowserWindow.getAllWindows()[0];
    await delay(750);
    const firstPaint = await win.webContents.executeJavaScript(`({
      settled: getComputedStyle(document.getElementById('app-container')).opacity === '1',
      text: document.getElementById('results-display').textContent,
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      frames: openingFrames,
    })`);
    const passed = !firstShow.settingsReplied && firstPaint.settled && firstPaint.text.length > 0 &&
      (!reduced || firstPaint.reduced) &&
      (process.platform !== 'win32' || firstShow.nativeTransition?.applied) &&
      (firstPaint.reduced ? firstPaint.frames.length > 0 && firstPaint.frames.every(frame => frame.y === 0) : hasSlide(firstPaint.frames));
    const result = { passed, classic, firstShow, firstPaint };
    fs.writeFileSync(path.join(output, label + '.json'), JSON.stringify(result, null, 2));
    fs.writeFileSync(path.join(output, label + '.png'), (await win.webContents.capturePage()).toPNG());
    console.log('OPENING_SMOKE', JSON.stringify({ passed, classic, firstShow, reduced: firstPaint.reduced, frames: firstPaint.frames.length }));
    app.exit(passed ? 0 : 1);
  } catch (error) { console.error(error); app.exit(1); }
});
setTimeout(() => app.exit(1), 20000).unref();
