// Exercise the native window and sample its rendered Metro transition.
const { app, BrowserWindow, ipcMain, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const output = path.join(root, '.verification');
const classic = process.argv.includes('--classic');
const reduced = process.argv.includes('--reduced');
const scaled = process.argv.some(arg => arg.startsWith('--force-device-scale-factor='));
const label = 'opening-' + (classic ? 'classic' : 'movable') + (reduced ? '-reduced' : '') + (scaled ? '-scaled' : '');
fs.mkdirSync(output, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(output, 'opening-profile-')));
app.setAppPath(root);
if (reduced) app.commandLine.appendSwitch('force-prefers-reduced-motion');
fs.writeFileSync(path.join(app.getPath('userData'), 'settings.json'), JSON.stringify({
  firstRunComplete: true, firstRunRelease: 'tour-v2', openAtLogin: false, heyCortana: false,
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

const shows = [];
const reveals = [];
const sample = `(() => {
  const panel = document.getElementById('app-container');
  window.openingFrames = [];
  const sampleOpening = () => {
    const started = performance.now();
    const sample = () => {
      const style = getComputedStyle(panel);
      const orb = anim?.renderer;
      openingFrames.push({ y: new DOMMatrixReadOnly(style.transform).m42, opacity: Number(style.opacity),
        visible: panel.classList.contains('visible'),
        orb: orb?._lastFrame ? anim.state + ':' + orb.currentIndex : null });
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
  win.on('show', () => shows.push({ settingsReplied, opacity: win.getOpacity(), at: performance.now() }));
  const send = win.webContents.send.bind(win.webContents);
  const reveal = (channel, args) => {
    reveals.push({ opacity: win.getOpacity(), at: performance.now() });
    send(channel, ...args);
  };
  let observing = false;
  win.webContents.send = (channel, ...args) => {
    if (channel !== 'trigger-enter-animation') return send(channel, ...args);
    if (observing) return reveal(channel, args);
    observing = true;
    // Attach in the page before forwarding the first real entrance event.
    void win.webContents.executeJavaScript(sample).then(() => reveal(channel, args))
      .catch(error => { console.error(error.message); app.exit(1); });
  };
});

require('../main.js');

function hasSlide(frames) {
  return frames.some(frame => frame.visible && frame.y > 2 && frame.opacity < 1) &&
    frames.some(frame => frame.visible && frame.y < 0.1 && frame.opacity === 1);
}
app.whenReady().then(async () => {
  try {
    while (!reveals.length) await delay(20);
    const win = BrowserWindow.getAllWindows()[0];
    await delay(750);
    const firstPaint = await win.webContents.executeJavaScript(`({
      settled: getComputedStyle(document.getElementById('app-container')).opacity === '1',
      text: document.getElementById('results-display').textContent,
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      frames: openingFrames,
    })`);
    const checkPlacement = () => {
      if (!classic || process.platform !== 'linux' || app.commandLine.getSwitchValue('ozone-platform') !== 'x11') return;
      const bounds = win.getBounds();
      const display = screen.getDisplayMatching(bounds);
      const area = require('../lib/linux').effectiveWorkArea(display, {
        backend: 'x11',
        isPrimary: display.id === screen.getPrimaryDisplay().id,
      });
      const expected = require('../lib/classic-bounds').classicWindowBounds({ bounds: display.bounds, workArea: area });
      if (Math.abs(bounds.x - area.x) > 2 || Math.abs(bounds.y + bounds.height - area.y - area.height) > 2 ||
          Math.abs(bounds.width - expected.width) > 2 || Math.abs(bounds.height - expected.height) > 2) {
        throw Error('Classic panel missed its size or anchor: ' + JSON.stringify({ bounds, area }));
      }
    };
    checkPlacement();
    // Reopen through the normal tray/second-instance route. Hiding directly
    // isolates the opening test from the renderer's separate dismissal timing.
    win.hide();
    await delay(250);
    app.emit('second-instance', {}, [], root);
    while (reveals.length < 2) await delay(20);
    await delay(350);
    checkPlacement();
    const reopened = win.isVisible() && win.getOpacity() === 1;
    const nativeMasked = process.platform !== 'win32' || shows.length === 2 &&
      shows.every((show, index) => show.opacity === 0 && reveals[index].opacity === 1 && reveals[index].at - show.at >= 200);
    const orbFrames = new Set(firstPaint.frames.map(frame => frame.orb).filter(Boolean)).size;
    const passed = !shows[0].settingsReplied && firstPaint.settled && firstPaint.text.length > 0 &&
      (!reduced || firstPaint.reduced) && nativeMasked && reopened && (firstPaint.reduced || orbFrames > 1) &&
      (firstPaint.reduced ? firstPaint.frames.length > 0 && firstPaint.frames.every(frame => frame.y === 0) : hasSlide(firstPaint.frames));
    const result = { passed, classic, shows, reveals, nativeMasked, reopened, orbFrames, firstPaint };
    fs.writeFileSync(path.join(output, label + '.json'), JSON.stringify(result, null, 2));
    fs.writeFileSync(path.join(output, label + '.png'), (await win.webContents.capturePage()).toPNG());
    console.log('OPENING_SMOKE', JSON.stringify({ passed, classic, nativeMasked, reopened,
      maskedMs: reveals.map((frame, index) => Math.round(frame.at - shows[index].at)),
      reduced: firstPaint.reduced, frames: firstPaint.frames.length, orbFrames }));
    app.exit(passed ? 0 : 1);
  } catch (error) { console.error(error); app.exit(1); }
});
setTimeout(() => app.exit(1), 20000).unref();
