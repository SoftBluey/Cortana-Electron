const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { bounded, errorDetails } = require('./speech-controller');

async function run({ app, window, speech }) {
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const results = { packaged: app.isPackaged, versions: process.versions, profile: app.getPath('userData') };
  const watchdog = setTimeout(() => app.exit(1), 45000);
  try {
    await delay(6000);
    if (process.platform === 'linux') {
      const { screen } = require('electron');
      const { effectiveWorkArea } = require('./linux');
      const bounds = window.getBounds();
      const backend = app.commandLine.getSwitchValue('ozone-platform');
      const display = screen.getDisplayMatching(bounds);
      const workArea = effectiveWorkArea(display, {
        backend,
        isPrimary: display.id === screen.getPrimaryDisplay().id,
      });
      results.window = {
        backend,
        bounds,
        workArea,
        ...(JSON.stringify(workArea) !== JSON.stringify(display.workArea) ? { rawWorkArea: display.workArea } : {}),
      };
    }
    results.renderer = await window.webContents.executeJavaScript(`({ initialized: !!anim, notebookReady: typeof notebookData === 'object', speech: speechDiagnostics })`);
    results.referenceFonts = await window.webContents.executeJavaScript(`Array.from(document.fonts)
      .filter(font => font.family.endsWith('1607') && font.status === 'loaded')
      .map(font => font.family + ' ' + font.weight)`);
    if (app.isPackaged) {
      const ready = await window.webContents.executeJavaScript(`document.documentElement.matches(
        '.classic-type.classic-symbols.classic-rail.classic-search.classic-soundlines.classic-tray.classic-folder.classic-music')`);
      if (!ready || results.referenceFonts.length !== 9) throw Error('Incomplete packaged Windows 10 fonts or artwork');
    }
    results.features = await window.webContents.executeJavaScript(`(async()=>({
      isolated:typeof require==='undefined'&&typeof process==='undefined'&&typeof cortana.invoke==='undefined',
      lists:typeof CortanaLists.parse==='function'&&CortanaLists.parse('add milk to my shopping list').action==='add',
      timers:Array.isArray(await cortana.getTimers()),
      version:await cortana.getAppVersion(),
      media:await cortana.mediaState()
    }))()`);
    if (process.argv.includes('--diagnostic-settings')) {
      // Diagnostic launches always create a new profile. Exercise the same named
      // bridge and atomic writer as Settings without exposing the rest of the file.
      const changed = await window.webContents.executeJavaScript(`(async () => {
        const current = (await cortana.getSettings()).timeFormat;
        if (!['auto', '12', '24'].includes(current)) throw Error('Invalid initial time format.');
        const value = current === '24' ? '12' : '24';
        const saved = await cortana.setSetting({ key: 'timeFormat', value });
        if (!saved.success || (await cortana.getSettings()).timeFormat !== value) throw Error('Settings round trip failed.');
        return value;
      })()`);
      const settings = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'settings.json'), 'utf8'));
      if (settings.timeFormat !== changed) throw Error('The packaged setting did not reach disk.');
      results.settingsPersisted = true;
    }
    if (process.platform === 'win32' && process.argv.includes('--diagnostic-eva')) {
      results.eva = await bounded(window.webContents.executeJavaScript(`(async () => {
        const voice = availableVoices.find(v => CortanaVoicePolicy.isEva(v));
        if (!voice || !(await cortana.evaVoiceStatus()).recordings) return false;
        ttsEngine = 'system';
        preferredVoiceName = voice.name;
        // Check the media path specifically. A Web Speech fallback also completes.
        for (const text of ["I can't connect at the moment. Try again in a little bit.", "The time is 7:05 AM."]) {
          const result = await cortana.synthesizeWindowsTts({ text, voice: voice.name, language: voice.lang, pitch: 1, rate: 1 });
          if (result.filePath) await cortana.releaseTtsFile(result.filePath);
          if (result.evaMode !== (text.startsWith('The time') ? 'mixed' : 'recorded')) return false;
          const done = new Promise(resolve => speak(text, resolve));
          let generated = false;
          const check = setInterval(() => { if (currentSpeechAudio?.currentTime > 0) generated = true; }, 50);
          const played = await done;
          clearInterval(check);
          if (!played || !generated) return false;
        }
        return true;
      })()`), null, 30000);
      if (!results.eva) throw Error('Eva recording and mixed reply check failed');
    }
    if (process.platform === 'linux' && process.argv.includes('--diagnostic-system-voice')) {
      results.systemVoiceCompleted = false;
      try {
        results.systemVoiceCompleted = await bounded(window.webContents.executeJavaScript(`(async () => {
          ttsEngine = 'system';
          await new Promise(resolve => speak('Cortana speech verification.', resolve));
          return !!currentVoice && document.getElementById('speech-feedback').hidden;
        })()`), null, 15000);
      } catch (error) {
        throw Object.assign(Error(`System voice verification failed: ${error.message}`), {
          advice: 'Check whether Speech Dispatcher and its audio backend report completion.',
        });
      }
      if (!results.systemVoiceCompleted) throw Error('The system voice did not complete the test phrase.');
    }
    results.capabilities = speech.capabilities();
    if (process.argv.includes('--skip-speech')) results.microphoneTestSkipped = true;
    if (process.argv.includes('--diagnostic-screenshot')) {
      const screenshot = await window.webContents.capturePage();
      await fs.writeFile(path.join(app.getPath('userData'), 'window.png'), screenshot.toPNG());
    }
    const fixture = process.argv.find(value => value.startsWith('--diagnostic-local-wave='))?.slice('--diagnostic-local-wave='.length);
    if (fixture) {
      const root = process.argv.find(value => value.startsWith('--diagnostic-dir='))?.slice('--diagnostic-dir='.length);
      if (!root || !path.isAbsolute(fixture) || !fixture.toLowerCase().startsWith(root.toLowerCase() + path.sep)) {
        throw Error('Local speech fixtures must be inside the explicit .verification directory.');
      }
      const { utilityProcess } = require('electron');
      const { transcribeLocalWave, getLocalSpeechInputs } = require('./local-speech');
      const { modelDirectory, MODEL_ID, MODEL_REVISION } = require('./speech-model');
      const inputs = await getLocalSpeechInputs({ fork: utilityProcess.fork });
      const result = await transcribeLocalWave({ fork: utilityProcess.fork,
        modelDirectory: modelDirectory(app.isPackaged, process.resourcesPath), waveFile: fixture });
      const expected = process.argv.find(value => value.startsWith('--diagnostic-expected-sha256='))?.slice('--diagnostic-expected-sha256='.length);
      results.localSpeech = { source: 'fixture', hardwareCapture: false, inputCount: inputs.length,
        model: MODEL_ID, modelRevision: MODEL_REVISION, textPresent: !!result.text.trim(),
        modelLoadMs: result.modelLoadMs, decodingMs: result.decodingMs, memoryMiB: result.memory / 1048576 };
      if (expected) {
        if (!/^[a-f0-9]{64}$/i.test(expected)) throw Error('Invalid expected speech fixture hash.');
        results.localSpeech.fixtureMatched = crypto.createHash('sha256').update(result.text.trim().toLowerCase()).digest('hex') === expected.toLowerCase();
        if (!results.localSpeech.fixtureMatched) throw Error('The packaged local speech fixture did not match.');
      }
      const wakeFixture = process.argv.find(value => value.startsWith('--diagnostic-wake-wave='))?.slice('--diagnostic-wake-wave='.length);
      if (wakeFixture) {
        if (!path.isAbsolute(wakeFixture) || !wakeFixture.toLowerCase().startsWith(root.toLowerCase() + path.sep)) {
          throw Error('Wake fixtures must be inside the explicit .verification directory.');
        }
        const { transcribeWakeWave } = require('./local-speech');
        const { wakeModelDirectory } = require('./speech-model');
        const wake = await transcribeWakeWave({ fork: utilityProcess.fork,
          modelDirectory: modelDirectory(app.isPackaged, process.resourcesPath),
          wakeDirectory: wakeModelDirectory(app.isPackaged, process.resourcesPath), waveFile: wakeFixture });
        const matched = !!wake.wakeDetected && !!wake.text && crypto.createHash('sha256')
          .update(wake.text.trim().toLowerCase()).digest('hex') === expected?.toLowerCase();
        results.localWake = { fixtureMatched: matched, wakeDetected: !!wake.wakeDetected, hardwareUtterance: false };
        if (!matched) throw Error('The packaged wake-to-command fixture did not match.');
      }
      if (process.argv.includes('--diagnostic-capture-probe')) {
        const { probeLocalCapture } = require('./local-speech');
        const { wakeModelDirectory } = require('./speech-model');
        results.liveCapture = [];
        for (const wake of [false, true]) results.liveCapture.push(await probeLocalCapture({
          fork: utilityProcess.fork, modelDirectory: modelDirectory(app.isPackaged, process.resourcesPath),
          wakeDirectory: wakeModelDirectory(app.isPackaged, process.resourcesPath),
        }, wake));
      }
    }
    if (speech.bindings && !results.microphoneTestSkipped) {
      // Compile, start and cancel a local wake grammar; never save recognized speech.
      const b = speech.bindings;
      const rec = new b.SpeechRecognizer();
      let session;
      try {
        rec.constraints.append(new b.SpeechRecognitionListConstraint(['Cortana'], 'packaged-probe'));
        const compilation = await bounded(rec.compileConstraintsAsync(), null, 10000);
        results.compilation = compilation.status;
        if (compilation.status === b.SpeechRecognitionResultStatus.Success) {
          session = rec.continuousRecognitionSession;
          await bounded(session.startAsync(), null, 10000);
          await delay(1000);
          await bounded(session.cancelAsync(), null, 5000);
          session = null;
          results.microphoneStartCancel = true;
        }
      } finally {
        if (session) await bounded(session.cancelAsync(), null, 3000).catch(() => {});
        rec.close();
      }
    }
  } catch (error) { results.error = errorDetails(error); }
  finally {
    await fs.writeFile(path.join(app.getPath('userData'), 'smoke-result.json'), JSON.stringify(results, null, 2));
    console.log('DIAGNOSTIC_SMOKE', JSON.stringify(results));
    clearTimeout(watchdog);
    if (results.error) app.once('will-quit', event => { event.preventDefault(); app.exit(1); });
    app.quit();
  }
}
module.exports = { run };
