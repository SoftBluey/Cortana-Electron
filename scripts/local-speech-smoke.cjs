// Synthetic inference/UI by default; --capture-probe explicitly opens the real microphone briefly.
const { app, BrowserWindow, utilityProcess, shell, Notification, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Writable } = require('node:stream');
const root = path.resolve(__dirname, '..');
const output = path.join(root, '.verification');
const classic = process.argv.includes('--classic');
const nativeOnly = process.argv.includes('--native-only');
const packaged = process.argv.includes('--packaged');
const captureProbe = process.argv.includes('--capture-probe');
const label = process.argv.find(value => value.startsWith('--label='))?.slice(8) || `local-speech-${classic ? 'classic' : 'movable'}`;
if (!/^[a-z0-9-]+$/i.test(label)) throw Error('Invalid verification label.');
fs.mkdirSync(output, { recursive: true });
const profile = fs.mkdtempSync(path.join(output, 'local-speech-profile-'));
app.setPath('userData', profile);
app.setAppPath(root);
app.setLoginItemSettings = () => { throw Error('Speech checks must not change Windows startup.'); };
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
  firstRunComplete: true, firstRunRelease: 'tour-v2', openAtLogin: false, heyCortana: false,
  isMovable: !classic, ttsEngine: 'system', listeningSounds: false, recognitionEngine: 'winrt', recognitionMode: 'dictation',
}));

const packageDir = process.argv.find(value => value.startsWith('--package-dir='))?.slice(14);
const resources = path.join(packageDir || path.join(root, 'dist', 'win-unpacked'), 'resources');
const library = packaged ? path.join(resources, 'app.asar', 'lib') : path.join(root, 'lib');
const speech = require(path.join(library, 'local-speech'));
const model = require(path.join(library, 'speech-model'));
const directory = model.modelDirectory(packaged, resources);
const wakeDirectory = model.wakeModelDirectory(packaged, resources);
const waveFile = path.join(output, `${label}-time.wav`);
function synthesize(text, filename, voice = 'Microsoft Zira') {
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass',
    '-File', path.join(root, 'synthesize-speech.ps1'), '-OutputPath', filename], {
    input: JSON.stringify({ voice, language: 'en-US', text, pitch: 1, rate: 1 }),
    windowsHide: true, encoding: 'utf8', timeout: 15000,
  });
}
synthesize('What time is it', waveFile);
const calculationWaveFile = path.join(output, `${label}-calculation.wav`);
synthesize('Four plus four', calculationWaveFile);
const wakeWaveFile = path.join(output, `${label}-wake.wav`);
synthesize('Hey Cortana. What time is it', wakeWaveFile);
const fastWakeFile = path.join(output, `${label}-wake-continuous.wav`);
synthesize('Hey Cortana what time is it', fastWakeFile);
const stopTimerFile = path.join(output, `${label}-wake-stop-timer.wav`);
synthesize('Hey Cortana stop timer', stopTimerFile);
const loneWakeFile = path.join(output, `${label}-wake-phrase.wav`);
synthesize('Hey Cortana', loneWakeFile, 'Microsoft David');
const lookalikeFile = path.join(output, `${label}-wake-lookalike.wav`);
synthesize('Hey Corona', lookalikeFile, 'Microsoft David');

function spacedWakeFixture(suffix, pauseSeconds, commandWave) {
  const sherpa = require('sherpa-onnx-node');
  const filename = path.join(output, `${label}-${suffix}.wav`);
  const wake = sherpa.readWave(path.toNamespacedPath(loneWakeFile), false);
  const command = commandWave && sherpa.readWave(path.toNamespacedPath(commandWave), false);
  if (command && wake.sampleRate !== command.sampleRate) throw Error('Speech fixtures must use matching sample rates.');
  const lead = Math.round(wake.sampleRate * 2.2);
  const handoff = lead + wake.samples.length + Math.round(wake.sampleRate * pauseSeconds);
  const samples = new Float32Array(handoff + (command?.samples.length || 0));
  samples.set(wake.samples, lead);
  if (command) samples.set(command.samples, handoff);
  if (!sherpa.writeWave(path.toNamespacedPath(filename), { samples, sampleRate: wake.sampleRate })) {
    throw Error('Could not write the wake pause fixture.');
  }
  return filename;
}

const delayedWakeFile = spacedWakeFixture('wake-paused', 2.5, waveFile);
const silentWakeFile = spacedWakeFixture('wake-without-command', 7);

const createHost = speech.createLocalSpeechHost;
let captures = 0, blockedRequests = 0, wakeFixtureEnabled = false, appHost = null, workerForks = 0;
let nextManualWaveFile = waveFile;
let holdNextWake = false, releaseWakeResult = null, fireListeningFixture = null;
if (!nativeOnly && !packaged && !captureProbe) {
  // The real persistent host and worker run; only the microphone is replaced by fixture audio.
  speech.createLocalSpeechHost = hostOptions => {
    const host = appHost = createHost({ ...hostOptions, fork: (...args) => { workerForks++; return utilityProcess.fork(...args); } });
    const capture = host.capture.bind(host);
    host.capture = options => {
      const real = capture({ ...options, waveFile });
      let pending, cancelWaiting, cancelResult;
      const cancelled = () => Object.assign(Error('Synthetic wake cancelled'), { code: 'LOCAL_SPEECH_CANCELLED' });
      function playWake(callbacks) {
        captures++;
        const recognition = real.run('wake-wave', { ...callbacks, waveFile: wakeWaveFile });
        if (!holdNextWake) return recognition;
        holdNextWake = false;
        const gate = new Promise((resolve, reject) => {
          releaseWakeResult = resolve;
          cancelResult = () => { releaseWakeResult = null; reject(cancelled()); };
        });
        gate.catch(() => {});
        return recognition.then(text => gate.then(() => text));
      }
      return {
      recognize(callbacks) {
        captures++;
        pending = real.run('wave', { ...callbacks, waveFile: nextManualWaveFile });
        nextManualWaveFile = waveFile;
        return pending;
      },
      listen(callbacks) {
        if (wakeFixtureEnabled) {
          wakeFixtureEnabled = false;
          pending = playWake(callbacks);
        } else {
          pending = new Promise((resolve, reject) => {
            const fire = () => {
              fireListeningFixture = null;
              resolve(playWake(callbacks));
            };
            fireListeningFixture = fire;
            cancelWaiting = () => {
              if (fireListeningFixture === fire) fireListeningFixture = null;
              reject(cancelled());
            };
            callbacks.onReady({ kind: 'wake', source: 'fixture', sampleRate: 16000, channels: 1 });
          });
          pending.catch(() => {});
        }
        return pending;
      },
      async close() {
        if (!pending) return;
        cancelWaiting?.();
        cancelResult?.();
        await real.close();
        try { await pending; }
        catch (error) { if (error.code !== 'LOCAL_SPEECH_CANCELLED') throw error; }
      },
      };
    };
    return host;
  };
  shell.openExternal = shell.openPath = async () => '';
  Notification.prototype.show = () => {};
  for (const transport of [require('node:http'), require('node:https')]) {
    transport.request = () => {
      blockedRequests++;
      const request = new Writable({ write(_data, _encoding, done) { done(); } });
      request.setTimeout = () => request;
      request.abort = () => request.destroy();
      queueMicrotask(() => request.destroy(Object.assign(Error('Offline speech fixture'), { code: 'ENETUNREACH' })));
      return request;
    };
    transport.get = (...args) => { const request = transport.request(...args); request.end(); return request; };
  }
  app.whenReady().then(() => {
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_request, done) => {
      blockedRequests++; done({ cancel: true });
    });
  });
  require('../main.js');
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const checks = [], benchmarks = [];
const watchdog = setTimeout(() => app.exit(1), 120000);
app.whenReady().then(async () => {
  const report = { profile, classic, packaged, hardwareCapture: captureProbe, model: model.MODEL_ID,
    modelRevision: model.MODEL_REVISION, checks, benchmarks };
  try {
    const inputs = await speech.getLocalSpeechInputs({ fork: utilityProcess.fork });
    checks.push('Native input inventory completes without opening capture');
    const result = await speech.transcribeLocalWave({ fork: utilityProcess.fork, modelDirectory: directory, waveFile });
    if (!/^what time is it[?.!]?$/i.test(result.text.trim())) throw Error('Native time fixture did not match the complete request.');
    checks.push('Real native inference retains the complete short request');
    report.native = { modelLoadMs: result.modelLoadMs, audioSeconds: result.audioSeconds,
      decodingMs: result.decodingMs, memoryMiB: result.memory / 1048576 };
    const wakeResult = await speech.transcribeWakeWave({ fork: utilityProcess.fork,
      modelDirectory: directory, wakeDirectory, waveFile: wakeWaveFile });
    if (!wakeResult.wakeDetected || !/^what time is it[?.!]?$/i.test(wakeResult.text?.trim() || '')) {
      throw Error('The Cortana wake fixture did not retain its command.');
    }
    checks.push('Native Cortana keyword detection retains the immediately following command');
    const negative = await speech.transcribeWakeWave({ fork: utilityProcess.fork,
      modelDirectory: directory, wakeDirectory, waveFile });
    if (negative.detected !== false) throw Error('A non-wake fixture activated Cortana.');
    checks.push('Native keyword spotting does not wake for the ordinary time request');
    {
      let forks = 0;
      const host = createHost({ modelDirectory: directory, wakeDirectory,
        fork: (...args) => { forks++; return utilityProcess.fork(...args); } });
      try {
        const started = performance.now();
        const warm = await host.warm(true);
        const persistent = { coldLoadMs: warm.modelLoadMs, coldWallMs: performance.now() - started, sessions: [] };
        for (const [command, file] of [['wave', waveFile], ['wake-wave', wakeWaveFile], ['wave', waveFile], ['wake-wave', wakeWaveFile]]) {
          const begin = performance.now();
          const output = await host.run(command, { waveFile: file }).result;
          if (!/^What time is it[?.!]?$/.test(output.text || '')) throw Error(`Persistent ${command} did not return sentence-case text.`);
          persistent.sessions.push({ command, modelLoadMs: output.modelLoadMs, wallMs: performance.now() - begin,
            memoryMiB: output.memory / 1048576 });
        }
        const lookalike = await host.run('wake-wave', { waveFile: lookalikeFile }).result;
        if (lookalike.detected !== false) throw Error('The wake model activated for the lookalike phrase.');
        checks.push('The wake model ignores “Hey Corona”');
        const timer = await host.run('wake-wave', { waveFile: stopTimerFile }).result;
        if (!timer.wakeDetected || !/^stop timer[?.!]?$/i.test(timer.text)) throw Error('Wake recognition lost the stop timer command.');
        checks.push('Same-breath wake retains the full stop timer request');
        for (const file of [fastWakeFile, delayedWakeFile]) {
          const partials = [];
          const output = await host.run('wake-wave', { waveFile: file, onPartial: text => { if (text) partials.push(text); } }).result;
          if (!output.wakeDetected || !/^What time is it[?.!]?$/.test(output.text) ||
              partials.some(text => !'What time is it'.startsWith(text))) {
            throw Error(`Wake handoff did not isolate the command in ${path.basename(file)}: ${JSON.stringify({ partials, final: output.text })}`);
          }
        }
        checks.push('Native wake accepts continuous speech and a paused command without exposing wake words');
        let activated = false, partialVisible = false;
        const lone = host.run('wake-wave', { waveFile: silentWakeFile,
          onWake: () => { activated = true; }, onPartial: text => { if (text) partialVisible = true; } });
        const loneResult = await lone.result.then(() => null, error => error.code);
        if (!activated || partialVisible || loneResult !== 'LOCAL_NO_SPEECH') {
          throw Error(`Wake without a request produced unexpected output: ${JSON.stringify({ activated, partialVisible, loneResult })}`);
        }
        checks.push('The wake phrase alone activates listening without producing a transcript or command');
        if (captureProbe) for (const command of ['capture-probe', 'wake-probe', 'capture-probe']) {
          const begin = performance.now();
          const output = await host.run(command).result;
          persistent.sessions.push({ command, modelLoadMs: output.modelLoadMs, wallMs: performance.now() - begin,
            packets: output.packets, warnings: output.warnings, memoryMiB: output.memoryMiB });
        }
        if (forks !== 1 || persistent.sessions.some(session => session.modelLoadMs > 100)) {
          throw Error(`Persistent sessions reloaded models: ${JSON.stringify({ forks, persistent })}`);
        }
        report.persistent = persistent;
        checks.push(`Repeated ${captureProbe ? 'live and fixture' : 'fixture'} sessions reuse one warm worker with sentence-case text`);
      } finally { await host.shutdown(); }
      if (host.running) throw Error('Persistent speech worker did not exit on shutdown.');
      checks.push('Shutting down the warm worker releases the process');
    }
    if (captureProbe) {
      let missingInputRejected = false;
      try { await speech.probeLocalCapture({ fork: utilityProcess.fork,
        modelDirectory: directory, deviceId: 'unavailable-speech-fixture' }); }
      catch (error) { if (error.code !== 'LOCAL_INPUT_MISSING') throw error; missingInputRejected = true; }
      if (!missingInputRejected) throw Error('An unavailable microphone fell back silently.');
      checks.push('A missing selected microphone fails without opening the default input');
      for (const wake of [false, true]) {
        const captured = await speech.probeLocalCapture({ fork: utilityProcess.fork,
          modelDirectory: directory, wakeDirectory }, wake);
        if (captured.frames / captured.sampleRate < 1.5 || captured.wake !== wake) throw Error('Live capture did not supply the required audio frames.');
        checks.push(`${wake ? 'Wake' : 'Manual'} real capture supplies audio and closes before the probe completes`);
        (report.liveCapture ||= []).push(captured);
      }
      return;
    }
    if (process.argv.includes('--benchmark')) {
      for (const [name, phrase, expected] of [
        ['time', 'What time is it', /^what time is it$/i],
        ['set-timer', 'Set a timer for five minutes', /^set a timer for (five|5) minutes$/i],
        ['start-timer', 'Start a five minute timer', /^start a (five|5) minute timer$/i],
      ]) {
        const file = path.join(output, `${label}-${name}-benchmark.wav`);
        synthesize(phrase, file);
        const sample = await speech.transcribeLocalWave({ fork: utilityProcess.fork, modelDirectory: directory, waveFile: file });
        benchmarks.push({ name, exactMatch: expected.test(sample.text.trim()), modelLoadMs: sample.modelLoadMs,
          audioSeconds: sample.audioSeconds, decodingMs: sample.decodingMs, memoryMiB: sample.memory / 1048576 });
      }
      report.promotionAcceptance = 'Not established by synthetic fixtures; hardware acceptance is still required.';
    }
    if (nativeOnly || packaged) return;

    let win;
    for (let i = 0; i < 100 && !win; i++) { win = BrowserWindow.getAllWindows()[0]; if (!win) await delay(100); }
    if (!win) throw Error('Cortana window did not open.');
    // The fixture hides the window explicitly. Test windows and desktop focus
    // changes must not dismiss the classic window in the middle of an assertion.
    const dismissOnBlur = win.listeners('blur').find(listener => listener.name === 'handleBlur');
    if (dismissOnBlur) win.removeListener('blur', dismissOnBlur);
    win.show();
    win.focus();
    await delay(4000);
    const js = code => win.webContents.executeJavaScript(`(async()=>{${code}})()`);
    const run = async (name, code) => {
      if (await js(code) !== true) throw Error(name);
      checks.push(name);
    };
    await js(`Audio.prototype.play=()=>Promise.resolve(); speak=async(_text,done)=>done?.();`);
    await run('An existing profile with the previous default migrates to local English without enabling wake', `
      const settings=await cortana.getSettings();
      return settings.recognitionEngine==='sherpa-onnx' && !settings.heyCortana &&
        !settings.recognitionEngineSelected;
    `);
    await run('Local selection shows native microphones and offers the prepared local wake model', `
      await showSettingsUI();
      const select=document.getElementById('recognition-mode-select');
      select.value='local'; await select.onchange({target:select});
      const capabilities=await cortana.getSpeechCapabilities();
      return (await cortana.getSettings()).recognitionEngine==='sherpa-onnx' &&
        !document.getElementById('local-speech-settings').hidden &&
        !document.getElementById('hey-cortana-toggle').disabled && capabilities.wakeAvailable===true &&
        document.getElementById('local-speech-model-status').textContent.includes('installed');
    `);
    await run('Invalid microphone settings are rejected without changing the saved selection', `
      const before=(await cortana.getSettings()).speechInputDeviceId;
      const result=await cortana.setSetting({key:'speechInputDeviceId',value:'bad\\u0000input'});
      return !result.success && (await cortana.getSettings()).speechInputDeviceId===before;
    `);
    const foreign = new BrowserWindow({ show: false, webPreferences: {
      preload: path.join(root, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: false,
    } });
    try {
      await foreign.loadURL('data:text/html,<p>Speech capability boundary probe</p>');
      const denied = await foreign.webContents.executeJavaScript('cortana.getLocalSpeechInputs()');
      if (denied.success !== false) throw Error('A foreign renderer could access the speech input inventory.');
      checks.push('Speech input inventory rejects a foreign renderer');
    } finally { foreign.destroy(); }
    if (inputs.length) await run('A native microphone selection persists and remains separate from the speaker', `
      const before=(await cortana.getSettings()).speakerDeviceId;
      const select=document.getElementById('speech-input-select');
      select.value=${JSON.stringify(inputs[0].id)}; await select.onchange({target:select});
      const saved=await cortana.getSettings();
      return saved.speechInputDeviceId===${JSON.stringify(inputs[0].id)} && saved.speakerDeviceId===before;
    `);
    await run('Local wake intent starts the isolated wake lifecycle without WinRT', `
      await cortana.setSetting({key:'heyCortana',value:true});
      if(!document.getElementById('hey-cortana-status').textContent.includes('paused')) return false;
      closeSettings();
      for(let i=0;i<200;i++){
        if(document.getElementById('hey-cortana-status').textContent.includes('Listening locally')) break;
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      const capability=await cortana.getSpeechCapabilities();
      return (await cortana.getSettings()).heyCortana && !capability.wakeBlocked && capability.state==='wake' &&
        document.getElementById('hey-cortana-status').textContent.includes('Listening locally');
    `);
    if (captures !== 0) throw Error('Local wake started a capture unexpectedly.');
    await run('Native words pass through the microphone UI into the existing time command', `
      await cortana.setSetting({key:'heyCortana',value:false});
      micBtn.click();
      if(searchBar.value!=='' || document.getElementById('speech-words').textContent!=='Starting local speech...') return false;
      const seen=new Set();
      for(let i=0;i<800;i++){
        const words=document.getElementById('speech-words').textContent.trim();
        if(words) seen.add(words);
        if(resultsDisplay.textContent.includes('The local time is')){
          window.__localSeen=[...seen];
          return seen.has('What time is it') && [...seen].every(text=>text!==text.toUpperCase());
        }
        await new Promise(resolve=>setTimeout(resolve,10));
      }
      return false;
    `);
    const warmBefore = { forks: workerForks, metrics: appHost?.metrics };
    if (!appHost || workerForks !== 1 || !(warmBefore.metrics?.modelLoadMs < 100)) {
      throw Error(`Local models were not reused: ${JSON.stringify(warmBefore)}`);
    }
    checks.push('Manual local activation reuses the preloaded models in one persistent worker');
    report.warmActivation = warmBefore.metrics;
    nextManualWaveFile = calculationWaveFile;
    await run('Recognized arithmetic reaches the calculator through the microphone UI', `
      await new Promise(resolve=>setTimeout(resolve,350));
      micBtn.click();
      for(let i=0;i<160;i++){
        if(resultsDisplay.textContent.includes('The answer is 8.')) return true;
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      return false;
    `);
    await run('Live local words stay normal colour with twelve trailing sound glyphs after Listening', `
      const send=ipcRenderer.send;
      ipcRenderer.send=(channel,...args)=>['speech-start','speech-stop'].includes(channel)?undefined:send.call(ipcRenderer,channel,...args);
      try{
        await new Promise(resolve=>setTimeout(resolve,350));
        const field=document.querySelector('.search-input-wrapper');
        searchBar.value='A long typed query '.repeat(15);
        autoResizeSearchBar();
        if(field.offsetHeight<=40) return false;
        micBtn.click();
        await new Promise(resolve=>requestAnimationFrame(resolve));
        if(field.offsetHeight!==40 || document.getElementById('speech-words').textContent!=='Starting local speech...') return false;
        ipcRenderer.emit('speech-ready',{}, {inputLabel:'Fixture microphone'});
        if(field.offsetHeight!==40 || document.getElementById('speech-words').textContent!=='Listening...' ||
          document.getElementById('speech-soundlines').textContent ||
          document.getElementById('mic-icon').textContent.charCodeAt(0)!==0xE72A ||
          getComputedStyle(document.getElementById('speech-text')).backgroundColor!=='rgb(243, 243, 243)' ||
          !document.getElementById('listening-greeting').offsetHeight || !document.getElementById('music-note').offsetWidth) return false;
        ipcRenderer.emit('speech-result',{}, {final:false,text:'Set a timer'});
        const words=document.getElementById('speech-words'),gray=document.getElementById('speech-soundlines');
        const wordColour=getComputedStyle(words).color,grayColour=getComputedStyle(gray).color;
        const live=document.getElementById('mic-icon').textContent.charCodeAt(0)===0xE72A && words.textContent==='Set a timer ' && /^[\uE000-\uE007\u2581-\u2588]{12}$/u.test(gray.textContent) &&
          searchBar.value==='Set a timer' && grayColour==='rgb(128, 128, 128)' && wordColour!==grayColour &&
          getComputedStyle(searchBar).color==='rgba(0, 0, 0, 0)' && !document.getElementById('speech-text').hidden;
        await new Promise(resolve=>setTimeout(resolve,300));
        return live && words.textContent==='Set a timer ' && /^[\uE000-\uE007\u2581-\u2588]{12}$/u.test(gray.textContent);
      }finally{ipcRenderer.send=send;}
    `);
    fs.writeFileSync(path.join(output, `${label}-listening.png`), (await win.webContents.capturePage()).toPNG());
    await run('The final local transcript appears immediately without replay', `
      ipcRenderer.emit('speech-result',{}, {final:true,text:'Set a timer for five minutes'});
      const immediate=searchBar.value==='Set a timer for five minutes' && document.getElementById('speech-soundlines').textContent==='';
      _stopSpeechFromOutside();
      return immediate && document.getElementById('speech-text').hidden && !searchBar.classList.contains('speech-rendering');
    `);
    await run('Optional listening letters appear only when ready and stay out of the transcript', `
      const toggle=document.getElementById('listening-letters');
      if(toggle.checked || (await ipcRenderer.invoke('get-settings')).useListeningLetters!==false) return false;
      toggle.checked=true; await toggle.onchange({target:toggle});
      if(!(await ipcRenderer.invoke('get-settings')).useListeningLetters) return false;
      const send=ipcRenderer.send;
      ipcRenderer.send=(channel,...args)=>['speech-start','speech-stop'].includes(channel)?undefined:send.call(ipcRenderer,channel,...args);
      try {
        await new Promise(resolve=>setTimeout(resolve,350));
        micBtn.click();
        const gray=document.getElementById('speech-soundlines');
        const letters=()=>/^[a-z]{7,8}$/.test(gray.textContent) && getComputedStyle(gray).transform==='none' &&
          !getComputedStyle(gray).fontFamily.includes('Soundlines');
        if(gray.textContent) return false;
        ipcRenderer.emit('speech-ready',{}, {});
        if(!letters() || searchBar.value) return false;
        ipcRenderer.emit('speech-result',{}, {final:false,text:'What time'});
        await new Promise(resolve=>setTimeout(resolve,330));
        return letters() && searchBar.value==='What time' && document.getElementById('speech-words').textContent==='What time ';
      } finally {ipcRenderer.send=send;}
    `);
    fs.writeFileSync(path.join(output, `${label}-letters.png`), (await win.webContents.capturePage()).toPNG());
    await run('Final speech clears the letters and the default can be restored', `
      ipcRenderer.emit('speech-result',{}, {final:true,text:'What time is it'});
      const cleared=!document.getElementById('speech-soundlines').textContent && searchBar.value==='What time is it';
      _stopSpeechFromOutside();
      const toggle=document.getElementById('listening-letters');
      toggle.checked=false; await toggle.onchange({target:toggle});
      return cleared && !(await ipcRenderer.invoke('get-settings')).useListeningLetters;
    `);
    await run('Long live speech scrolls to a single visualizer and Enter cannot submit a partial', `
      const send=ipcRenderer.send;
      ipcRenderer.send=(channel,...args)=>['speech-start','speech-stop'].includes(channel)?undefined:send.call(ipcRenderer,channel,...args);
      try{
        await new Promise(resolve=>setTimeout(resolve,350));micBtn.click();
        ipcRenderer.emit('speech-ready',{}, {inputLabel:'Fixture microphone'});
        const text='A long recognized sentence '.repeat(24).trim();
        ipcRenderer.emit('speech-result',{}, {final:false,text});
        const overlay=document.getElementById('speech-text'),gray=document.getElementById('speech-soundlines');
        const enter=new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});
        searchBar.dispatchEvent(enter);
        const correct=enter.defaultPrevented && searchBar.value===text && searchBar.offsetHeight===92 &&
          micBtn.offsetWidth===40 && micBtn.offsetHeight===92 &&
          overlay.getBoundingClientRect().right<=micBtn.getBoundingClientRect().left && overlay.scrollTop>0 &&
          gray.offsetTop>=overlay.scrollTop && gray.offsetTop+gray.offsetHeight<=overlay.scrollTop+overlay.clientHeight &&
          getComputedStyle(searchBar).color==='rgba(0, 0, 0, 0)';
        searchBar.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
        return correct && overlay.hidden && searchBar.value==='';
      }finally{ipcRenderer.send=send;}
    `);
    await run('The arrow submits a partial once and ignores late completion', `
      const send=ipcRenderer.send, generate=generateCategorizedResults, submitted=[];
      ipcRenderer.send=(channel,...args)=>['speech-start','speech-stop'].includes(channel)?undefined:send.call(ipcRenderer,channel,...args);
      generateCategorizedResults=async query=>[{items:[{action(){submitted.push(query);}}]}];
      try{
        await new Promise(resolve=>setTimeout(resolve,350));
        micBtn.click();
        ipcRenderer.emit('speech-ready',{}, {inputLabel:'Fixture microphone'});
        ipcRenderer.emit('speech-result',{}, {final:false,text:'What time is it'});
        micBtn.click();
        ipcRenderer.emit('speech-result',{}, {final:true,text:'Late response'});
        await new Promise(resolve=>setTimeout(resolve,350));
        return submitted.length===1 && submitted[0]==='What time is it' && document.getElementById('speech-text').hidden;
      }finally{ipcRenderer.send=send;generateCategorizedResults=generate;}
    `);
    await run('Speech diagnostics omit the recognized fixture words', `
      const diagnostics=await cortana.speechDiagnostics();
      return !JSON.stringify(diagnostics).toLowerCase().includes('what time is it') &&
        !speechDiagnostics.lastEvent.toLowerCase().includes('what time is it');
    `);
    async function waitFor(check, error, timeout = 12000) {
      const deadline = performance.now() + timeout;
      while (performance.now() < deadline) {
        const result = await check();
        if (result) return result;
        await delay(20);
      }
      throw Error(error);
    }
    win.webContents.debugger.attach('1.3');
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
    });
    await js(`
      window.__compactPanelMotion={enter:[],exit:[]};
      appContainer.addEventListener('transitionrun', event=>{
        if(event.target!==appContainer || event.propertyName!=='transform' || !document.body.classList.contains('slim-mode')) return;
        const direction=appContainer.classList.contains('visible')?'enter':'exit';
        const slide=appContainer.getAnimations().find(animation=>animation.transitionProperty==='transform');
        const frames=[];
        window.__compactPanelMotion[direction].push(frames);
        const sample=()=>{
          const style=getComputedStyle(appContainer);
          frames.push({offset:new DOMMatrixReadOnly(style.transform).m42,opacity:Number(style.opacity)});
          if(slide?.playState==='running') requestAnimationFrame(sample);
        };
        sample();
      });
    `);
    const wakeCases = [];
    const fullBounds = win.getBounds();
    for (const hidden of [false, true]) {
      await js("setStateIdle(); resultsDisplay.textContent='';");
      if (hidden) win.hide();
      const previous = captures;
      wakeFixtureEnabled = true;
      holdNextWake = hidden;
      await js("await cortana.setSetting({key:'heyCortana',value:true});");
      if (hidden) {
        await waitFor(() => releaseWakeResult && win.isVisible() && js("return document.body.classList.contains('slim-mode');"),
          'Wake did not show the compact window');
        await delay(350);
        const compact = await js(`
          const panel=appContainer.getBoundingClientRect(), orb=gifDisplay.getBoundingClientRect();
          const search=document.querySelector('.search-container').getBoundingClientRect();
          const {width,height}=gifDisplay;
          const pixels=gifDisplay.getContext('2d').getImageData(0,0,width,height).data;
          let first=height,last=-1;
          for(let y=0;y<height;y++){
            for(let x=0;x<width;x++){
              if(pixels[(y*width+x)*4+3]>40){first=Math.min(first,y);last=y;break;}
            }
          }
          const inkTop=orb.y-panel.y+first*orb.height/height;
          const inkBottom=orb.y-panel.y+(last+1)*orb.height/height;
          return {x:panel.x,y:panel.y,width:panel.width,height:panel.height,inkTop,inkBottom,
            centerError:Math.abs(orb.x+orb.width/2-(panel.x+panel.width/2)),
            aboveSearch:inkBottom+panel.y<=search.top, headerRing:last>first && inkTop>=10 && inkTop<=34 && inkBottom<98};
        `);
        if (compact.height > 176 || compact.height < 174 || compact.centerError > 1 || !compact.headerRing || !compact.aboveSearch ||
            (!classic && win.getBounds().height >= fullBounds.height)) throw Error(`Compact wake layout: ${JSON.stringify(compact)}`);
        // A just-restored window can lose a compositor frame during the resize.
        for (let attempt = 0; ; attempt++) {
          try {
            const frame = await win.webContents.capturePage({
              x: Math.round(compact.x), y: Math.round(compact.y), width: Math.round(compact.width), height: Math.round(compact.height),
            }, { stayAwake: true, stayHidden: true });
            fs.writeFileSync(path.join(output, `${label}-compact.png`), frame.toPNG());
            break;
          } catch (error) {
            if (attempt >= 2 || !/UnknownVizError/.test(error.message)) throw error;
            win.webContents.invalidate();
            await delay(200);
          }
        }
        await js(`
          const captureSize=()=>({height:appContainer.getBoundingClientRect().height, orbTop:gifDisplay.getBoundingClientRect().top,
            gap:innerHeight-document.querySelector('.search-container').getBoundingClientRect().bottom,
            rail:Number(getComputedStyle(document.getElementById('cortana-navigation')).opacity)});
          const baseline=captureSize();
          const frames=[];
          const rendered=()=>{
            frames.push(captureSize());
            if (!window.__wakeDispatch) requestAnimationFrame(rendered);
          };
          window.__wakeMotion={baseline,frames};
          const generate=generateCategorizedResults;
          generateCategorizedResults=(...args)=>{
            generateCategorizedResults=generate;
            window.__wakeDispatch={...captureSize(), expanding:appContainer.classList.contains('wake-expanding')};
            return generate(...args);
          };
          requestAnimationFrame(rendered);
        `);
        releaseWakeResult();
        releaseWakeResult = null;
      }
      await run(`Native wake routes one command while Cortana starts ${hidden ? 'hidden' : 'visible'}`, `
        for(let i=0;i<800;i++){
          if(resultsDisplay.textContent.includes('The local time is')){
            await cortana.setSetting({key:'heyCortana',value:false});return true;
          }
          await new Promise(resolve=>setTimeout(resolve,25));
        }
        return false;
      `);
      if (captures !== previous + 1 || workerForks !== 1 || appHost.metrics?.command !== 'wake-wave' ||
          !(appHost.metrics.modelLoadMs < 100) || !win.isVisible()) {
        throw Error(`Wake handoff lost capture or reloaded a model: ${JSON.stringify({ workerForks, captures, previous, metrics: appHost.metrics })}`);
      }
      if (hidden) {
        const motion = await js('return {...window.__wakeMotion,dispatch:window.__wakeDispatch};');
        const { baseline, frames, dispatch } = motion;
        if (dispatch.expanding || dispatch.height <= baseline.height || win.getBounds().height !== fullBounds.height ||
            frames.some(frame => Math.abs(frame.gap) > 1) ||
            !frames.some(frame => frame.height > baseline.height + 5 && frame.height < dispatch.height - 5) ||
            !frames.some(frame => frame.rail > 0 && frame.rail < 1) ||
            !frames.some(frame => Math.abs(frame.orbTop - baseline.orbTop) > 5)) {
          throw Error(`Voice command skipped the compact transition: ${JSON.stringify(motion)}`);
        }
        report.compactTransition = { baseline, dispatch, intermediateFrames: frames.length };
        checks.push('Compact listening fits and expands through intermediate frames before dispatch');
      }
      wakeCases.push({ hidden, ...appHost.metrics });
    }

    await js(`
      setStateIdle(); resultsDisplay.textContent='';
      await cortana.setSetting({key:'closeToTray',value:false});
    `);
    win.hide();
    wakeFixtureEnabled = holdNextWake = true;
    await js("await cortana.setSetting({key:'heyCortana',value:true});");
    await waitFor(() => releaseWakeResult && win.isVisible() && js("return document.body.classList.contains('slim-mode');"),
      'Wake did not enter the compact window before dismissal');
    if (classic) await js("document.getElementById('close-btn').click();");
    else win.close();
    await waitFor(() => !win.isVisible() && !releaseWakeResult && fireListeningFixture &&
      js("const speech=await cortana.getSpeechCapabilities();return speech.state==='wake' && !speech.wakeBlocked;"),
      'Dismissing compact Cortana did not re-arm wake listening');
    fireListeningFixture();
    await waitFor(() => win.isVisible() && js("return resultsDisplay.textContent.includes('The local time is');"),
      'The next wake request after dismissal did not complete');
    checks.push('An immediate compact close re-arms wake and accepts another command without reopening manually');

    await waitFor(() => fireListeningFixture, 'Wake did not resume after the reply');
    win.hide();
    holdNextWake = true;
    fireListeningFixture();
    await waitFor(() => releaseWakeResult && win.isVisible() && js("return document.body.classList.contains('slim-mode');"),
      'Wake did not enter the compact window for interruption');
    await delay(325);
    releaseWakeResult();
    releaseWakeResult = null;
    await waitFor(() => js("return appContainer.classList.contains('wake-expanding');"),
      'Wake did not start the expansion');
    if (classic) await js("document.getElementById('close-btn').click();");
    else win.close();
    await waitFor(() => !win.isVisible() && fireListeningFixture, 'Closing during expansion did not resume wake');
    if (await js("return resultsDisplay.textContent.includes('The local time is');"))
      throw Error('Dismissal during expansion allowed a stale command to run');
    checks.push('Dismissing an expanding window suppresses the queued command');

    holdNextWake = true;
    fireListeningFixture();
    await waitFor(() => releaseWakeResult && win.isVisible() &&
      js("return document.body.classList.contains('slim-mode') && appContainer.classList.contains('visible');"),
      'Compact Cortana did not start opening');
    // Let Chromium commit the new visible styles before waiting on the entrance.
    await js(`
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      await Promise.allSettled(appContainer.getAnimations().map(animation=>animation.finished));
    `);
    if (classic) await js("document.getElementById('close-btn').click();");
    else win.close();
    await waitFor(() => !win.isVisible() && fireListeningFixture, 'The animated compact dismissal did not re-arm wake');
    const panelMotion = await js('return window.__compactPanelMotion;');
    const isMidSlide = frame => frame.offset > 1 && frame.offset < 23 && frame.opacity > 0 && frame.opacity < 1;
    if (!panelMotion.enter.some(frames => frames.some(isMidSlide)) ||
        !panelMotion.exit.at(-1)?.some(isMidSlide)) {
      throw Error(`Compact Cortana skipped its opening or dismissal motion: ${JSON.stringify(panelMotion)}`);
    }
    report.compactPanelMotion = panelMotion;
    checks.push('The top-aligned compact panel slides and fades on opening and dismissal');

    try {
      await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
      // Wait for Chromium to apply the media override to the hidden window
      // before starting a new capture or counting transitions from that capture.
      await waitFor(() => js(`return matchMedia('(prefers-reduced-motion: reduce)').matches &&
        getComputedStyle(appContainer).transitionProperty === 'none';`), 'Reduced motion did not take effect');
      const normalEntrances = await js('return window.__compactPanelMotion.enter.length;');
      holdNextWake = true;
      fireListeningFixture();
      await waitFor(() => releaseWakeResult && win.isVisible() && js("return document.body.classList.contains('slim-mode');"),
        'Reduced-motion wake did not enter the compact window');
      report.reducedEntrance = await js(`
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const style=getComputedStyle(appContainer);
        return {reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
          transition: style.transitionProperty, transform: style.transform, opacity: style.opacity,
          frames: window.__compactPanelMotion.enter.slice(${normalEntrances})};
      `);
      const entrance = report.reducedEntrance;
      if (!entrance.reduced || entrance.transition !== 'none' || entrance.transform !== 'none' ||
          entrance.opacity !== '1' || entrance.frames.some(frames => frames.some(isMidSlide))) {
        throw Error('Reduced Motion animated the compact entrance');
      }
      await js(`
        window.__reducedHeightTransitions=0;
        const animate=appContainer.animate;
        appContainer.animate=function(frames, options){
          if(frames.some(frame=>frame.height)) window.__reducedHeightTransitions++;
          return animate.call(this, frames, options);
        };
      `);
      releaseWakeResult();
      releaseWakeResult = null;
      await waitFor(() => js("return resultsDisplay.textContent.includes('The local time is');"),
        'Reduced-motion wake did not dispatch the command');
      await run('Reduced motion expands the window without a height transition', `
        return matchMedia('(prefers-reduced-motion: reduce)').matches &&
          window.__reducedHeightTransitions===0 && !document.body.classList.contains('slim-mode');
      `);
    } finally { win.webContents.debugger.detach(); }
    await js(`
      await cortana.setSetting({key:'heyCortana',value:false});
      await cortana.setSetting({key:'closeToTray',value:true});
    `);
    report.warmWake = wakeCases;
    checks.push('Wake handoffs reuse both preloaded models and open no second capture');
    await run('Windows recognition still types out words and cancellation interrupts playback', `
      const send=ipcRenderer.send, previousEngine=recognitionEngine;
      ipcRenderer.send=(channel,...args)=>['speech-start','speech-stop'].includes(channel)?undefined:send.call(ipcRenderer,channel,...args);
      try{
        recognitionEngine='winrt';
        await new Promise(resolve=>setTimeout(resolve,350)); micBtn.click();
        ipcRenderer.emit('speech-result',{}, {final:true,text:'obsolete utterance should disappear'});
        const firstWord=searchBar.value==='obsolete';
        _stopSpeechFromOutside();
        await new Promise(resolve=>setTimeout(resolve,350)); micBtn.click();
        await new Promise(resolve=>setTimeout(resolve,500));
        const cleared=searchBar.value==='';
        _stopSpeechFromOutside(); return firstWord && cleared;
      }finally{ipcRenderer.send=send;recognitionEngine=previousEngine;}
    `);
    await run('Local input failure offers specific microphone advice without exposing native details', `
      const send=ipcRenderer.send;
      ipcRenderer.send=(channel,...args)=>['speech-start','speech-stop'].includes(channel)?undefined:send.call(ipcRenderer,channel,...args);
      try{
        await new Promise(resolve=>setTimeout(resolve,350));micBtn.click();
        ipcRenderer.emit('speech-error',{}, {code:'LOCAL_INPUT_STALLED',message:'Native internal fixture detail'});
        const feedback=document.getElementById('speech-feedback');
        return !feedback.hidden && feedback.textContent.includes('microphone stopped sending audio') &&
          !feedback.textContent.includes('internal fixture detail');
      }finally{ipcRenderer.send=send;document.getElementById('speech-feedback').hidden=true;}
    `);
    const promises = require('node:fs/promises');
    const rename = promises.rename;
    promises.rename = async (from, to) => {
      if (to === path.join(profile, 'settings.json')) throw Object.assign(Error('Synthetic settings refusal'), { code: 'EACCES' });
      return rename(from, to);
    };
    try {
      await run('Failed engine save retains the committed local engine and the retryable selection', `
        await showSettingsUI();
        const select=document.getElementById('recognition-mode-select');
        select.value='commands';await select.onchange({target:select});
        return (await cortana.getSettings()).recognitionEngine==='sherpa-onnx' &&
          select.value==='commands' && !document.getElementById('settings-save-error').hidden;
      `);
    } finally { promises.rename = rename; }
    await run('Retrying the local selection clears the save failure', `
      const select=document.getElementById('recognition-mode-select');
      select.value='local';await select.onchange({target:select});
      return document.getElementById('settings-save-error').hidden &&
        (await cortana.getSettings()).recognitionEngine==='sherpa-onnx';
    `);
    await run('Runtime cleanup warning does not falsely say the stored preference failed', `
      const invoke=ipcRenderer.invoke;
      try{
        ipcRenderer.invoke=async(channel,...args)=>channel==='set-settings'?
          {success:true,speechWarning:'Preference saved; restart Cortana to release the microphone.'}:invoke.call(ipcRenderer,channel,...args);
        await saveSetting('speechInputDeviceId',speechInputDeviceId);
        return document.getElementById('settings-saved-toast').textContent==='Saved; restart Cortana' &&
          document.getElementById('settings-save-error').textContent.includes('Preference saved');
      }finally{ipcRenderer.invoke=invoke;document.getElementById('settings-save-error').hidden=true;}
    `);
    win.show();
    win.focus();
    await js(`await showSettingsUI(); document.getElementById('recognition-mode-select').closest('.settings-section').scrollIntoView({block:'start'});`);
    await run('Local controls accommodate long device names and keyboard focus', `
      const select=document.getElementById('speech-input-select'),content=document.querySelector('.settings-content');
      if(select.options.length>1)select.options[1].textContent='Microphone '+ 'Long device name '.repeat(14);
      const before=select.getBoundingClientRect(),bounds=content.getBoundingClientRect();
      select.focus();
      return document.activeElement===select && before.width>0 &&
        before.left>=bounds.left && before.right<=bounds.right+1 && content.scrollWidth<=content.clientWidth+1;
    `);
    win.webContents.debugger.attach('1.3');
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    await run('Local voice controls remain usable with reduced motion', `
      return matchMedia('(prefers-reduced-motion: reduce)').matches &&
        !document.getElementById('local-speech-settings').hidden &&
        !document.getElementById('speech-input-select').disabled;
    `);
    win.webContents.debugger.detach();
    await delay(300);
    try { fs.writeFileSync(path.join(output, `${label}.png`), (await win.webContents.capturePage()).toPNG()); }
    catch (error) { throw Error(`Local Settings screenshot failed: ${error.message}; visible=${win.isVisible()}, minimized=${win.isMinimized()}`); }
    await run('Windows offline mode remains selectable without the online-consent warning', `
      const select=document.getElementById('recognition-mode-select');select.value='commands';await select.onchange({target:select});
      const saved=await cortana.getSettings();
      return saved.recognitionEngine==='winrt' && saved.recognitionMode==='commands' && saved.recognitionEngineSelected &&
        document.getElementById('local-speech-settings').hidden &&
        !document.getElementById('hey-cortana-toggle').disabled &&
        document.getElementById('online-speech-warning').style.display==='none';
    `);
    report.fixtureCaptures = captures;
    report.blockedRequests = blockedRequests;
  } catch (error) {
    report.error = error.message;
    process.exitCode = 1;
  } finally {
    fs.writeFileSync(path.join(output, `${label}.json`), JSON.stringify(report, null, 2));
    console.log('LOCAL_SPEECH_SMOKE', JSON.stringify(report));
    clearTimeout(watchdog);
    if (report.error) app.once('will-quit', event => { event.preventDefault(); app.exit(1); });
    app.quit();
  }
});
