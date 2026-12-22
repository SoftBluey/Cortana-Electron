// Windows only. Run with Electron and the project voice data. Never open the microphone.
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const root = path.resolve(__dirname, '..');
const dir = path.join(root, '.verification');
fs.mkdirSync(dir, { recursive: true });
const profile = fs.mkdtempSync(path.join(dir, 'eva-'));
const classic = process.argv.includes('--classic');
app.setPath('userData', profile);
app.setAppPath(root);
app.setLoginItemSettings = () => {};
app.commandLine.appendSwitch('mute-audio');
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
  firstRunComplete: true, firstRunRelease: 'tour-v2', openAtLogin: false, heyCortana: false,
  language: 'en', isMovable: !classic, ttsEngine: 'system', preferredVoice: 'Microsoft Eva Mobile',
}));

// Observe the real IPC result before release-tts-file removes it.
const output = [];
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, handler) => {
  if (channel !== 'synthesize-windows-tts') return handle(channel, handler);
  return handle(channel, async (...args) => {
    const result = await handler(...args);
    if (result.success) {
      const sample = path.join(profile, 'sample-' + output.length + '.wav');
      fs.copyFileSync(result.filePath, sample);
      output.push({ sample, mode: result.evaMode, rate: result.playbackRate, temporary: result.filePath });
    }
    return result;
  });
};
require('../main.js');
const watchdog = setTimeout(() => app.exit(1), 85000);
app.whenReady().then(async () => {
  for (let i = 0; i < 100 && !BrowserWindow.getAllWindows()[0]; i++) await delay(100);
  const win = BrowserWindow.getAllWindows()[0];
  win.removeAllListeners('blur');
  win.webContents.setBackgroundThrottling(false);
  win.webContents.on('console-message', info => {
    if (info.level === 'error' || info.level === 3) console.error(info.message);
  });
  const run = code => win.webContents.executeJavaScript('(async()=>{try{return await ('+code+')}catch(e){return {error:e.message,stack:e.stack}}})()').then(value => {
    if (value?.error) throw new Error(value.error + ' ' + value.stack);
    return value;
  });
  await delay(5500);
  const status = await run('window.cortana.evaVoiceStatus()');
  // Simulate a PC with no registered Eva voice. Synthesis and playback stay real.
  await run(`(() => {
    const native = speechSynthesis.getVoices.bind(speechSynthesis);
    speechSynthesis.getVoices = () => native().filter(v => !CortanaVoicePolicy.isEva(v));
    setupTTS();
  })()`);
  const name = await run("availableVoices.find(v => CortanaVoicePolicy.isEva(v))?.name");
  console.log({ profile, classic, status, name });
  assert.ok(status.bundled && status.recordings && name, 'The bundled Eva voice must be available');
  assert.ok(await run('availableVoices.some(v => v.bundled)'));
  await run('preferredVoiceName = ' + JSON.stringify(name));
  for (const [i, [text, hint]] of [
    ['Weather needs an internet connection.', 'offline'],
    ['The local time is 7:05 AM', 'clock'],
    ["OK. I'll remind you to \"water the roses\" on Friday at 4:30 PM."],
    ['Got it. Your tea will be ready in five minutes. Sound good?'],
    ["It's 8:45 PM right now."],
  ].entries()) {
    const played = await run('new Promise(done => speak(' + JSON.stringify(text) + ', done, ' + JSON.stringify(hint) + '))');
    assert.ok(played);
    assert.equal(output.length, i + 1);
    assert.equal(output[i].rate, i ? 1 : 1.09);
    assert.equal(output[i].mode, i ? 'mixed' : 'recorded');
    console.log('Played', i, fs.statSync(output[i].sample).size);
  }
  for (const [query, rate] of [['What time is it?', 1], ['set a reminder', 1.09]]) {
    const before = output.length;
    await run('processQuery(' + JSON.stringify(query) + ')');
    for (let i = 0; i < 120 && output.length === before; i++) await delay(100);
    assert.equal(output.length, before + 1, query);
    assert.equal(output[before].rate, rate);
    assert.equal(output[before].mode, rate === 1 ? 'mixed' : 'recorded');
    for (let i = 0; i < 100 && fs.existsSync(output[before].temporary); i++) await delay(100);
  }
  assert.ok(await run("reminderContainer.classList.contains('visible')"));
  assert.ok(await run("evaVoiceStatus.textContent.includes('recordings are ready')"));
  await run('showSettingsUI()');
  await run("previewEvaVoiceBtn.scrollIntoView({ block: 'center' })");
  await delay(400);
  fs.writeFileSync(path.join(profile, 'preview.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG());
  const before = output.length;
  await run(`(() => { ttsEngine = 'edge'; preferredVoiceName = 'Microsoft Zira'; previewEvaVoiceBtn.click(); })()`);
  for (let i = 0; i < 120 && output.length === before; i++) await delay(100);
  assert.equal(output[before]?.mode, 'mixed');
  assert.ok(await run("ttsEngine === 'edge' && preferredVoiceName === 'Microsoft Zira'"));
  for (let i = 0; i < 100 && fs.existsSync(output[before].temporary); i++) await delay(100);
  await delay(300);
  assert.ok(output.every(item => !fs.existsSync(item.temporary)));
  fs.writeFileSync(path.join(profile, 'result.json'), JSON.stringify({ classic, name, status, output }, null, 2));
  console.log('EVA_SMOKE_PASSED');
  clearTimeout(watchdog);
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
