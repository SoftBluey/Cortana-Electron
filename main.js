const path = require("path");
const {
  app,
  BrowserWindow,
  clipboard,
  screen,
  ipcMain,
  shell,
  nativeImage,
  Notification,
  Tray,
  Menu,
  dialog,
  systemPreferences,
  powerMonitor,
  globalShortcut,
  utilityProcess,
  safeStorage,
} = require("electron");

function hasControlChars(str) {
  return /[\0-\x1f\x7f]/.test(str);
}

const isLinux = process.platform === 'linux';
const appImage = isLinux && app.isPackaged ? require('./lib/linux').appImagePath() : undefined;
const CortanaI18n = require('./lib/i18n');
const CortanaCustomActions = require('./lib/custom-actions');
const { createAccountManager } = require('./lib/account-sync');
const { buildCloudBackup, sanitizeRestoredBackup, buildCollectionsBackup, sanitizeRestoredCollections, mergeCollections } = require('./lib/account-backup');
const { isEva } = require('./lib/voice-policy');
const { renderEva } = require('./lib/eva-audio');
const { localize, plural } = CortanaI18n;
// The language comes from the saved setting, or the system languages when it is 'auto'.
const LOCALES_FOLDER = path.join(__dirname, 'locales');
// Every bundled locale file ("de", "pt_BR"), so a new translation works without code changes.
const availableLanguages = (() => {
  // require('fs') here: fssync is declared further down, and reading it this early would throw.
  try { return require('fs').readdirSync(LOCALES_FOLDER).filter(name => /^[a-z]{2,3}(?:[-_][A-Za-z\d]+)*\.json$/i.test(name)).map(name => name.slice(0, -5)); }
  catch (error) { console.error('Could not list translations; using English:', error.message); return ['en']; }
})();
let translations = { language: 'en', messages: {}, available: availableLanguages };
function loadTranslations() {
  const folder = LOCALES_FOLDER;
  try {
    const available = availableLanguages;
    const chosen = settings?.language && settings.language !== 'auto' ? [settings.language] : app.getPreferredSystemLanguages();
    const language = CortanaI18n.pickLocale(chosen, available);
    const messages = {};
    if (language !== 'en') {
      for (const [key, value] of Object.entries(JSON.parse(fssync.readFileSync(path.join(folder, `${language}.json`), 'utf8')))) {
        if (typeof value === 'string' && value) messages[key] = value;
      }
    }
    translations = { language, messages, available };
  } catch (error) {
    console.error('Failed to load translations; using English:', error.message);
    translations = { language: 'en', messages: {}, available: availableLanguages };
  }
  CortanaI18n.use(translations.messages, translations.language);
}

function relaunch(extraArgs = []) {
  // Electron's default relaunch is retained for Windows and unpacked apps.
  const args = [...process.argv.slice(1), ...extraArgs];
  if (appImage) {
    // Restart from the image on disk after its previous FUSE mount is gone.
    return app.relaunch({ execPath: appImage, args: ['--appimage-extract-and-run', ...args] });
  }
  if (extraArgs.length) return app.relaunch({ args });
  return app.relaunch();
}

// electron-builder's AppRun may inject this flag when user namespaces are unavailable.
if (isLinux && app.isPackaged && app.commandLine.hasSwitch('no-sandbox')) {
  dialog.showErrorBox('Cortana Electron could not start',
    'Chromium sandboxing is required. Check your distribution’s unprivileged user namespace policy.');
  app.exit(1);
  return;
}

// Electron adds its automatic backend to app.commandLine before main.js runs.
// Only a switch on the original command line is an explicit override.
if (isLinux && process.env.DISPLAY && app.commandLine.getSwitchValue('ozone-platform') === 'wayland' &&
    !process.argv.some(arg => arg === '--ozone-platform' || arg.startsWith('--ozone-platform='))) {
  relaunch(['--ozone-platform=x11']);
  app.exit(0);
  return;
}

if (isLinux) app.commandLine.appendSwitch('enable-speech-dispatcher');

// Keep Chromium's classic (non-Fluent) scrollbar renderer. Must run before
// app.whenReady()/any window is created.
app.commandLine.appendSwitch("disable-features", "FluentScrollbar,FluentOverlayScrollbar");

const { pathToFileURL } = require("node:url");
const https = require("https");
const http = require("http");
const crypto = require("crypto");
const { exec, execFile, spawn } = require("child_process");
const animations = require('./lib/animation-loader').createAnimationLoader();
app.on('will-quit', () => animations.dispose());
const fs = require("fs/promises");
const fssync = require("fs");
const cityTimezones = require("city-timezones");
const { EdgeTTS } = require('./lib/edge-tts');
const os = require("os");
const { SpeechController, errorDetails } = require('./lib/speech-controller');
const localSpeechModule = require('./lib/local-speech');
const { getLocalSpeechInputs, validSpeechInputId } = localSpeechModule;
let localSpeech = null;
// One warm local speech process is reused; it unloads after a quiet period unless wake keeps it busy.
// The recognizer follows the app language, which only changes with a relaunch.
function localSpeechHost() {
  const language = speechModelFor(CortanaI18n.current()) ? CortanaI18n.current() : 'en';
  const model = speechModelFor(language);
  return localSpeech ||= localSpeechModule.createLocalSpeechHost({
    fork: utilityProcess.fork, modelDirectory: speechModelDirectory(model), modelId: model.id, language,
    wakeDirectory: wakeModelDirectory(app.isPackaged, process.resourcesPath), idleMs: 15 * 60 * 1000,
  });
}
const { modelDirectory, modelAvailable, wakeModelDirectory, WAKE_FILES, ENGLISH_MODEL, speechModelFor, modelSize, speechModelCache } = require('./lib/speech-model');
const { downloadSpeechModel } = require('./lib/speech-download');
const speechModelDirectory = model => modelDirectory(
  app.isPackaged,
  process.resourcesPath,
  model,
  !model.bundled && settings.speechModelDir ? settings.speechModelDir : undefined,
);
let speechModelDownload = null;
let speechModelMoving = false;
const { createWriter, createSettingsSaver, createMutationQueue, validNotebook, migrateInterfaceSettings,
  migrateFirstRunSettings, migrateRecognitionSettings } = require('./lib/preferences');
const { createUpdater } = require('./lib/updater');
const { parseShortcut } = require('./lib/shortcuts');
const { normalizeEndpoint, isLoopback } = require('./lib/ai-endpoint');
const { validRecurrence, nextOccurrence, validRecurrenceClock } = require('./lib/recurrence');
const { createMedia } = require('./lib/media');
const { createTimers } = require('./lib/timers');
const { createStartup } = require('./lib/startup');
const { validSpeakerId, parseWasapiEndpointGuid, isBluetoothHandsFreeInput } = require('./lib/audio-device-policy');
const { createHeadsetButtonController, validHeadsetFallbackKey, parseActivateArgs } = require('./lib/headset-button');
const { createAlerts } = require('./lib/alerts');
const linux = isLinux ? require('./lib/linux') : null;
const APP_ID = 'com.blueysoft.cortana-electron';
const atomicWriteFile = createWriter();
const generatedTtsFiles = new Set();
const MAX_TTS_TEXT_LENGTH = 4096;
let windowsSynthesis = null;
const mutateReminders = createMutationQueue();
let speech = null;
let headsetButton = null;
let appScanInterval = null;
let registeredHotkey = '';
const bluetoothInputCache = new Map();

async function detectBluetoothHfpInput({ inputDeviceId = '', inputLabel = '', inputInterfaceType = '' } = {}) {
  if (inputInterfaceType === 'bluetooth') return true;
  if (inputInterfaceType === 'usb' || inputInterfaceType === 'built-in') return false;
  if (/\bbluez\b|bluez_(?:input|source)/i.test(inputDeviceId)) return true;
  if (process.platform === 'win32') {
    const guid = parseWasapiEndpointGuid(inputDeviceId);
    if (guid) {
      if (bluetoothInputCache.has(guid)) return bluetoothInputCache.get(guid);
      const result = await new Promise(resolve => {
        execFile(
          'reg.exe',
          [
            'query',
            `HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\MMDevices\\Audio\\Capture\\${guid}\\Properties`,
            '/v',
            '{a45c254e-df1c-4efd-8020-67d146a850e0},24',
          ],
          { windowsHide: true, timeout: 1500, maxBuffer: 4096 },
          (error, stdout) => {
            if (error) { resolve(null); return; }
            const match = String(stdout || '').match(/REG_SZ\s+(\S+)/i);
            resolve(match ? /^BTH/i.test(match[1]) : null);
          },
        );
      });
      if (typeof result === 'boolean') {
        bluetoothInputCache.set(guid, result);
        return result;
      }
    }
  }
  return isBluetoothHandsFreeInput(inputLabel, inputDeviceId, inputInterfaceType);
}
let recordingAssistantShortcut = false;
let notebook = { notes: '', todos: [], introduced: false };
let NOTEBOOK_FILE;
let diagnosticsFile;
let diagnosticWrite = Promise.resolve();
const diagnosticEvents = [];
let settingsWritable = true;
let notebookWritable = true;
let remindersWritable = true;
// Explicit diagnostic mode creates its own profile and skips Windows startup registration.
const diagnosticSmoke = process.argv.includes('--diagnostic-smoke');
// Linux uses XDG autostart with the installed executable or the stable AppImage file.
const startup = createStartup(isLinux ? { isPackaged: app.isPackaged, ...linux.loginItems(APP_ID) } : app,
  { name: APP_ID, diagnostic: diagnosticSmoke, executable: appImage || process.execPath });
if (diagnosticSmoke) {
  const requested = process.argv.find(value => value.startsWith('--diagnostic-dir='))?.slice('--diagnostic-dir='.length);
  if (requested && (!path.isAbsolute(requested) || path.basename(requested) !== '.verification')) {
    throw new Error('The diagnostic directory must be an absolute .verification directory.');
  }
  const root = requested || os.tmpdir();
  fssync.mkdirSync(root, { recursive: true });
  const profile = fssync.mkdtempSync(path.join(root, 'cortana-smoke-'));
  app.setPath('userData', profile);
  if (process.argv.some(value => value.startsWith('--diagnostic-local-wave='))) {
    fssync.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
      firstRunComplete: true, firstRunRelease: 'tour-v2', openAtLogin: false,
      heyCortana: false, listeningSounds: false, ttsEngine: 'system',
      isMovable: !process.argv.includes('--classic'),
    }));
  }
}

function logSpeech(stage, details = {}) {
  const record = { timestamp: new Date().toISOString(), stage, ...details };
  diagnosticEvents.push(record);
  if (diagnosticEvents.length > 100) diagnosticEvents.shift();
  if (diagnosticSmoke || process.argv.includes('--speech-debug')) console.log('[speech]', stage, details);
  if (diagnosticsFile) {
    diagnosticWrite = diagnosticWrite.then(async () => {
      try {
        const stat = await fs.stat(diagnosticsFile).catch(() => null);
        if (stat?.size > 1024 * 1024) await fs.rename(diagnosticsFile, diagnosticsFile + '.previous').catch(() => {});
        await fs.appendFile(diagnosticsFile, JSON.stringify(record) + '\n');
      } catch (error) { console.error('Could not write speech diagnostics:', error.message); }
    });
  }
}

function cancelManualSpeech(reason = 'manual-cancel') {
  // Hiding an idle window must not tear down and reopen wake capture.
  if (speech?.active?.kind === 'wake') return;
  speech?.stop(true, typeof reason === 'string' ? reason : 'manual-cancel')
    .catch(error => logSpeech('stop-failed', errorDetails(error)));
}

function activateAssistant({ startListening = true, toggle = false, source = 'hotkey' } = {}) {
  if (!mainWindow || mainWindow.isDestroyed() || isClosing) return;
  if (alerts.dismissRinging()) return;
  if (toggle && startListening && speech?.active?.kind === 'manual') {
    cancelManualSpeech('headset-toggle-stop');
    mainWindow.webContents.send('speech-force-stop', 'headset-toggle');
    return;
  }
  if (startListening) {
    // Clear Settings pause immediately so a headset/hotkey trigger is never
    // dropped while waiting for the window reveal animation to close Settings.
    if (isSettingsVisible) {
      isSettingsVisible = false;
      updateSpeechPause();
      mainWindow.webContents.send('settings-force-close');
    }
    if (settings.recognitionEngine === 'sherpa-onnx') speech?.initialize();
  }
  showWindow();
  if (startListening) mainWindow.webContents.send('activate-assistant', { source, toggle });
}

function registerAssistantHotkey(accelerator) {
  if (accelerator === registeredHotkey) return { success: true, accelerator };
  if (!accelerator) {
    if (registeredHotkey) globalShortcut.unregister(registeredHotkey);
    registeredHotkey = '';
    return { success: true, accelerator: '' };
  }
  if (headsetButton?.status().fallbackKey && accelerator.toLowerCase() === headsetButton.status().fallbackKey.toLowerCase()) {
    return { success: false, error: 'This shortcut is already used as your headset fallback button. Choose a different combination.' };
  }
  try {
    const registered = globalShortcut.register(accelerator, () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (recordingAssistantShortcut && mainWindow.isFocused()) {
        mainWindow.webContents.send('assistant-shortcut-reused');
        return;
      }
      activateAssistant({ startListening: settings.hotkeyStartsListening, toggle: false, source: 'hotkey' });
    });
    if (!registered) return { success: false, error: isLinux ? localize('This shortcut is already in use. Choose a different combination.') : localize('This shortcut is already in use by Windows or another app. Choose a different combination.') };
    if (registeredHotkey) globalShortcut.unregister(registeredHotkey);
    registeredHotkey = accelerator;
    return { success: true, accelerator };
  } catch (_) { return { success: false, error: localize('That shortcut is not valid. Record another combination, such as Ctrl+Shift+C.') }; }
}

// Electron script entry points otherwise report Electron's own version.
const APP_VERSION = require('./package.json').version;

process.stdout.on('error', (err) => {
  if (err.code === 'EPIPE') { /* ignore broken pipe from WASM debug logs */ }
});

let mainWindow;
let windowRevealTimer;
const WINDOWS_REVEAL_DELAY_MS = 275;
let rendererReadyForAlerts = false;
const pendingRendererAlerts = [];
const alerts = createAlerts({
  onChange: state => {
    if (rendererReadyForAlerts && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('alert-state', state);
    }
  },
  snooze: (alert, minutes) => alert.kind === 'timer'
    ? timers.start({ ms: minutes * 60000, label: alert.label })
    : createReminder({ text: alert.label, time: new Date(Date.now() + minutes * 60000).toISOString(),
      sound: alert.sound, collectionItem: alert.collectionItem, recurrence: null, recurrenceClock: null }),
});

function offerAlert(kind, label, sound, collectionItem) {
  const loop = settings.ringUntilDismissed;
  const title = kind === 'timer' ? localize('Timer') : localize('Reminder');
  const name = notebook.profile?.name.trim();
  // Alarms are stored with the English text 'Alarm'; localize it only for display.
  const shown = kind === 'reminder' && label === 'Alarm' ? localize('Alarm') : label;
  const message = kind === 'timer'
    ? (shown ? localize("{label}: time's up!", { label: shown }) : localize("Time's up!"))
    : name ? localize("{name}, it's time for: {label}", { name, label: shown }) : localize("it's time for: {label}", { label: shown });
  if (Notification.isSupported()) {
    const notification = new Notification({
      title,
      body: message,
      icon: isLinux ? iconPath : path.join(assetsPath, 'cortana.png'),
      silent: loop || Boolean(settings.speakerDeviceId || settings.listeningSpeakerDeviceId),
    });
    notification.on('click', showWindow);
    notification.show();
  }
  alerts.add({ id: crypto.randomUUID(), kind, label, sound, loop, collectionItem });
}

function sendRendererAlert(channel, details) {
  if (rendererReadyForAlerts && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, details);
  } else {
    pendingRendererAlerts.push([channel, details]);
  }
}
// Windows 10 1607 at 100% scale, 48 for Start and 344 for the search box.
const { classicDefaultSize, clampClassicSize, classicWindowBounds } = require('./lib/classic-bounds');
const winWidth = 392;
const winHeight = 640;
let isSettingsVisible = false;
let tray = null;
let isClosing = false;
let quitAfterDismiss = false;
let pendingClockRequests = 0;
let dismissTimer = null;
let compactWake = false;
let fullWakeSize = null;
let systemSuspended = false;
let lastHiddenTime = 0;

let applicationCache = new Map();
let steamRootsCache = [];
const { isSteamGameUri, steamAppIdFromUri, scanSteamGames, findSteamGameIcon } = require('./lib/steam-apps');
const { applicationIcons, windowsIcon, linuxIcon } = require('./lib/application-icons');
const appIcons = applicationIcons(file => {
  if (isSteamGameUri(file)) return findSteamGameIcon(steamAppIdFromUri(file), steamRootsCache);
  return isLinux
    ? linuxIcon(file, linux.applicationFolders())
    : windowsIcon(file, { app, shell, nativeImage });
});
let lastAppScanTime = 0;

let reminders = [];

let timers;
let accountManager = null;
let autoAccountSyncInterval = null;
let initialAccountSyncTimer = null;
let autoSettingsBackupTimer = null;
let autoCollectionsBackupTimer = null;
let collectionsSyncInFlight = null;

function scheduleAutoSettingsBackup() {
  const google = accountManager?.getPublicStatus?.()?.providers?.google;
  if (!google?.connected || !google.features?.autoSync || !google.features?.cloudBackup) return;
  clearTimeout(autoSettingsBackupTimer);
  autoSettingsBackupTimer = setTimeout(() => {
    const payload = buildCloudBackup(settings, notebook, { appVersion: app.getVersion() });
    void accountManager.uploadSettingsBackup('google', payload).catch(() => {});
  }, 3000);
}

function scheduleAutoCollectionsBackup() {
  const google = accountManager?.getPublicStatus?.()?.providers?.google;
  if (!google?.connected || !google.features?.autoSync || !google.features?.collectionsBackup) return false;
  clearTimeout(autoCollectionsBackupTimer);
  autoCollectionsBackupTimer = setTimeout(() => {
    autoCollectionsBackupTimer = null;
    const payload = buildCollectionsBackup(notebook, { appVersion: app.getVersion() });
    void accountManager.uploadCollectionsBackup('google', payload).catch(() => {});
  }, 600);
  return true;
}

async function flushPendingCollectionsBackup() {
  if (!autoCollectionsBackupTimer) return;
  clearTimeout(autoCollectionsBackupTimer);
  autoCollectionsBackupTimer = null;
  const google = accountManager?.getPublicStatus?.()?.providers?.google;
  if (!google?.connected || !google.features?.collectionsBackup) return;
  const payload = buildCollectionsBackup(notebook, { appVersion: app.getVersion() });
  await accountManager.uploadCollectionsBackup('google', payload).catch(() => {});
}

async function syncCollectionsWithDrive() {
  if (collectionsSyncInFlight) return collectionsSyncInFlight;
  collectionsSyncInFlight = (async () => {
    await flushPendingCollectionsBackup().catch(() => {});
    const google = accountManager?.getPublicStatus?.()?.providers?.google;
    if (!google?.connected || !google.features?.collectionsBackup || !notebookWritable) {
      return { changed: false, uploaded: false };
    }
    let changed = false;
    const dl = await accountManager.downloadCollectionsBackup('google').catch(() => ({ success: false }));
    if (dl?.success) {
      const sanitized = sanitizeRestoredCollections(dl.backup);
      if (sanitized.valid) {
        const merged = mergeCollections(notebook.collections || [], sanitized.collections);
        if (merged.changed) {
          const nextNotebook = { ...notebook, collections: merged.collections };
          if (validNotebook(nextNotebook)) {
            await atomicWriteFile(NOTEBOOK_FILE, JSON.stringify(nextNotebook, null, 2));
            notebook = nextNotebook;
            changed = true;
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('notebook-updated', notebook);
            }
          }
        }
        const remoteSerialized = JSON.stringify(sanitized.collections || []);
        const mergedSerialized = JSON.stringify(notebook.collections || []);
        if (remoteSerialized !== mergedSerialized) {
          const payload = buildCollectionsBackup(notebook, { appVersion: app.getVersion() });
          await accountManager.uploadCollectionsBackup('google', payload).catch(() => {});
          return { changed, uploaded: true };
        }
        return { changed, uploaded: false };
      }
    } else if (dl?.notFound && Array.isArray(notebook.collections) && notebook.collections.length > 0) {
      const payload = buildCollectionsBackup(notebook, { appVersion: app.getVersion() });
      await accountManager.uploadCollectionsBackup('google', payload).catch(() => {});
      return { changed: false, uploaded: true };
    }
    return { changed: false, uploaded: false };
  })().finally(() => {
    collectionsSyncInFlight = null;
  });
  return collectionsSyncInFlight;
}

async function runBackgroundAccountSync() {
  const google = accountManager?.getPublicStatus?.()?.providers?.google;
  if (!google?.connected || !google.features?.autoSync) return;
  if (google.features?.calendar || google.features?.tasks) {
    try {
      const result = await accountManager.syncNow({
        provider: 'google',
        getNotebook: () => notebook,
        saveNotebook: async (candidate) => {
          if (!notebookWritable || !validNotebook(candidate)) return;
          await atomicWriteFile(NOTEBOOK_FILE, JSON.stringify(candidate, null, 2));
          notebook = candidate;
        },
      });
      if (result?.localTodosChanged && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('notebook-updated', notebook);
      }
    } catch (_) {}
  }
  if (google.features?.collectionsBackup) {
    await flushPendingCollectionsBackup().catch(() => {});
  }
}

const DEFAULT_SETTINGS = {
  interfaceRelease: 8,
  firstRunComplete: false,
  firstRunRelease: '',
  showHomeSuggestions: true,
  useSidebarAccent: false,
  useListeningLetters: false,
  openAtLogin: true,
  preferredVoice: "Microsoft Zira",
  speakerDeviceId: "",
  speakerDeviceLabel: "",
  listeningSpeakerDeviceId: "",
  listeningSpeakerDeviceLabel: "",
  searchEngine: "bing",
  themeColor: "#0078d7",
  orbSkin: 'cortana',
  useWindowsAccent: false,
  customActions: [],
  isMovable: false,
  classicWidth: 0,
  classicHeight: 0,
  pitch: 1,
  rate: 1,
  idleGreetingMode: "random",
  specificIdleGreeting: "What's on your mind?",
  customIdleGreeting: "",
  reminderSound: "notify.wav",
  ringUntilDismissed: false,
  useWindowsClock: true,
  ttsEngine: "edge",
  edgeVoice: "en-US-JennyNeural",
  timeFormat: "auto",
  weatherUnits: "metric",
  openaiApiKey: "",
  aiEnabled: false,
  aiSystemPrompt: "You are Cortana, Microsoft's virtual assistant. Be helpful, concise, and friendly. Keep responses brief and conversational. Do not use markdown formatting.",
  aiModel: "gpt-4o-mini",
  aiApiUrl: "https://api.openai.com/v1/chat/completions",
  aiProvider: "",
  useEverythingSearch: false,
  heyCortana: false,
  recognitionEngine: ['win32', 'linux'].includes(process.platform) && process.arch === 'x64' ? 'sherpa-onnx' : 'winrt',
  recognitionEngineSelected: false,
  recognitionMode: 'dictation',
  speechInputDeviceId: '',
  speechInputDeviceLabel: '',
  speechModelDir: '',
  listeningSounds: true,
  everythingPort: 80,
  closeToTray: true,
  assistantHotkey: "",
  hotkeyStartsListening: false,
  language: 'auto',
  headsetAssistantButton: true,
  headsetFallbackTrigger: "",
  headsetRfcommHfp: false,
};

let settings = {
  ...DEFAULT_SETTINGS,
  customActions: [],
};
let SETTINGS_FILE;
let REMINDERS_FILE;
let iconPath;
let assetsPath;
let onlineSpeechEnabled = false;
let windowsBuildRead;

function readRegistryDword(key, value) {
  return new Promise((resolve) => {
    execFile('reg.exe', ['query', key, '/v', value], { timeout: 3000, windowsHide: true }, (error, stdout) => {
      const match = !error && stdout.match(/\sREG_DWORD\s+0x([\da-f]{1,8})\s*$/im);
      resolve(match ? Number.parseInt(match[1], 16) : null);
    });
  });
}

// Re-check consent for every manual dictation attempt because it can change at runtime.
async function checkOnlineSpeechEnabled() {
  if (process.platform !== 'win32') return false;
  return await readRegistryDword('HKCU\\Software\\Microsoft\\Speech_OneCore\\Settings\\OnlineSpeechPrivacy', 'HasAccepted') === 1;
}

async function speechEnvironment() {
  const release = os.release();
  if (!isLinux) windowsBuildRead ??= readRegistryDword('HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion', 'UBR');
  const revision = await windowsBuildRead;
  return { platform: process.platform, arch: process.arch, os: release,
    windowsBuild: isLinux ? null : revision === null ? release : `${release}.${revision}`,
    versions: process.versions, packaged: app.isPackaged, microphoneAccess: systemPreferences.getMediaAccessStatus?.('microphone') ?? 'unknown' };
}

function normalizeAccentColor(raw) {
  if (!raw) return null;
  // getAccentColor() returns RRGGBBAA (8 hex chars, no #)
  // Strip the alpha channel and prepend #
  const hex = raw.replace(/^#/, '');
  return '#' + hex.substring(0, 6);
}

const { evaPresent, loadClips, verifyModel } = require('./lib/eva-bank');
const { createEvaHost } = require('./lib/eva-host');
const evaRoot = path.join(app.isPackaged ? process.resourcesPath : __dirname, 'voice', 'eva');
const evaScript = path.join(app.isPackaged ? process.resourcesPath : __dirname, 'synthesize-speech.ps1');
const evaHost = process.platform === 'win32' ? createEvaHost({ script: evaScript }) : null;
const evaClips = (parts, signal) => loadClips(parts, signal, path.join(evaRoot, 'recordings'));
let evaReady;
function checkEvaModel() {
  if (!evaReady) evaReady = verifyModel(evaRoot).catch(error => { evaReady = null; throw error; });
  return evaReady;
}
function warmEva() {
  if (process.platform !== 'win32' || !evaHost || !evaPresent(evaRoot)) return;
  if (CortanaI18n.current() !== 'en' || settings.ttsEngine !== 'system') return;
  if (!isEva({ name: settings.preferredVoice, lang: 'en-US' })) return;
  checkEvaModel().then(() => evaHost.warm()).catch(() => {});
}

function readLogRetry(logPath, done) {
  const attempts = 10;
  const tryRead = (n) => {
    try {
      done(fssync.readFileSync(logPath, "utf8"));
    } catch (_) {
      if (n < attempts) {
        setTimeout(() => tryRead(n + 1), 150);
      } else {
        done("");
      }
    }
  };
  tryRead(0);
}

const isSilentStart = process.argv.includes("--hidden");
const activateOnStart = parseActivateArgs(process.argv);

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", (event, commandLine, workingDirectory) => {
    if (mainWindow) {
      if (parseActivateArgs(commandLine)) activateAssistant({ startListening: true, toggle: true, source: 'cli-trigger' });
      else showWindow();
    }
  });
}

const MAX_TIMEOUT_MS = 2_147_483_647;

const REMINDER_CHECKPOINT_MS = Math.min(
  MAX_TIMEOUT_MS,
  24 * 60 * 60 * 1000
);

const MAX_TIMER_MS = 30 * 24 * 60 * 60 * 1000;

function validateReminderInput({ reminder, reminderTime, sound, recurrence = null }) {
  if (typeof reminder !== 'string' || !reminder.trim()) {
    return { success: false, error: localize('Please enter something to be reminded about.') };
  }

  if (typeof reminderTime !== 'string') {
    return { success: false, error: localize('Please choose a valid reminder time.') };
  }

  if (!validRecurrence(recurrence)) return {success:false,error:localize('Choose a supported repeat schedule.')};
  const timestamp = Date.parse(reminderTime);
  if (!Number.isFinite(timestamp)) {
    return { success: false, error: localize('Please choose a valid reminder time.') };
  }

  if (timestamp <= Date.now()) {
    return { success: false, error: localize('Reminder time must be in the future.') };
  }
  if (recurrence === 'weekdays' && [0,6].includes(new Date(timestamp).getDay())) {
    return {success:false,error:localize('Choose a weekday for the first reminder.')};
  }

  if (sound !== undefined && typeof sound !== 'string') {
    return { success: false, error: localize('Invalid reminder sound.') };
  }

  return {
    success: true,
    value: {
      text: reminder.trim(),
      time: new Date(timestamp).toISOString(),
      sound: sound || settings.reminderSound || 'notify.wav',
      recurrence,
      recurrenceClock: recurrence ? {hour:new Date(timestamp).getHours(),minute:new Date(timestamp).getMinutes()} : null,
    },
  };
}

function validateTimerDuration(ms) {
  if (
    typeof ms !== 'number' ||
    !Number.isFinite(ms) ||
    !Number.isSafeInteger(ms)
  ) {
    return {
      success: false,
      error: 'Please choose a valid timer duration.',
    };
  }

  if (ms <= 0) {
    return {
      success: false,
      error: 'Timer duration must be greater than zero.',
    };
  }

  if (ms > MAX_TIMER_MS) {
    return {
      success: false,
      error: 'Timers can be set for up to 30 days.',
    };
  }

  return { success: true };
}

function escapeIcsText(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function isSafeFallbackAppName(value) {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.trim().length <= 260 &&
    !/[\r\n\0&|<>^%]/.test(value)
  );
}

function validateExternalUrl(rawUrl, allowedProtocols = ['http:', 'https:']) {
  if (typeof rawUrl !== 'string' || rawUrl.length > 4096) {
    return null;
  }

  try {
    const parsed = new URL(rawUrl);
    return allowedProtocols.includes(parsed.protocol)
      ? parsed.toString()
      : null;
  } catch (_) {
    return null;
  }
}

const AI_REQUEST_TIMEOUT_MS = 30_000;
const AI_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

function clearReminderTimeout(reminder) {
  if (reminder && reminder.timeout) {
    clearTimeout(reminder.timeout);
    reminder.timeout = null;
  }
}

function fireReminder(reminder) {
  return mutateReminders(async () => {
  if (!reminders.includes(reminder)) {
    return;
  }

  clearReminderTimeout(reminder);
  const nextTime = nextOccurrence(reminder.time, reminder.recurrence, Date.now(), reminder.recurrenceClock);
  const nextReminder = nextTime ? {...reminder,time:nextTime,timeout:null} : null;
  const next = nextReminder ? reminders.map(item=>item===reminder?nextReminder:item) : reminders.filter(item=>item!==reminder);
  try { await saveReminders(next); }
  catch(error) { reminder.timeout=setTimeout(()=>fireReminder(reminder),10000);console.error('Reminder delivery will retry after a save failure:',error.message);return; }
  reminders=next;
  if(nextReminder)scheduleReminder(nextReminder);

  offerAlert('reminder', reminder.text, reminder.sound || settings.reminderSound || 'notify.wav',
    nextReminder ? undefined : reminder.collectionItem);

  });
}

function scheduleReminder(reminder) {
  clearReminderTimeout(reminder);

  const timestamp = Date.parse(reminder.time);
  if (!Number.isFinite(timestamp)) {
    return false;
  }

  const remaining = timestamp - Date.now();

  if (remaining <= 0) {
    fireReminder(reminder);
    return true;
  }

  const delay = Math.min(remaining, REMINDER_CHECKPOINT_MS);

  reminder.timeout = setTimeout(() => {
    reminder.timeout = null;

    const nextRemaining = timestamp - Date.now();
    if (nextRemaining <= 0) {
      fireReminder(reminder);
    } else {
      scheduleReminder(reminder);
    }
  }, delay);

  return true;
}

async function saveReminders(snapshot = reminders) {
  if (!remindersWritable) throw new Error('The existing reminders file could not be read. It has been retained; check its permissions or contents before adding reminders.');
  try {
    const remindersToSave = snapshot.map(({ id, text, time, sound, recurrence, recurrenceClock, collectionItem }) => ({
      id, collectionItem,
      text,
      time,
      sound,
      recurrence,
      recurrenceClock,
    }));
    await atomicWriteFile(
      REMINDERS_FILE,
      JSON.stringify(remindersToSave, null, 2)
    );
  } catch (error) {
    console.error("Failed to save reminders:", error);
    throw error;
  }
}

function collectionReference(value) {
  const { collectionId, itemId } = value || {};
  if ([collectionId, itemId].every(id => typeof id === 'string' && id.length > 0 && id.length <= 64))
    return { collectionId, itemId };
}

function createReminder(value, fromItem = false) {
  return mutateReminders(async () => {
    if (fromItem) {
      const ref = value.collectionItem;
      const collection = ref && notebook.collections?.find(entry => entry.id === ref.collectionId);
      if (!collection?.items.some(item => item.id === ref.itemId))
        return { success: false, error: localize('That item is no longer in your collection.') };
      if (reminders.some(item => item.collectionItem?.collectionId === ref.collectionId && item.collectionItem.itemId === ref.itemId))
        return { success: false, error: localize('This item already has a reminder. Open the collection to edit it.') };
    }
    const reminder = { id: crypto.randomUUID(), ...value };
    try {
      const next = [...reminders, reminder];
      await saveReminders(next);
      reminders = next;
      const { id, text, time, sound, recurrence } = reminder;
      scheduleReminder(reminder);
      return { success: true, reminder: { id, text, time, sound, recurrence } };
    } catch (_) {
      return { success: false, error: localize('The reminder could not be saved.') };
    }
  });
}

async function loadReminders() {
  try {
    const data = await fs.readFile(REMINDERS_FILE, 'utf8');
    const parsed = JSON.parse(data);

    if (!Array.isArray(parsed)) {
      throw new Error('Reminder file must contain an array');
    }

    const readable = parsed
      .filter((item) => {
        return (
          item &&
          typeof item.id === 'string' &&
          typeof item.text === 'string' &&
          item.text.trim() &&
          typeof item.time === 'string' &&
          Number.isFinite(Date.parse(item.time)) && validRecurrence(item.recurrence) && validRecurrenceClock(item.recurrenceClock)
        );
      });
    // A later save would drop entries this version cannot read, so keep the whole file.
    if (readable.length !== parsed.length) {
      throw new Error('Reminder file contains entries that could not be read');
    }

    reminders = readable
      .map((item) => ({
        id: item.id,
        text: item.text.trim(),
        collectionItem: collectionReference(item.collectionItem),
        recurrence: item.recurrence || null,
        recurrenceClock: item.recurrenceClock || (item.recurrence ? {hour:new Date(item.time).getHours(),minute:new Date(item.time).getMinutes()} : null),
        time: new Date(Date.parse(item.time)).toISOString(),
        sound:
          typeof item.sound === 'string'
            ? item.sound
            : settings.reminderSound || 'notify.wav',
        timeout: null,
      }));

    for (const reminder of reminders) {
      scheduleReminder(reminder);
    }

  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error('Failed to load reminders:', error);
      remindersWritable = false;
    }
    reminders = [];
  }
}

const VALID_ENUMS = {
  recognitionEngine: isLinux ? ['sherpa-onnx'] : ['winrt', 'sherpa-onnx'],
  recognitionMode: ['dictation', 'commands'],
  searchEngine: ['bing', 'duckduckgo', 'google', 'brave', 'ecosia'],
  ttsEngine: ['edge', 'system'],
  timeFormat: ['auto', '12', '24'],
  language: ['auto', ...availableLanguages],
  weatherUnits: ['metric', 'imperial'],
  orbSkin: ['cortana', 'miantuan'],
  idleGreetingMode: ['random', 'specific', 'custom'],
  aiProvider: ['', 'openai', 'ollama', 'lmstudio', 'groq', 'together', 'openrouter', 'perplexity', 'xai', 'mistral', 'google-gemini', 'deepseek', 'custom'],
};

function validateSettingValue(key, value) {
  if (key === 'interfaceRelease' && (!Number.isInteger(value) || value < 0)) return false;
  if (['classicWidth', 'classicHeight'].includes(key) && (!Number.isInteger(value) || value < 0 || value > 16384)) return false;
  if (typeof DEFAULT_SETTINGS[key] === 'boolean' && typeof value !== 'boolean') return false;
  if (key === 'assistantHotkey' && (typeof value !== 'string' || value.length > 128 || /[\r\n\0]/.test(value))) return false;
  if (key === 'customActions') return CortanaCustomActions.validateActions(value).valid;
  if (key === 'everythingPort' && (!Number.isInteger(value) || value < 1 || value > 65535)) return false;
  if (['pitch', 'rate'].includes(key) && !Number.isFinite(value)) return false;
  if (key === 'themeColor' && (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value))) return false;
  if (key in VALID_ENUMS) {
    if (!VALID_ENUMS[key].includes(value)) {
      return false;
    }
  }

  if (key === 'speakerDeviceId' || key === 'listeningSpeakerDeviceId') return validSpeakerId(value);
  if (key === 'speakerDeviceLabel' || key === 'listeningSpeakerDeviceLabel' || key === 'speechInputDeviceLabel') {
    return typeof value === 'string' && value.length <= 256 && !/[\x00-\x1f\x7f]/.test(value);
  }
  if (key === 'speechInputDeviceId') return validSpeechInputId(value);
  if (key === 'speechModelDir') return typeof value === 'string' && value.length <= 4096 && !/[\x00-\x1f\x7f]/.test(value) && (value === '' || path.isAbsolute(value));
  if (key === 'headsetFallbackTrigger') return validHeadsetFallbackKey(value);
  if (key === 'preferredVoice' || key === 'edgeVoice') {
    if (typeof value !== 'string') return false;
  }

  if (key === 'customIdleGreeting' || key === 'specificIdleGreeting') {
    if (typeof value !== 'string') return false;
    if (value.length > 512) return false;
  }

  if (key === 'reminderSound') {
    if (typeof value !== 'string') return false;
    const ext = value.split('.').pop().toLowerCase();
    if (ext && !['wav', 'mp3', 'ogg', 'm4a', 'aac'].includes(ext)) {
      return false;
    }
  }

  if (key === 'aiModel') {
    if (typeof value !== 'string') return false;
    if (value.length > 128) return false;
  }

  if (key === 'aiApiUrl') {
    if (typeof value !== 'string') return false;
    try {
      const parsed = new URL(value);
      if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    } catch (_) {
      return false;
    }
  }

  if (key === 'aiSystemPrompt') {
    if (typeof value !== 'string') return false;
    if (value.length > 2048) return false;
  }

  if (key === 'openaiApiKey') {
    if (typeof value !== 'string') return false;
    if (value.length > 512) return false;
    // Check for embedded credentials in URL style
    if (value.includes(':')) {
      const parts = value.split(':');
      if (parts[0].length <= 2) return false; // likely sk-... format
    }
  }

  if (key === 'pitch') {
    if (typeof value !== 'number') return false;
    if (value < 0.1 || value > 2.0) return false;
  }

  if (key === 'rate') {
    if (typeof value !== 'number') return false;
    if (value < 0.1 || value > 2.0) return false;
  }

  return true;
}

function loadValidatedSettings(rawData) {
  let parsed;
  try {
    parsed = JSON.parse(rawData);
  } catch (_) {
    return { success: false, error: 'Invalid JSON' };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { success: false, error: 'Settings must be an object' };
  }

  // Validate each known key, ignore unknown keys
  const recovered = Object.create(null);
  for (const [key, value] of Object.entries(parsed)) {
    if (!Object.hasOwn(DEFAULT_SETTINGS, key) || validateSettingValue(key, value)) {
      recovered[key] = value;
    }
  }

  return { success: true, data: recovered };
}

function generateUniqueBackupName(basePath) {
  return basePath + '.backup.' + Date.now() + '.' + crypto.randomUUID().slice(0, 8);
}

async function loadSettings() {
  let data;
  try {
    data = await fs.readFile(SETTINGS_FILE, "utf-8");
  } catch (error) {
    if (error.code === 'ENOENT') {
      // No settings file exists yet; start fresh with defaults
      await saveSettings();
      return;
    }
    // Startup resilience: never block window creation because settings could not be read
    console.error("Failed to read settings; falling back to defaults:", error);
    settingsWritable = false;
    settings = restoreDefaults();
    return;
  }

  // Handle empty file - treat as corrupt, back it up, restore defaults
  if (!data || data.trim() === '') {
    try {
      const backupName = generateUniqueBackupName(SETTINGS_FILE);
      await fs.copyFile(SETTINGS_FILE, backupName);
      console.log(`Empty/corrupt settings backed up to ${backupName}`);
    } catch (_) { settingsWritable = false; }
    settings = restoreDefaults();
    await saveSettings();
    return;
  }

  const validationResult = loadValidatedSettings(data);

  if (!validationResult.success) {
    // File has invalid JSON or structure - back it up and restore defaults
    try {
      const backupName = generateUniqueBackupName(SETTINGS_FILE);
      await fs.copyFile(SETTINGS_FILE, backupName);
      console.log(`Corrupted settings backed up to ${backupName}`);
    } catch (_) { settingsWritable = false; }
    settings = restoreDefaults();
    await saveSettings();
    return;
  }

  // Valid settings - merge with defaults, preserving unknown keys behavior
  const loadedSettings = migrateFirstRunSettings(migrateInterfaceSettings(validationResult.data));
  settings = { ...restoreDefaults(), ...migrateRecognitionSettings(loadedSettings, DEFAULT_SETTINGS.recognitionEngine) };

  // Ensure defaults are applied for any missing keys
  await saveSettings();
}

function restoreDefaults() {
  settings = {
    ...DEFAULT_SETTINGS,
    customActions: [],
  };
  return settings;
}

const saveSettings = createSettingsSaver({
  read: () => settings,
  commit: value => { settings = value; },
  write: value => atomicWriteFile(SETTINGS_FILE, JSON.stringify(value, null, 2)),
  writable: () => settingsWritable,
  onError: error => console.error('Failed to save settings:', error),
});

const updater = createUpdater(APP_VERSION, status => {
  if (rendererReadyForAlerts && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update-status', status);
  }
});

if (gotTheLock) {
  app.whenReady().then(async () => {
  app.setAppUserModelId(APP_ID);
  
  // Clean up generated speech and calendar files left by previous sessions.
  try {
    const tempDir = os.tmpdir();
    const files = fssync.readdirSync(tempDir);
    for (const file of files) {
      if (/^cortana-tts-[0-9a-f-]{36}\.(mp3|wav)$|^cortana-event-\d+\.ics$/.test(file)) {
        try { fssync.unlinkSync(path.join(tempDir, file)); } catch (e) { /* another user's or in-use file */ }
      }
    }
  } catch (e) { /* ignore cleanup errors */ }
  
  SETTINGS_FILE = path.join(app.getPath("userData"), "settings.json");
  REMINDERS_FILE = path.join(app.getPath("userData"), "reminders.json");
  NOTEBOOK_FILE = path.join(app.getPath('userData'), 'notebook.json');
  diagnosticsFile = path.join(app.getPath('userData'), 'speech-diagnostics.jsonl');
  speechEnvironment().then(details => logSpeech('environment', details));
  try {
    const saved = JSON.parse(await fs.readFile(NOTEBOOK_FILE, 'utf8'));
    if (validNotebook(saved)) notebook = saved;
    else { notebookWritable = false; console.error('Invalid notebook data; original file retained.'); }
  } catch (error) { if (error.code !== 'ENOENT') { notebookWritable = false; console.error('Notebook could not be loaded; original file retained:', error.message); } }
  
  assetsPath = app.isPackaged
    ? path.join(process.resourcesPath, "assets")
    : path.join(__dirname, "assets");
  iconPath = path.join(assetsPath, isLinux ? "cortana-linux.png" : "icon.ico");

  await loadSettings();
  loadTranslations();
  const timerFile=path.join(app.getPath('userData'),'timers.json');
  timers=createTimers({read:async()=>JSON.parse(await fs.readFile(timerFile,'utf8')),
    write:values=>atomicWriteFile(timerFile,JSON.stringify(values,null,2)),
    onFire:({id,label})=>{
      offerAlert('timer', label, 'notify.wav');
      sendRendererAlert('timer-fired', { id, label, loop: settings.ringUntilDismissed });
    }});
  await timers.load();
  await loadReminders();

  accountManager = createAccountManager({
    userDataDir: app.getPath('userData'),
    searchPaths: [app.isPackaged ? process.resourcesPath : __dirname, app.getPath('userData')],
    encryption: safeStorage,
    openExternal: url => shell.openExternal(url),
    writeAtomic: (filename, data) => atomicWriteFile(filename, data),
    onUpdate: status => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('accounts-updated', status);
      }
    },
  });
  await accountManager.load();
  autoAccountSyncInterval = setInterval(() => { void runBackgroundAccountSync(); }, 15 * 60 * 1000);
  initialAccountSyncTimer = setTimeout(() => { initialAccountSyncTimer = null; void runBackgroundAccountSync(); }, 10000);

  powerMonitor.on('resume', async () => {
    timers.resume();
    void runBackgroundAccountSync();
    console.log('[powerMonitor] System resumed — rescheduling reminders and invalidating stale recognizers.');

    const reminderSnapshot = [...reminders];

    for (const reminder of reminderSnapshot) {
      clearReminderTimeout(reminder);

      if (Date.parse(reminder.time) <= Date.now()) {
        fireReminder(reminder);
      } else {
        scheduleReminder(reminder);
      }
    }

    cancelManualSpeech();
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('speech-force-stop');
  });
  powerMonitor.on('suspend', () => { systemSuspended = true; updateSpeechPause(); });
  powerMonitor.on('resume', () => {
    systemSuspended = false;
    updateSpeechPause();
    if (!isLinux && settings.headsetAssistantButton && settings.headsetRfcommHfp) {
      headsetButton?.restartRfcomm?.();
    }
  });

  if (!isLinux) systemPreferences.on('accent-color-changed', (event, newColor) => {
    if (mainWindow && !mainWindow.isDestroyed() && settings.useWindowsAccent) {
      const normalized = normalizeAccentColor(newColor);
      if (normalized) mainWindow.webContents.send('accent-color-updated', normalized);
    }
  });

  scanApplications();

  appScanInterval = setInterval(() => {
    scanApplications();
  }, 30 * 60 * 1000); // rescan every 30 minutes


  registerIpcHandlers();

  // Defaults after a failed settings read are not the user's choice; keep the current registration.
  const startupStatus = startup.reconcile(settingsWritable ? settings.openAtLogin : null);
  if (startupStatus.error) console.error('Startup registration failed:', startupStatus.error);

  onlineSpeechEnabled = await checkOnlineSpeechEnabled();

  const bindingsPath = app.isPackaged ? path.join(__dirname, '.winapp', 'bindings') : '#winapp/bindings';
  speech = new SpeechController({
    loadBindings: () => {
      if (process.platform !== 'win32') throw Object.assign(new Error('Windows recognition is not available on this system.'), { advice: 'Choose Local speech under Speech recognition in Settings.' });
      const runtime = require('@microsoft/dynwinrt');
      // Electron initializes its Windows main thread as STA. Accept an existing MTA too.
      try { runtime.roInitialize(0); }
      catch (error) {
        if (!/80010106|changed.*mode/i.test(error.message)) throw error;
        runtime.roInitialize(1);
      }
      logSpeech('apartment-ready', { packageIdentity: runtime.hasPackageIdentity() });
      return require(bindingsPath);
    },
    onlineConsent: checkOnlineSpeechEnabled,
    getMode: () => settings.recognitionMode,
    getEngine: () => settings.recognitionEngine,
    getLanguage: () => CortanaI18n.current(),
    createLocalCapture: () => localSpeechHost().capture({ deviceId: settings.speechInputDeviceId }),
    warmLocal: wake => localSpeechHost().warm(wake),
    releaseLocal: () => localSpeech?.shutdown(),
    getIdentity: () => process.platform === 'win32' ? require('@microsoft/dynwinrt').hasPackageIdentity() : null,
    getWindowState: () => mainWindow && !mainWindow.isDestroyed() ? {
      visible: mainWindow.isVisible(), focused: mainWindow.isFocused(), minimized: mainWindow.isMinimized(),
    } : null,
    log: logSpeech,
    isBluetoothInput: detectBluetoothHfpInput,
    waitForInputReady: isLinux ? details => linux.waitForBluetoothCaptureReady(details) : null,
    onCaptureChange: state => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('speech-capture-state', state);
    },
    send: (channel, data) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (channel === 'wake-activate') {
        if (isClosing) return;
        const hidden = !mainWindow.isVisible() || mainWindow.isMinimized();
        if (hidden) showWindow({ wake: true });
        else if (compactWake) mainWindow.webContents.send('wake-slim');
        else {
          showWindow();
          mainWindow.webContents.send('wake-listen');
        }
      } else mainWindow.webContents.send(channel, data);
    },
  });
  // Load speech bindings after the first usable view; microphone actions also initialize on demand.
  ipcMain.on('speech-start', () => speech.startManual().catch(error => logSpeech('manual-unhandled', errorDetails(error))));
  ipcMain.on('speech-stop', (_event, reason) => cancelManualSpeech(reason));
  ipcMain.handle('get-speech-capabilities', () => speech.capabilities());
  ipcMain.handle('get-local-speech-inputs', async event => {
    if (!trustedSender(event)) {
      logSpeech('local-inputs-rejected', { reason: 'untrusted-frame' });
      return { success: false, error: localize('Microphones can only be listed from Cortana.') };
    }
    try {
      const inputs = await getLocalSpeechInputs({ fork: utilityProcess.fork });
      const model = speechModelFor(CortanaI18n.current()) || ENGLISH_MODEL;
      return { success: true, inputs, modelAvailable: modelAvailable(speechModelDirectory(model), model.files),
        wakeModelAvailable: modelAvailable(wakeModelDirectory(app.isPackaged, process.resourcesPath), WAKE_FILES) };
    } catch (error) {
      logSpeech('local-inputs-failed', errorDetails(error));
      return { success: false, error: isLinux
        ? localize('Could not list microphones. Check the local speech installation and your system sound settings.')
        : localize('Could not list microphones. Check the local speech installation and Windows Sound settings.') };
    }
  });
  // Models for other languages are downloaded only when the user asks for one in Voice settings.
  ipcMain.handle('get-speech-model-status', () => {
    const language = CortanaI18n.current();
    const model = speechModelFor(language) || ENGLISH_MODEL;
    const directory = speechModelDirectory(model);
    const defaultBase = speechModelCache();
    return {
      language,
      bundled: model.bundled,
      size: modelSize(model),
      downloading: speechModelDownload?.language === language,
      moving: speechModelMoving,
      available: modelAvailable(directory, model.files),
      directory: path.dirname(directory),
      customDirectory: settings.speechModelDir || '',
      defaultDirectory: defaultBase,
    };
  });
  ipcMain.handle('select-speech-model-dir', async (event, request = {}) => {
    if (!trustedSender(event)) return { success: false, error: localize('Storage folder can only be changed from Cortana.') };
    if (speechModelDownload || speechModelMoving) {
      return { success: false, error: localize('Wait for the current speech model operation to finish.') };
    }
    const language = CortanaI18n.current();
    const model = speechModelFor(language);
    if (!model || model.bundled) return { success: false, error: localize('That speech model is not available.') };

    let nextBase = '';
    if (!request?.reset) {
      const choice = await dialog.showOpenDialog(mainWindow, {
        title: localize('Choose speech model folder'),
        defaultPath: settings.speechModelDir || speechModelCache(),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (choice.canceled || !choice.filePaths?.[0]) return { success: false, cancelled: true };
      const selected = path.resolve(choice.filePaths[0]);
      if (!path.isAbsolute(selected) || selected.length > 4096 || /[\x00-\x1f\x7f]/.test(selected)) {
        return { success: false, error: localize('Please choose a valid folder path.') };
      }
      nextBase = selected === path.resolve(speechModelCache()) ? '' : selected;
    }

    const oldModelDir = speechModelDirectory(model);
    const newModelDir = modelDirectory(app.isPackaged, process.resourcesPath, model, nextBase || undefined);
    if (path.resolve(oldModelDir) === path.resolve(newModelDir)) {
      const saved = settings.speechModelDir === nextBase ? { success: true } : await saveSettings({ speechModelDir: nextBase });
      return { success: saved.success, directory: path.dirname(newModelDir), moved: false, customDirectory: nextBase };
    }

    const hadModel = modelAvailable(oldModelDir, model.files);
    const targetHasModel = modelAvailable(newModelDir, model.files);
    if (!hadModel || targetHasModel) {
      try { await fs.mkdir(path.dirname(newModelDir), { recursive: true }); }
      catch { return { success: false, error: localize('Could not access that folder. Choose a writable folder and try again.') }; }
      const saved = await saveSettings({ speechModelDir: nextBase });
      if (!saved.success) return { success: false, error: localize('Could not save the folder setting. Try again.') };
      await localSpeech?.shutdown().catch(() => {});
      localSpeech = null;
      if (speech.active?.kind !== 'manual') await speech.engineChanged().catch(error => logSpeech('engine-change-failed', errorDetails(error)));
      return { success: true, directory: path.dirname(newModelDir), moved: false, reused: targetHasModel, customDirectory: nextBase };
    }

    // Move already-downloaded model files safely across drives/filesystems (copy -> verify -> switch -> remove old).
    speechModelMoving = true;
    try {
      await fs.mkdir(newModelDir, { recursive: true });
      for (const file of model.files) {
        const src = path.join(oldModelDir, file.name);
        const dest = path.join(newModelDir, file.name);
        const temp = `${dest}.moving.${crypto.randomUUID()}`;
        try {
          await fs.copyFile(src, temp);
          const stat = await fs.stat(temp);
          if (stat.size !== file.size) throw new Error('Incomplete copy');
          await fs.rename(temp, dest);
        } catch (error) {
          await fs.rm(temp, { force: true }).catch(() => {});
          throw error;
        }
      }
      if (!modelAvailable(newModelDir, model.files)) throw new Error('Moved model verification failed');
      const saved = await saveSettings({ speechModelDir: nextBase });
      if (!saved.success) throw new Error('Could not save setting');
      // Remove the previous copy only after the new location is verified and persisted.
      await fs.rm(oldModelDir, { recursive: true, force: true }).catch(() => {});
      await localSpeech?.shutdown().catch(() => {});
      localSpeech = null;
      if (speech.active?.kind !== 'manual') await speech.engineChanged().catch(error => logSpeech('engine-change-failed', errorDetails(error)));
      return { success: true, directory: path.dirname(newModelDir), moved: true, customDirectory: nextBase };
    } catch (error) {
      logSpeech('model-move-failed', errorDetails(error));
      await fs.rm(newModelDir, { recursive: true, force: true }).catch(() => {});
      return { success: false, error: localize('Could not move the speech model to that folder. Check free disk space and folder permissions, then try again. Your existing model was kept.') };
    } finally {
      speechModelMoving = false;
    }
  });
  ipcMain.handle('download-speech-model', async (event, language) => {
    const model = typeof language === 'string' ? speechModelFor(language) : null;
    if (!trustedSender(event) || !model || model.bundled) return { success: false, error: localize('That speech model is not available.') };
    if (speechModelDownload) return { success: false, error: localize('A speech model is already downloading.') };
    const download = speechModelDownload = { language, controller: new AbortController() };
    logSpeech('model-download-started', { model: model.id });
    try {
      await downloadSpeechModel(model, speechModelDirectory(model), { signal: download.controller.signal,
        onProgress: progress => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('speech-model-progress', { language, ...progress }); } });
      logSpeech('model-download-finished', { model: model.id });
      // Wake listening may have stopped retrying while the model was missing; never cut off a spoken request.
      if (speech.active?.kind !== 'manual') await speech.engineChanged().catch(error => logSpeech('engine-change-failed', errorDetails(error)));
      return { success: true };
    } catch (error) {
      if (download.controller.signal.aborted) return { success: false, cancelled: true };
      logSpeech('model-download-failed', errorDetails(error));
      return { success: false, error: localize('The speech model could not be downloaded. Check your internet connection and free disk space, then try again.') };
    } finally { speechModelDownload = null; }
  });
  ipcMain.on('cancel-speech-model-download', event => { if (trustedSender(event)) speechModelDownload?.controller.abort(); });
  ipcMain.on('hey-cortana-toggle', (_event, enabled) => speech.setWake(enabled).catch(error => logSpeech('wake-toggle-failed', errorDetails(error))));
  ipcMain.handle('tts-begin', async () => { await speech.setSpeaking(true); return { success: true }; });
  ipcMain.on('tts-end', () => {
    windowsSynthesis?.abort();
    speech.setSpeaking(false).catch(error => logSpeech('tts-end-failed', errorDetails(error)));
  });
  ipcMain.on('speech-device-changed', () => {
    if (settings.recognitionEngine === 'sherpa-onnx' && (speech?.active?.kind === 'manual' || speech?.hasActiveBluetoothHold?.())) {
      logSpeech('default-input-change-ignored-during-manual', {});
      return;
    }
    logSpeech('default-input-change', {});
    speech.engineChanged().catch(error => logSpeech('device-reset-failed', errorDetails(error)));
    mainWindow?.webContents.send('speech-force-stop');
  });
  ipcMain.on('set-settings-visibility', (_event, visible) => {
    if (visible === true && (isClosing || (lastHiddenTime && !mainWindow?.isVisible()))) return;
    isSettingsVisible = visible === true;
    if (!isSettingsVisible) recordingAssistantShortcut = false;
    updateSpeechPause();
    if (isSettingsVisible && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('speech-force-stop', 'pane-opened');
  });
  app.on('before-quit', event => {
    app.isQuitting = true;
    headsetButton?.dispose();
    globalShortcut.unregisterAll();
    windowsSynthesis?.abort();
    evaHost?.dispose();
    clearInterval(appScanInterval);
    updater.stop();
    clearInterval(autoAccountSyncInterval);
    clearTimeout(initialAccountSyncTimer);
    clearTimeout(autoSettingsBackupTimer);
    clearTimeout(autoCollectionsBackupTimer);
    accountManager?.cancelConnect();
    speechModelDownload?.controller.abort();
    reminders.forEach(clearReminderTimeout);
    timers?.stop();
    if (!speech.shuttingDown) {
      event.preventDefault();
      speech.shutdown().catch(error => logSpeech('shutdown-failed', errorDetails(error)))
        .finally(async () => {
          try { await saveSettings(); await mutateReminders(() => saveReminders()); await diagnosticWrite; }
          catch (error) { console.error('Shutdown persistence failed:', error.message); }
          finally { app.quit(); }
        });
    }
  });

  headsetButton = createHeadsetButtonController({
    platform: process.platform,
    globalShortcut,
    onTrigger: ({ source, toggle }) => activateAssistant({ startListening: true, toggle, source }),
    onStop: reason => {
      cancelManualSpeech(reason);
      mainWindow?.webContents.send('speech-force-stop', reason);
    },
    onStatusChange: status => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('headset-button-status', status);
    },
    isRecordingShortcut: () => Boolean(recordingAssistantShortcut && mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()),
    onShortcutCaptured: key => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('assistant-shortcut-captured', key);
    },
    debug: process.argv.includes('--speech-debug'),
    win32HfpScript: diagnosticSmoke ? '' : path.join(app.isPackaged ? process.resourcesPath : __dirname, 'hfp-rfcomm.ps1'),
    linuxHfpScript: diagnosticSmoke ? '' : path.join(app.isPackaged ? process.resourcesPath : __dirname, 'hfp-rfcomm-linux.py'),
    log: logSpeech,
  });
  createWindow();
  if (diagnosticSmoke) require('./lib/diagnostic-smoke').run({ app, window: mainWindow, speech });

  const hotkeyResult = registerAssistantHotkey(settings.assistantHotkey);
  if (!hotkeyResult.success) logSpeech('hotkey-registration-failed', { message: hotkeyResult.error });

  headsetButton.setEnabled(settings.headsetAssistantButton);
  headsetButton.setRfcomm(!diagnosticSmoke && settings.headsetRfcommHfp === true);
  const fallbackResult = headsetButton.registerFallback(settings.headsetFallbackTrigger, { conflictWith: registeredHotkey });
  if (!fallbackResult.success) logSpeech('headset-fallback-registration-failed', { message: fallbackResult.error });

  updater.start();
  powerMonitor.on('resume', updater.resume);
});
}

function updateSpeechPause() {
  speech?.setPaused(isSettingsVisible || systemSuspended || isClosing)
    .catch(error => logSpeech('capture-pause-failed', errorDetails(error)));
}

function restoreWakeWindowSize() {
  if (!fullWakeSize || mainWindow.isDestroyed()) return;
  const { width, height } = fullWakeSize;
  fullWakeSize = null;
  const bounds = mainWindow.getBounds();
  const workArea = displayWorkArea(screen.getDisplayMatching(bounds));
  const x = Math.max(workArea.x, Math.min(bounds.x, workArea.x + workArea.width - width));
  const y = Math.max(workArea.y, bounds.y + bounds.height - height);
  mainWindow.setBounds({ x, y, width, height });
}

function classicDisplay() {
  return isLinux ? linux.classicDisplay(screen) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
}

function displayWorkArea(display) {
  if (!isLinux) return display.workArea;
  return linux.effectiveWorkArea(display, {
    backend: app.commandLine.getSwitchValue('ozone-platform'),
    isPrimary: display.id === screen.getPrimaryDisplay().id,
  });
}

function classicPanelBounds() {
  const display = classicDisplay();
  const customSize = settings.classicWidth > 0 && settings.classicHeight > 0
    ? { width: settings.classicWidth, height: settings.classicHeight }
    : undefined;
  return classicWindowBounds({ bounds: display.bounds, workArea: displayWorkArea(display), customSize });
}

function showWindow({ wake = false, preserveView = false } = {}) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    const opening = !mainWindow.isVisible();
    const keepView = !wake && (preserveView || Boolean(accountManager?.isConnecting?.()));
    if (opening && !settings.isMovable) {
      const bounds = classicPanelBounds();
      // X11 can round-trip a fractional-scale size upward on each setPosition.
      // Supply the intended dimensions on every reveal to keep the panel anchored.
      mainWindow.setBounds(bounds);
    }
    clearTimeout(dismissTimer);
    isClosing = false;
    quitAfterDismiss = false;
    updateSpeechPause();
    const restore = mainWindow.isMinimized();
    // Windows may zoom a newly shown HWND even when DWM transitions are disabled.
    // Keep the native frame invisible until that entrance has finished.
    const maskNativeEntrance = process.platform === 'win32' && !wake && (opening || restore);
    if (maskNativeEntrance) mainWindow.setOpacity(0);
    if (wake && windowRevealTimer) {
      clearTimeout(windowRevealTimer);
      windowRevealTimer = null;
      mainWindow.setOpacity(1);
    }
    if (restore) mainWindow.restore();
    if (wake) {
      compactWake = true;
      if (settings.isMovable && !mainWindow.isMaximized() && !mainWindow.isFullScreen() && !fullWakeSize) {
        const bounds = mainWindow.getBounds();
        const shrink = mainWindow.getContentBounds().height - 175;
        if (shrink > 0) {
          fullWakeSize = { width: bounds.width, height: bounds.height };
          mainWindow.setBounds({ ...bounds, y: bounds.y + shrink, height: bounds.height - shrink });
        }
      }
      mainWindow.webContents.send('settings-force-close');
      mainWindow.webContents.send('wake-slim');
    }
    mainWindow.show();
    mainWindow.focus();
    const revealPanel = () => {
      mainWindow.webContents.send('trigger-enter-animation', { timeSinceHidden: Date.now() - lastHiddenTime, preserveView: keepView });
      if (!keepView) mainWindow.webContents.send('settings-force-close');
    };
    if (maskNativeEntrance) {
      windowRevealTimer = setTimeout(() => {
        windowRevealTimer = null;
        if (mainWindow.isDestroyed() || !mainWindow.isVisible() || mainWindow.isMinimized()) return;
        mainWindow.setOpacity(1);
        if (!isClosing) revealPanel();
      }, WINDOWS_REVEAL_DELAY_MS);
    } else if (!wake && !windowRevealTimer) {
      revealPanel();
    }
    mainWindow.webContents.send('online-speech-status', { enabled: onlineSpeechEnabled });
    if (!isLinux && settings.useWindowsAccent) {
      try {
        const accent = normalizeAccentColor(systemPreferences.getAccentColor());
        if (accent) mainWindow.webContents.send('accent-color-updated', accent);
      } catch (_) {}
    }
    const timeSinceCache = Date.now() - lastAppScanTime;
    if (timeSinceCache > 5 * 60 * 1000) {
      scanApplications();
    }
  }
}

async function findApplicationsIn(folder) {
  let results = [];
  try {
    const files = await fs.readdir(folder, { withFileTypes: true });
    for (const file of files) {
      const fullPath = path.join(folder, file.name);
      if (file.isDirectory()) {
        results = results.concat(await findApplicationsIn(fullPath));
      } else if (
        file.name.toLowerCase().endsWith(".lnk") ||
        file.name.toLowerCase().endsWith(".exe")
      ) {
        results.push({
          name: path.parse(file.name).name,
          path: fullPath,
        });
      }
    }
  } catch (err) {
    console.error(`Failed to read application folder: ${folder}`, err);
  }
  return results;
}

async function scanApplications() {
  appIcons.clear();
  if (isLinux) {
    applicationCache = await linux.scanApplications();
  } else {
    applicationCache.clear();
    const startMenuFolders = [
      path.join(
        "C:",
        "ProgramData",
        "Microsoft",
        "Windows",
        "Start Menu",
        "Programs"
      ),
      app.getPath("appData")
        ? path.join(
            app.getPath("appData"),
            "Microsoft",
            "Windows",
            "Start Menu",
            "Programs"
          )
        : null,
    ].filter(Boolean);

    for (const folder of startMenuFolders) {
      const appsInFolder = await findApplicationsIn(folder);
      for (const appEntry of appsInFolder) {
        if (!applicationCache.has(appEntry.name)) {
          applicationCache.set(appEntry.name, appEntry.path);
        }
      }
    }
  }
  try {
    const steam = await scanSteamGames();
    steamRootsCache = steam.roots;
    for (const [name, uri] of steam.games.entries()) {
      if (!applicationCache.has(name)) applicationCache.set(name, uri);
    }
  } catch (err) {
    console.warn('Steam game scan failed:', err?.message || err);
  }
  console.log(`Scanned and cached ${applicationCache.size} applications.`);
  lastAppScanTime = Date.now();
}

function fetchDuckDuckGoResults(query) {
  return new Promise((resolve, reject) => {
    // Limit query length
    const safeQuery = query.length > 1024 ? query.slice(0, 1024) : query;
    const language = CortanaI18n.current();
    const postData = `q=${encodeURIComponent(safeQuery)}` + (language === 'en' ? '' : `&kl=${language}-${language}`);
    const options = {
      hostname: "html.duckduckgo.com",
      path: "/html/",
      method: "POST",
      timeout: 10000,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Content-Length": Buffer.byteLength(postData),
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
    };
    const req = https.request(options, (res) => {
      // Validate HTTP status code
      if (res.statusCode !== 200) {
        reject(new Error(`DuckDuckGo request failed with status ${res.statusCode}`));
        return;
      }
      let data = "";
      res.setEncoding('utf8');
      res.on("data", (chunk) => {
        // Limit response size
        if ((data += chunk).length > 1_000_000) {
          req.destroy();
          reject(new Error('DuckDuckGo response was too large.'));
          return;
        }
      });
      res.on("end", () => {
        try {
          const results = parseDuckDuckGoHTML(data);
          resolve(results);
        } catch (e) {
          reject(new Error("Failed to parse search results"));
        }
      });
    });
    req.on("error", reject);
    // Add request timeout
    req.setTimeout(10000, () => {
      req.destroy();
      reject(new Error('DuckDuckGo request timed out.'));
    });
    req.write(postData);
    req.end();
  });
}

function decodeHTMLEntities(text) {
  const codePoint = (entity, value, radix) => {
    const n = parseInt(value, radix);
    return n > 0 && n <= 0x10FFFF && (n < 0xD800 || n > 0xDFFF) ? String.fromCodePoint(n) : entity;
  };
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  // One pass, so a decoded "&" (from "&amp;lt;" or "&#38;lt;") is never decoded again.
  return text.replace(/&(?:#[xX]([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos|nbsp));/g, (entity, hex, dec, name) =>
    name ? named[name] : codePoint(entity, hex || dec, hex ? 16 : 10));
}

function parseDuckDuckGoHTML(html) {
  const results = [];
  const linkRegex = /<a[^>]+class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/i;
  const snippetRegex = /<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i;
  const text = (value) => decodeHTMLEntities(value.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim());

  // Each result block starts with its class list, so title, URL and snippet stay together.
  const blocks = html.split(/<div[^>]*\sclass="(?=result[\s"])/i).slice(1);
  for (const block of blocks) {
    if (results.length >= 8) break;
    if (/\bresult--ad\b/.test(block.slice(0, block.indexOf('"')))) continue;
    const match = linkRegex.exec(block);
    if (!match) continue;
    let url = decodeHTMLEntities(match[1]);
    const redirMatch = /uddg=([^&]+)/.exec(url);
    if (redirMatch) {
      url = decodeURIComponent(redirMatch[1]);
    }
    let link;
    try { link = new URL(url, "https://duckduckgo.com/"); } catch { continue; }
    // The ad-click tracker and unresolved redirects lead back to DuckDuckGo, not to a result site.
    if (link.hostname === "duckduckgo.com" && (link.pathname === "/y.js" || link.pathname === "/l/")) continue;
    const title = text(match[2]);
    const snippet = snippetRegex.exec(block);
    if (title && url) {
      results.push({ title, url, snippet: snippet ? text(snippet[1]) : "" });
    }
  }

  return results;
}

// Desktop entries and discovered Steam games Cortana found are launched; anything else opens with its default app.
// Resolves to an error message, or '' on success, like shell.openPath.
async function openDesktopPath(target, { allowSteamUri = false } = {}) {
  if (isSteamGameUri(target)) {
    const allowed = allowSteamUri || [...applicationCache.values()].includes(target);
    if (!allowed) return 'Application could not be opened.';
    try {
      await shell.openExternal(target);
      return '';
    } catch (err) {
      return err?.message || 'Application could not be opened.';
    }
  }
  if (isLinux && path.extname(target).toLowerCase() === '.desktop') {
    const discovered = [...applicationCache.values()].includes(target);
    return discovered && await linux.launchApplication(target) ? '' : 'Application could not be opened.';
  }
  return shell.openPath(target);
}

function closeApp() {
  if (
    isClosing ||
    !mainWindow ||
    mainWindow.isDestroyed() ||
    !mainWindow.isVisible()
  ) {
    return;
  }
  isClosing = true;
  quitAfterDismiss = !compactWake && !settings.closeToTray;
  lastHiddenTime = Date.now();
  updateSpeechPause();
  mainWindow.webContents.send('go-idle-and-close');
  dismissTimer = setTimeout(finishWindowDismissal, 550);
}

function finishWindowDismissal() {
  if (!isClosing || !mainWindow || mainWindow.isDestroyed()) return;
  clearTimeout(dismissTimer);
  if (quitAfterDismiss) {
    app.isQuitting = true;
    app.quit();
  } else {
    mainWindow.hide();
  }
}

function trustedSender(event) {
  return mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents &&
    event.senderFrame === mainWindow.webContents.mainFrame;
}

function registerIpcHandlers() {
  ipcMain.handle('decode-animation', (_event, filename, maxHeight) => {
    if (typeof filename !== 'string' || !/^[\w -]+\.gif$/i.test(filename)) throw new Error('Invalid animation asset');
    if (!Number.isInteger(maxHeight) || maxHeight < 1 || maxHeight > 822) throw new Error('Invalid animation size');
    return animations.decode(path.join(assetsPath, filename), maxHeight);
  });
  ipcMain.on("get-is-packaged", (event) => {
    event.returnValue = app.isPackaged;
  });
  ipcMain.on('get-translations', event => { event.returnValue = translations; });

  ipcMain.on('hide-window', event => {
    if (mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents) {
      finishWindowDismissal();
    }
  });

  ipcMain.on('close-app', closeApp);
  ipcMain.handle('expand-wake-window', (event, complete) => {
    if (!mainWindow || mainWindow.isDestroyed() || event.senderFrame !== mainWindow.webContents.mainFrame ||
        !mainWindow.isVisible() || isClosing || !compactWake) return false;
    if (complete === true) {
      compactWake = false;
      return true;
    }
    restoreWakeWindowSize();
    return mainWindow.getContentBounds().height;
  });

  ipcMain.handle("get-accent-color", () => {
    if (isLinux) return { success: false };
    try {
      const accent = systemPreferences.getAccentColor();
      return { success: true, color: normalizeAccentColor(accent) };
    } catch (e) {
      return { success: false };
    }
  });

  ipcMain.handle("search-web", async (event, query) => {
    try {
      const results = await fetchDuckDuckGoResults(query);
      return { success: true, results };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle("ask-openai", async (event, query) => {
    if (typeof query !== 'string' || !query.trim()) {
      return { success: false, error: localize('Empty query.') };
    }

    const apiKey = settings.openaiApiKey;
    let apiUrl = settings.aiApiUrl || "https://api.openai.com/v1/chat/completions";
    const model = settings.aiModel || "gpt-4o-mini";
    const systemPrompt = settings.aiSystemPrompt || DEFAULT_SETTINGS.aiSystemPrompt;

    if (typeof model !== 'string' || !model.trim()) {
      return { success: false, error: localize('Invalid model.') };
    }
    if (typeof systemPrompt !== 'string') {
      return { success: false, error: localize('Invalid system prompt.') };
    }

    let urlObj;
    try {
      urlObj = normalizeEndpoint(apiUrl);
      apiUrl = urlObj.toString();
    } catch (_) {
      return { success: false, error: localize('Invalid AI API URL.') };
    }

    if (!['http:', 'https:'].includes(urlObj.protocol)) {
      return { success: false, error: localize('AI API URL must use http or https.') };
    }

    const isLocal = isLoopback(apiUrl);
    if (!apiKey && !isLocal) {
      return { success: false, error: localize("No API key configured. Add your key in Settings > AI.") };
    }

    const body = JSON.stringify({
      model,
      messages: [
        // The saved prompt stays untouched; replies follow the app language (named in English for the model).
        { role: "system", content: CortanaI18n.current() === 'en' ? systemPrompt : `${systemPrompt}\n\nReply in ${new Intl.DisplayNames(['en'], { type: 'language' }).of(CortanaI18n.current())}.` },
        { role: "user", content: query.trim() },
      ],
      max_tokens: 500,
      stream: false,
    });

    const headers = {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const transport = urlObj.protocol === "https:" ? https : http;

    try {
      const data = await new Promise((resolve, reject) => {
        let settled = false;
        let deadline;

        const finish = (callback, value) => {
          if (settled) return;
          settled = true;
          clearTimeout(deadline);
          callback(value);
        };

        const req = transport.request(
          {
            // URL keeps the brackets on IPv6 literals; Linux name lookup rejects them.
            hostname: urlObj.hostname.replace(/^\[|\]$/g, ''),
            port: urlObj.port || (urlObj.protocol === "https:" ? 443 : 80),
            path: urlObj.pathname + urlObj.search,
            method: "POST",
            headers,
          },
          (res) => {
            res.setEncoding('utf8');
            let responseData = '';
            let responseBytes = 0;

            res.on('data', (chunk) => {
              responseBytes += Buffer.byteLength(chunk);

              if (responseBytes > AI_MAX_RESPONSE_BYTES) {
                req.destroy();
                finish(
                  reject,
                  new Error('AI provider response was too large.')
                );
                return;
              }

              responseData += chunk;
            });

            res.on('error', error => finish(reject, error));
            res.on('aborted', () => finish(reject, new Error('AI provider disconnected before completing its response.')));
            res.on('end', () => {
              if (settled) return;

              if (
                typeof res.statusCode === 'number' &&
                (res.statusCode < 200 || res.statusCode >= 300)
              ) {
                const failure = new Error('AI provider request failed.');
                failure.status = res.statusCode;
                finish(reject, failure);
                return;
              }

              let parsed;
              try {
                parsed = responseData
                  ? JSON.parse(responseData)
                  : null;
              } catch (_) {
                finish(
                  reject,
                  new Error(
                    `AI provider returned an invalid response${
                      res.statusCode ? ` (HTTP ${res.statusCode})` : ''
                    }.`
                  )
                );
                return;
              }

              finish(resolve, parsed);
            });
          }
        );

        req.setTimeout(AI_REQUEST_TIMEOUT_MS, () => {
          req.destroy(
            new Error('AI provider request timed out.')
          );
        });
        deadline = setTimeout(() => req.destroy(new Error('AI provider request timed out.')), AI_REQUEST_TIMEOUT_MS);

        req.on('error', (error) => {
          finish(reject, error);
        });

        req.write(body);
        req.end();
      });

      if (
        data &&
        Array.isArray(data.choices) &&
        data.choices[0] &&
        data.choices[0].message &&
        typeof data.choices[0].message.content === 'string' && data.choices[0].message.content.trim()
      ) {
        return { success: true, text: data.choices[0].message.content.trim() };
      }

      return { success: false, error: localize('Your AI provider did not return an answer. Check the model in Settings and try again.') };
    } catch (error) {
      const message = error.code === 'ECONNREFUSED' && isLocal
        ? localize('Your local AI server is not running at this address. Start it and check the server address and model in Settings.') :
        [401, 403].includes(error.status) ? localize('Your AI provider did not accept the request. Check your API key and model access in Settings.') :
        error.status === 429 ? localize('Your AI provider has reached its usage limit. Wait a little or check your account with the provider.') :
        [400, 404].includes(error.status) ? localize('Your AI provider could not use these settings. Check the model and server address in Settings.') :
        localize('Could not get an answer from your AI provider. Check your connection and provider settings, then try again.');
      return { success: false, error: message };
    }
  });

  ipcMain.on('set-assistant-shortcut-recording', (event, recording) => {
    if (event.sender !== mainWindow?.webContents || typeof recording !== 'boolean') return;
    recordingAssistantShortcut = recording && isSettingsVisible && mainWindow.isFocused();
  });
  ipcMain.handle('set-assistant-hotkey', async (_event, accelerator) => {
    if (typeof accelerator !== 'string') return { success: false, error: localize('Record a shortcut such as Ctrl+Shift+C.') };
    accelerator = parseShortcut(accelerator);
    if (!validateSettingValue('assistantHotkey', accelerator)) return { success: false, error: localize('Invalid keyboard shortcut.') };
    const previous = registeredHotkey;
    const result = registerAssistantHotkey(accelerator);
    if (!result.success) return result;
    const saved = await saveSettings({ assistantHotkey: accelerator });
    if (!saved.success) {
      const restored = registerAssistantHotkey(previous);
      return { ...saved, error: restored.success ? saved.error : localize('{error} The previous shortcut could not be restored; apply it again.', { error: saved.error }) };
    }
    return result;
  });
  ipcMain.handle('get-hotkey-status', () => ({ accelerator: registeredHotkey, configured: settings.assistantHotkey }));
  ipcMain.handle('get-headset-button-status', () => headsetButton ? headsetButton.status() : {
    enabled: settings.headsetAssistantButton,
    fallbackKey: settings.headsetFallbackTrigger,
    fallbackActive: false,
    fallbackError: '',
    ofonoActive: false,
    rfcommEnabled: settings.headsetRfcommHfp,
    rfcommActive: false,
    rfcommState: '',
    rfcommError: '',
    rfcommDevices: [],
    platform: process.platform,
    waylandSession: isLinux && (process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY)),
    lastTrigger: null,
  });
  ipcMain.handle('set-headset-fallback-trigger', async (_event, key) => {
    if (!validHeadsetFallbackKey(key)) return { success: false, error: 'Unsupported headset fallback button.' };
    if (!headsetButton) return { success: false, error: 'Headset button controller is unavailable.' };
    const previous = headsetButton.status().fallbackKey;
    const result = headsetButton.registerFallback(key, { conflictWith: registeredHotkey });
    if (!result.success) return { ...result, status: headsetButton.status() };
    const saved = await saveSettings({ headsetFallbackTrigger: key });
    if (!saved.success) {
      const restored = headsetButton.registerFallback(previous, { conflictWith: registeredHotkey });
      return {
        ...saved,
        status: headsetButton.status(),
        error: restored.success ? saved.error : saved.error + ' The previous fallback button could not be restored; select it again.',
      };
    }
    return { ...result, status: headsetButton.status() };
  });
  ipcMain.handle('search-suggestions', async (_event, query) => {
    if (typeof query !== 'string' || query.length > 512 || !query.trim()) return [];
    return new Promise(resolve => {
      const req=https.get('https://suggestqueries.google.com/complete/search?client=chrome&q='+encodeURIComponent(query)+(CortanaI18n.current()==='en'?'':'&hl='+CortanaI18n.current()),res=>{
        let data=''; res.setEncoding('utf8'); res.on('data',chunk=>{ data+=chunk; if(data.length>65536)req.destroy(); });
        res.on('error',()=>resolve([])); res.on('end',()=>{try{const values=JSON.parse(data)[1];resolve(Array.isArray(values)?values.filter(v=>typeof v==='string').slice(0,4):[]);}catch{resolve([]);}});
      }); req.on('error',()=>resolve([])); req.setTimeout(3000,()=>{req.destroy();resolve([]);});
    });
  });
  ipcMain.handle('release-tts-file', async (_event, filename) => {
    if (!generatedTtsFiles.delete(filename)) return false;
    await fs.unlink(filename).catch(()=>{}); return true;
  });
  ipcMain.handle('get-notebook', () => notebook);
  ipcMain.handle('save-notebook', async (_event, value) => {
    if (!notebookWritable) return { success: false, error: localize('Your Notebook could not be read safely. The original file has been kept; check it before saving changes.') };
    if (!validNotebook(value)) return { success: false, error: localize('Invalid notebook data or maximum size exceeded.') };
    try {
      const collectionsChanged = JSON.stringify(notebook.collections || []) !== JSON.stringify(value.collections || []);
      const profileChanged = JSON.stringify(notebook.profile || {}) !== JSON.stringify(value.profile || {});
      const tasksChanged = JSON.stringify(notebook.todos || []) !== JSON.stringify(value.todos || []) ||
        JSON.stringify(notebook.lists || []) !== JSON.stringify(value.lists || []);
      await atomicWriteFile(NOTEBOOK_FILE, JSON.stringify(value, null, 2));
      notebook = value;
      const collectionsBackupQueued = collectionsChanged ? scheduleAutoCollectionsBackup() : false;
      if (profileChanged) scheduleAutoSettingsBackup();
      return { success: true, collectionsBackupQueued, tasksChanged };
    } catch (error) { return { success: false, error: localize('Could not save your Notebook on this computer. Your changes are still here; check the data folder and try again.') }; }
  });
  async function collectSpeechDiagnostics() {
    const model = speechModelFor(CortanaI18n.current()) || ENGLISH_MODEL;
    return {
      environment: await speechEnvironment(),
      audioDefaults: isLinux ? await linux.audioDefaults() : await new Promise(resolve => {
        execFile('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File',
          app.isPackaged ? path.join(process.resourcesPath, 'speech.ps1') : path.join(__dirname, 'speech.ps1'), '-Inventory'],
        { windowsHide: true, timeout: 15000, maxBuffer: 32768 }, (error, stdout) => {
          try { resolve(error ? { error: error.message } : JSON.parse(stdout)); }
          catch (_) { resolve({ error: 'Audio defaults could not be read.' }); }
        });
      }),
      capabilities: speech?.capabilities(),
      localSpeech: {
        language: CortanaI18n.current(),
        recognitionEngine: settings.recognitionEngine,
        recognitionMode: settings.recognitionMode,
        modelId: model.id,
        modelAvailable: modelAvailable(speechModelDirectory(model), model.files),
        wakeModelAvailable: modelAvailable(wakeModelDirectory(app.isPackaged, process.resourcesPath), WAKE_FILES),
        hasCustomInputDevice: Boolean(settings.speechInputDeviceId),
      },
      headsetButton: headsetButton?.status() ?? null,
      events: diagnosticEvents,
      logPath: diagnosticsFile,
    };
  }
  ipcMain.handle('speech-diagnostics', async () => collectSpeechDiagnostics());
  ipcMain.handle('copy-speech-diagnostics', async (event) => {
    if (!trustedSender(event)) return { success: false, error: localize('Diagnostics can only be copied from Cortana.') };
    try {
      const text = JSON.stringify(await collectSpeechDiagnostics(), null, 2);
      await clipboard.writeText(text);
      return { success: true, bytes: Buffer.byteLength(text, 'utf8') };
    } catch (_) {
      return { success: false, error: localize('Could not copy speech diagnostics. Try again.') };
    }
  });
  ipcMain.handle('headset-rfcomm-setup', async (event, action) => {
    if (!trustedSender(event)) return { success: false, error: localize('Setup failed.') };
    const confirm = async (message, detail, button) => (await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender) || undefined, {
      type: 'question', buttons: [button, localize('Cancel')], defaultId: 1, cancelId: 1, message, detail, noLink: true,
    })).response === 0;
    const dropIn = isLinux ? linux.rfcommDropIn() : null;
    const restart = () => new Promise((resolve) => execFile('systemctl', ['--user', 'restart', 'wireplumber'], { timeout: 15000 }, (error) => resolve(error ? error.message : '')));
    try {
      if (action === 'open-windows' && process.platform === 'win32') {
        // Explorer exits non-zero even on success, so the result is ignored.
        execFile('explorer.exe', ['shell:::{A8A91A66-3A7D-4424-8D24-04E180695C7A}'], { windowsHide: false }, () => {});
        return { success: true };
      }
      if (action === 'win32-etw-status' && process.platform === 'win32') {
        const installedScript = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'CortanaElectron', 'hfp-rfcomm.ps1');
        try {
          await fs.access(installedScript);
          return { success: true, configured: true };
        } catch {
          return { success: true, configured: false };
        }
      }
      if ((action === 'win32-etw-apply' || action === 'win32-etw-revert') && process.platform === 'win32') {
        const scriptPath = app.isPackaged ? path.join(process.resourcesPath, 'hfp-rfcomm.ps1') : path.join(__dirname, 'hfp-rfcomm.ps1');
        const flag = action === 'win32-etw-apply' ? '-InstallEtwService' : '-UninstallEtwService';
        const installedScript = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'CortanaElectron', 'hfp-rfcomm.ps1');
        const targetScript = action === 'win32-etw-revert' ? installedScript : scriptPath;
        const psQuote = value => "'" + String(value).replace(/'/g, "''") + "'";
        const quotedScript = psQuote('"' + targetScript.replace(/"/g, '') + '"');
        const elevateCmd = `$p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',${quotedScript},'${flag}'); exit $p.ExitCode`;
        const runElevated = () => new Promise(resolve => {
          execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', elevateCmd], { windowsHide: true, timeout: 60000 }, (error, _stdout, stderr) => {
            if (!error) return resolve({ success: true });
            const msg = String(stderr || error.message || '');
            if (/canceled by the user|cancelled by the user/i.test(msg)) return resolve({ success: false, cancelled: true });
            resolve({ success: false, error: localize('Setup failed.') });
          });
        });
        const result = await runElevated();
        if (!result.success) return result;
        if (action === 'win32-etw-apply') {
          const saved = await setSettings({ headsetAssistantButton: true, headsetRfcommHfp: true });
          if (!saved.success) return saved;
          headsetButton?.restartRfcomm?.();
          return { success: true, rfcommEnabled: true };
        }
        return { success: true };
      }
      if (action === 'linux-status' && isLinux) {
        return { success: true, configured: await linux.hasRfcommConfig(dropIn) };
      }
      if (action === 'linux-apply' && isLinux) {
        if (!await confirm(localize('Free the hands-free profile for Cortana?'),
          localize('This creates {file}, restarts WirePlumber, then turns on the headset assistant button and RFCOMM listener. Your headphones may disconnect after WirePlumber restarts. The headset microphone stops working until you undo it. Use a separate microphone.', { file: dropIn }), localize('Set up'))) return { success: false, cancelled: true };
        return await linux.applyRfcommSetup(dropIn, restart, setSettings);
      }
      if (action === 'linux-revert' && isLinux) {
        if (!await confirm(localize('Restore the headset microphone?'),
          localize('This turns off the RFCOMM listener, removes {file} and restarts WirePlumber. Your headphones may disconnect after WirePlumber restarts.', { file: dropIn }), localize('Restore'))) return { success: false, cancelled: true };
        if (!await linux.hasRfcommConfig(dropIn)) return { success: false, error: localize('Setup failed.') };
        const before = await linux.bluetoothProfiles();
        const saved = await setSettings({ headsetRfcommHfp: false });
        if (!saved.success) return saved;
        try {
          if (headsetButton && !await headsetButton.waitForRfcommStop()) {
            return { success: false, rfcommEnabled: false, error: localize('The RFCOMM listener is still stopping. Try Undo setup again.') };
          }
          if (await linux.hasRfcommConfig(dropIn)) await fs.unlink(dropIn);
          const error = await restart();
          if (error) return { success: false, error, rfcommEnabled: false };
          const stereoAvailable = await linux.restoreBluetoothStereo(before);
          return { success: true, rfcommEnabled: false, stereoAvailable };
        } catch (error) {
          return { success: false, error: error.message, rfcommEnabled: false };
        }
      }
    } catch (error) {
      return { success: false, error: error.message };
    }
    return { success: false, error: 'Unsupported action.' };
  });

  ipcMain.handle('open-local-folder', async (_event, name) => {
    if (!['desktop', 'documents', 'downloads', 'pictures', 'music', 'videos', 'home'].includes(name)) return { success: false, error: localize('Unknown local folder.') };
    const error = await shell.openPath(app.getPath(name));
    if (error) {
      console.warn('[open-local-folder]', error);
      return { success: false, error: localize("I couldn't open that folder.") };
    }
    return { success: true };
  });

  ipcMain.handle("get-settings", async () => {
    const startupStatus = startup.status();
    return { ...settings, startupStatus, openAtLogin: startupStatus.supported && !startupStatus.error ? startupStatus.enabled : settings.openAtLogin };
  });

  ipcMain.handle('set-startup', async (_event, enabled) => {
    if (typeof enabled !== 'boolean') return { ...startup.status(), error: localize('Invalid startup setting.') };
    return startup.change(enabled, saveSettings);
  });

  function validSettingsPatch(patch) {
    return patch && !Array.isArray(patch) && typeof patch === 'object' && Object.keys(patch).length > 0 &&
      Object.entries(patch).every(([key, value]) => Object.hasOwn(DEFAULT_SETTINGS, key) &&
        !['assistantHotkey', 'classicWidth', 'classicHeight', 'customActions', 'headsetFallbackTrigger', 'interfaceRelease', 'openAtLogin', 'recognitionEngineSelected', 'speechModelDir'].includes(key) &&
        typeof value === typeof DEFAULT_SETTINGS[key] && validateSettingValue(key, value));
  }
  async function setSettings(patch, { skipRelaunch = false } = {}) {
    if (!validSettingsPatch(patch)) return { success: false, error: localize('That setting could not be saved. Check the value and try again.') };
    const prevMovable = settings.isMovable;
    const prevLanguage = settings.language;
    const result = await saveSettings(Object.hasOwn(patch, 'recognitionEngine')
      ? { ...patch, recognitionEngineSelected: true } : patch);
    if (!result.success) return result;
    let speechWarning;
    if (['recognitionMode', 'recognitionEngine', 'speechInputDeviceId'].some(key => Object.hasOwn(patch, key))) {
      try { await speech.engineChanged(); }
      catch (error) {
        logSpeech('engine-change-failed', errorDetails(error));
        speechWarning = localize('Your preference was saved, but the previous microphone session could not stop. Restart Cortana before using voice input.');
      }
      mainWindow?.webContents.send('speech-force-stop');
    }
    if (Object.hasOwn(patch, 'heyCortana')) await speech.setWake(patch.heyCortana).catch(error => logSpeech('wake-toggle-failed', errorDetails(error)));
    if (Object.hasOwn(patch, 'headsetAssistantButton')) headsetButton?.setEnabled(patch.headsetAssistantButton);
    if (Object.hasOwn(patch, 'headsetRfcommHfp')) headsetButton?.setRfcomm(!diagnosticSmoke && patch.headsetRfcommHfp);
    const languageChanged = Object.hasOwn(patch, 'language') && patch.language !== prevLanguage;
    const movableChanged = Object.hasOwn(patch, 'isMovable') && patch.isMovable !== prevMovable;
    if (languageChanged) loadTranslations();
    if (!skipRelaunch && (movableChanged || languageChanged)) {
      relaunch();
      app.quit();
    }
    return speechWarning ? { ...result, speechWarning, needsRelaunch: movableChanged || languageChanged } : { ...result, needsRelaunch: movableChanged || languageChanged };
  }
  ipcMain.handle('set-settings', async (_event, patch) => {
    const res = await setSettings(patch);
    if (res?.success) scheduleAutoSettingsBackup();
    return res;
  });
  ipcMain.handle('set-setting', async (_event, { key, value } = {}) => {
    const res = await setSettings({ [key]: value });
    if (res?.success) scheduleAutoSettingsBackup();
    return res;
  });

  let classicResizeDrag = null;
  ipcMain.handle('resize-classic-window', async (event, request = {}) => {
    if (!trustedSender(event) || settings.isMovable || !mainWindow || mainWindow.isDestroyed()) {
      classicResizeDrag = null;
      return { success: false };
    }
    const applyBounds = async (bounds, workArea, width, height, commit) => {
      const clamped = clampClassicSize({ bounds, workArea, customSize: { width, height } });
      const nextBounds = {
        x: workArea.x,
        y: workArea.y + workArea.height - clamped.height,
        width: clamped.width,
        height: clamped.height,
      };
      mainWindow.setBounds(nextBounds);
      if (commit) {
        const isDefault = clamped.width === clamped.minWidth && clamped.height === clamped.minHeight;
        const result = await saveSettings({
          classicWidth: isDefault ? 0 : clamped.width,
          classicHeight: isDefault ? 0 : clamped.height,
        });
        return { success: result.success, bounds: nextBounds, minWidth: clamped.minWidth, minHeight: clamped.minHeight, isDefault };
      }
      return { success: true, bounds: nextBounds, minWidth: clamped.minWidth, minHeight: clamped.minHeight };
    };

    if (request?.action === 'start') {
      const currentBounds = mainWindow.getBounds();
      const display = screen.getDisplayMatching(currentBounds);
      const workArea = displayWorkArea(display);
      const min = classicDefaultSize({ bounds: display.bounds, workArea });
      mainWindow.setMinimumSize(min.width, min.height);
      classicResizeDrag = {
        axis: typeof request.axis === 'string' ? request.axis : 'xy',
        startCursor: screen.getCursorScreenPoint(),
        startBounds: currentBounds,
        displayBounds: display.bounds,
        workArea,
      };
      return { success: true, bounds: currentBounds, minWidth: min.width, minHeight: min.height };
    }

    if (request?.action === 'move' || request?.action === 'end') {
      if (!classicResizeDrag) return { success: false };
      const cursor = screen.getCursorScreenPoint();
      const drag = classicResizeDrag;
      if (request.action === 'end') classicResizeDrag = null;
      const width = drag.axis.includes('x') ? drag.startBounds.width + (cursor.x - drag.startCursor.x) : drag.startBounds.width;
      const height = drag.axis.includes('y') ? drag.startBounds.height + (drag.startCursor.y - cursor.y) : drag.startBounds.height;
      return applyBounds(drag.displayBounds, drag.workArea, width, height, request.action === 'end');
    }

    classicResizeDrag = null;
    const display = screen.getDisplayMatching(mainWindow.getBounds());
    const workArea = displayWorkArea(display);
    const min = classicDefaultSize({ bounds: display.bounds, workArea });
    mainWindow.setMinimumSize(min.width, min.height);
    if (request?.reset) {
      return applyBounds(display.bounds, workArea, min.width, min.height, true);
    }
    return applyBounds(display.bounds, workArea, request?.width, request?.height, Boolean(request?.commit));
  });

function validateCustomActions(actions) {
  return CortanaCustomActions.validateActions(actions, localize);
}

ipcMain.handle("set-custom-actions", async (event, actions) => {
    const check = validateCustomActions(actions);
    if (!check.valid) {
      return { success: false, error: check.error || localize('Invalid custom actions format.') };
    }
    const cleaned = actions.map(CortanaCustomActions.sanitizeActionForSave);
    return await saveSettings({ customActions: cleaned });
  });

  ipcMain.handle('reset-all-settings', () => mutateReminders(async () => {
    const previousSettings = settings;
    const previousReminders = reminders;
    // Keep the same reset scope: settings, actions and reminders; never Notebook or installed voices.
    const saved = await saveSettings({ ...DEFAULT_SETTINGS, firstRunComplete: settings.firstRunComplete, firstRunRelease: settings.firstRunRelease, customActions: [] }, true);
    if (!saved.success) return saved;
    try {
      await saveReminders([]);
      reminders = [];
    } catch (error) {
      reminders = previousReminders;
      const restored = await saveSettings(previousSettings, true);
      return { success: false, error: restored.success
        ? localize('Could not reset reminders. Your settings and reminders have been kept. Check the data folder and try again.')
        : localize('The reset could not finish. Reminders have been kept, but some settings may have changed. Check the data folder before trying again.') };
    }
    previousReminders.forEach(clearReminderTimeout);
    await speech.setWake(false).catch(error => logSpeech('reset-wake-stop-failed', errorDetails(error)));
    registerAssistantHotkey('');
    headsetButton?.setEnabled(DEFAULT_SETTINGS.headsetAssistantButton);
    headsetButton?.setRfcomm(false);
    headsetButton?.registerFallback('');
    relaunch();
    app.quit();
    return { success: true };
  }));

  ipcMain.handle("find-application", async (event, query) => {
    const queryLower = query.toLowerCase();
    const matchingApps = [];

    for (const [name, appPath] of applicationCache.entries()) {
      if (name.toLowerCase().includes(queryLower)) {
        matchingApps.push({ name, path: appPath });
      }
    }
    return matchingApps;
  });

  ipcMain.handle('get-application-icon', (event, name) => appIcons.get(applicationCache, name));

  ipcMain.handle("search-applications", async (event, query) => {
    if (typeof query !== 'string' || !query.trim() || query.length > 256) return [];
    const queryLower = query.toLowerCase();
    const matchingAppNames = [];

    for (const [name] of applicationCache.entries()) {
      if (name.toLowerCase().includes(queryLower)) {
        matchingAppNames.push(name);

      }
    }
    const rank = name => name.toLowerCase() === queryLower ? 0 : name.toLowerCase().startsWith(queryLower) ? 1 : 2;
    return matchingAppNames.sort((a, b) => rank(a) - rank(b)).slice(0, 6);
  });

  let fileQuery = 0;
  ipcMain.handle("search-files", async (event, query, filter = '') => {
    if (!['', 'file', 'folder', 'photo', 'video', 'music'].includes(filter)) return [];
    const { searchFiles, matchesFilter } = require('./lib/file-search');
    const generation = ++fileQuery;
    if (typeof query !== 'string' || !query.trim() || query.length > 256) return [];
    if (!isLinux && settings.useEverythingSearch) {
      try {
        const port = settings.everythingPort || 80;
        const results = await queryEverything(query, port, filter);
        if (results && results.results) {
          return results.results.filter(r => r && typeof r.name === 'string' && typeof r.path === 'string' &&
            path.isAbsolute(r.path) && path.basename(r.name) === r.name && !['.', '..'].includes(r.name)).map(r => ({
            folder: r.type === 'folder',
            name: r.name,
            path: r.path ? path.join(r.path, r.name) : r.name,
          })).filter(item => matchesFilter(item, filter)).slice(0, 10);
        }
      } catch (_) {}
    }
    const roots = ['documents', 'desktop', 'downloads', 'pictures', 'music', 'videos'].map(key => app.getPath(key));
    return searchFiles(query, roots, () => generation === fileQuery, filter);
  });

  ipcMain.handle("check-everything", async () => {
    if (isLinux) return false;
    try {
      const port = settings.everythingPort || 80;
      await queryEverything("test", port);
      return true;
    } catch (_) {
      return false;
    }
  });

  function queryEverything(query, port, filter = '') {
    return new Promise((resolve, reject) => {
      // Validate port - must be a valid port number
      const effectivePort = port && Number.isInteger(port) && port > 0 && port <= 65535 ? port : 80;
      // Limit query length, then build the query from the truncated value
      const safeQuery =
        typeof query === 'string'
          ? query.slice(0, 256)
          : '';
      const prefix = { photo: 'pic:', video: 'video:', music: 'audio:', folder: 'folder:', file: 'file:' }[filter] || '';
      const encodedQuery = encodeURIComponent(prefix + safeQuery);
      const urlPath = `/?search=${encodedQuery}&json=1&count=10&path_column=1&sort=date_modified&ascending=0`;
      // Everything Search must remain limited to loopback hosts
      const options = {
        hostname: "localhost",
        port: effectivePort,
        path: urlPath,
        method: "GET",
      };
      const req = http.request(options, (res) => {
        let data = "";
        res.setEncoding('utf8');
        res.on("data", (chunk) => {
          // Limit response size
          if ((data += chunk).length > 1_000_000) {
            req.destroy();
            reject(new Error('Everything response was too large.'));
            return;
          }
        });
        res.on("end", () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(e);
          }
        });
      });
      req.on("error", reject);
      // Add request timeout
      req.setTimeout(2000, () => {
        req.destroy();
        reject(new Error('Everything request timed out.'));
      });
      req.end();
    });
  }

  ipcMain.handle(
  'open-application-fallback',
  async (event, appName) => {
    if (isLinux || !isSafeFallbackAppName(appName)) {
      return {
        success: false,
        error: localize('Invalid application name.'),
      };
    }

    const target = appName.trim();
    if (!/^[a-z0-9_.-]+(?:\.exe)?$/i.test(target)) return { success: false, error: localize('Choose a Start Menu application, configured shortcut, or executable name.') };
    return new Promise(resolve => {
      const child = spawn(target, [], { windowsHide: false, shell: false, detached: true, stdio: 'ignore' });
      child.once('error', () => resolve({ success: false, error: localize('Application could not be opened.') }));
      child.once('spawn', () => { child.unref(); resolve({ success: true }); });
    });
  });

  ipcMain.on("open-external-link", (event, url) => {
    const validated = validateExternalUrl(url);
    if (!validated) {
      console.warn('[open-external-link] Rejected invalid URL:', url);
      return;
    }
    shell.openExternal(validated).catch((err) => {
      console.error(`Failed to open external link ${validated}:`, err);
    });
  });

  const MAX_PATH_LENGTH = 4096;
  ipcMain.handle('open-action-url', async (_event, url) => {
    const validated = validateExternalUrl(url);
    if (!validated) return { success: false };
    try { await shell.openExternal(validated); return { success: true }; }
    catch (_) { return { success: false }; }
  });
  ipcMain.handle('open-action-path', async (_event, filename) => {
    if (typeof filename !== 'string' || filename.length > MAX_PATH_LENGTH || isPathControlValue(filename)) return { success: false };
    const trimmed = filename.trim();
    const target = isSteamGameUri(trimmed) ? trimmed : path.resolve(filename);
    try { return { success: !(await openDesktopPath(target, { allowSteamUri: isSteamGameUri(trimmed) })) }; }
    catch (_) { return { success: false }; }
  });

function isPathControlValue(fsPath) {
  return !fsPath || /[\0-\x1f\x7f]/.test(fsPath);
}

ipcMain.on("open-path", (event, fsPath, failureCommand) => {
    if (typeof fsPath !== 'string' || !fsPath.trim() || fsPath.length > MAX_PATH_LENGTH) {
      return;
    }
    if (isPathControlValue(fsPath)) {
      console.warn('[open-path] Rejected path with control characters');
      return;
    }
    const trimmed = fsPath.trim();
    const normalizedPath = isSteamGameUri(trimmed) ? trimmed : path.resolve(fsPath);
    openDesktopPath(normalizedPath).then((result) => {
      if (result) {
        console.error(`Failed to open path ${normalizedPath}:`, result);
        if (failureCommand === 'open-application' && !event.sender.isDestroyed()) {
          event.sender.send('command-failed', { command: 'open-application' });
        }
      }
    }).catch((err) => {
      console.error(`Failed to open path ${normalizedPath}:`, err);
      if (failureCommand === 'open-application' && !event.sender.isDestroyed()) {
        event.sender.send('command-failed', { command: 'open-application' });
      }
    });
  });

  const MAX_COMMAND_LENGTH = 4096;

ipcMain.handle('run-action-command', (_event, command) => {
  if (typeof command !== 'string' || !command.trim() || command.length > MAX_COMMAND_LENGTH || hasControlChars(command)) {
    return { success: false, error: localize('Check the command in this action.') };
  }
  return new Promise(resolve => exec(command, { windowsHide: true }, error => resolve(error
    ? { success: false, error: isLinux ? localize('Linux could not complete this command. Check it in Settings.') : localize('Windows could not complete this command. Check it in Settings.') }
    : { success: true })));
});

ipcMain.handle('run-ui-action', async (event, step) => {
  if (!trustedSender(event)) return { success: false, error: localize('Invalid action step.') };
  if (isLinux) {
    return { success: false, error: localize('Desktop automation actions are available on Windows.') };
  }
  if (!step || typeof step !== 'object' || !['click_button', 'press_key'].includes(step.type)) {
    return { success: false, error: localize('Unknown action type.') };
  }
  const script = app.isPackaged ? path.join(process.resourcesPath, 'ui-action.ps1') : path.join(__dirname, 'ui-action.ps1');
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Action', step.type];
  if (step.type === 'click_button') {
    const btn = CortanaCustomActions.parseClickButton(step.value);
    if (!btn) return { success: false, error: localize('Enter a button name (or Window | Button).') };
    args.push('-ButtonName', btn.buttonName);
    if (btn.windowTitle) args.push('-WindowTitle', btn.windowTitle);
  } else if (step.type === 'press_key') {
    const combo = CortanaCustomActions.parseKeyCombo(step.value);
    if (!combo) return { success: false, error: localize('Enter a key or shortcut like Space, Enter, or Ctrl+S.') };
    args.push('-Keys', combo.normalized);
  }
  return new Promise(resolve => {
    execFile('powershell.exe', args, { windowsHide: true, timeout: 8000, maxBuffer: 32768 }, (error, stdout) => {
      try {
        const parsed = JSON.parse(String(stdout || '').trim());
        if (parsed && parsed.success) return resolve({ success: true, matched: parsed.matched || '' });
        return resolve({ success: false, error: parsed?.error ? localize(parsed.error) : localize('Could not complete that desktop action.') });
      } catch {
        resolve({ success: false, error: error ? localize('Could not complete that desktop action.') : localize('Could not complete that desktop action.') });
      }
    });
  });
});

ipcMain.on("run-command", (event, command) => {
    if (typeof command !== 'string' || !command.trim() || command.length > MAX_COMMAND_LENGTH || hasControlChars(command)) {
      return;
    }
    const onFailure = error => {
      if (error) {
        console.error(`Failed to execute command "${command}":`, error);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("command-failed", {
            command: "run-command",
          });
        }
      }
    };
    if (isLinux) {
      if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) return;
      linux.runSystemCommand(command).then(success => {
        if (!success) onFailure(new Error('The desktop could not complete this system command.'));
      });
    } else exec(command, onFailure);
  });

  const MS_SETTINGS_URI_WHITELIST = new Set([
  'ms-settings:display',
  'ms-settings:sound',
  'ms-settings:notifications',
  'ms-settings:quiethours',
  'ms-settings:powersleep',
  'ms-settings:battery',
  'ms-settings:storagesense',
  'ms-settings:tabletmode',
  'ms-settings:multitasking',
  'ms-settings:clipboard',
  'ms-settings:bluetooth',
  'ms-settings:printers',
  'ms-settings:mousetouchpad',
  'ms-settings:devices-touchpad',
  'ms-settings:typing',
  'ms-settings:pen',
  'ms-settings:autoplay',
  'ms-settings:',
  'ms-settings:usb',
  'ms-settings:network',
  'ms-settings:network-wifi',
  'ms-settings:network-ethernet',
  'ms-settings:network-vpn',
  'ms-settings:network-airplanemode',
  'ms-settings:network-mobilehotspot',
  'ms-settings:datausage',
  'ms-settings:network-proxy',
  'ms-settings:personalization',
  'ms-settings:personalization-background',
  'ms-settings:personalization-colors',
  'ms-settings:lockscreen',
  'ms-settings:themes',
  'ms-settings:fonts',
  'ms-settings:personalization-start',
  'ms-settings:taskbar',
  'ms-settings:appsfeatures',
  'ms-settings:defaultapps',
  'ms-settings:maps',
  'ms-settings:videoplayback',
  'ms-settings:accounts',
  'ms-settings:yourinfo',
  'ms-settings:emailandaccounts',
  'ms-settings:signinoptions',
  'ms-settings:workplace',
  'ms-settings:otherusers',
  'ms-settings:dateandtime',
  'ms-settings:regionlanguage',
  'ms-settings:speech',
  'ms-settings:gaming-gamebar',
  'ms-settings:gaming-gamedvr',
  'ms-settings:gaming-gamemode',
  'ms-settings:easeofaccess',
  'ms-settings:easeofaccess-narrator',
  'ms-settings:easeofaccess-magnifier',
  'ms-settings:easeofaccess-highcontrast',
  'ms-settings:easeofaccess-closedcaptioning',
  'ms-settings:easeofaccess-keyboard',
  'ms-settings:cortana',
  'ms-settings:search',
  'ms-settings:privacy',
  'ms-settings:privacy-microphone',
  'ms-settings:windowsupdate',
  'ms-settings:backup',
  'ms-settings:troubleshoot',
  'ms-settings:recovery',
  'ms-settings:about',
]);

ipcMain.on("run-special-command", (event, command) => {
    if (typeof command !== 'string' || !command.trim() || command.length > 4096) {
      return;
    }

    if (isLinux) {
      if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame ||
          (command.startsWith('ms-settings:') && !MS_SETTINGS_URI_WHITELIST.has(command))) return;
      linux.openTool(command).then(started => {
        if (!started && !event.sender.isDestroyed()) event.sender.send('command-failed', { command: 'open-application' });
      });
      return;
    }

    if (command.startsWith('ms-settings:')) {
      if (MS_SETTINGS_URI_WHITELIST.has(command)) {
        shell.openExternal(command).catch((err) => {
          console.error(`Failed to open URI ${command}:`, err);
          if (!event.sender.isDestroyed()) event.sender.send('command-failed', { command: 'open-application' });
        });
      } else {
        console.warn('[run-special-command] Rejected unrecognized ms-settings: URI:', command);
      }
      return;
    }

    const knownCommands = [
      'control',
      'taskmgr',
      'notepad',
      'calc',
      'mspaint',
      'snippingtool',
      'explorer',
    ];

    const parts = command.trim().split(/\s+/);
    const baseCommand = parts[0].toLowerCase();
    if (baseCommand === 'cmd' || baseCommand === 'powershell') {
      // ShellExecute gives a console tool its own visible console; a detached spawn would start it with none.
      const target = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32',
        baseCommand === 'cmd' ? 'cmd.exe' : 'WindowsPowerShell\\v1.0\\powershell.exe');
      shell.openPath(target).then((error) => {
        if (!error) return;
        console.error(`Failed to execute special command "${command}":`, error);
        if (!event.sender.isDestroyed()) event.sender.send('command-failed', { command: 'open-application' });
      });
      return;
    }
    if (knownCommands.includes(baseCommand)) {
      const args = parts.slice(1).filter((arg) => arg && !/[\0-\x1f\x7f]/.test(arg));
      // Detached with no pipes so GUI tools show normally and do not wait on Cortana.
      const child = spawn(baseCommand, args, {
        windowsHide: false,
        detached: true,
        stdio: 'ignore',
        shell: false,
      });
      child.once('spawn', () => child.unref());
      child.on('error', (error) => {
        console.error(`Failed to execute special command "${command}":`, error);
        if (!event.sender.isDestroyed()) event.sender.send('command-failed', { command: 'open-application' });
      });
      return;
    }

    console.warn('[run-special-command] Rejected unknown command:', command);
  });

  const showDialogOperations = () => ({
  reminderAudio: { properties: ['openFile'], filters: [{ name: localize('Audio Files'), extensions: ['wav', 'mp3', 'ogg', 'm4a', 'aac'] }] },
  application: { properties: ['openFile'], filters: [{ name: localize('Applications'), extensions: isLinux ? ['*'] : ['exe', 'lnk'] }] },
  default: { properties: ['openFile'], filters: [{ name: localize('Files'), extensions: ['*'] }] },
});

ipcMain.handle("show-open-dialog", async (event, operation) => {
    if (!mainWindow) return;

    let options;
    if (typeof operation === 'string' && operation) {
      // New-style operation key validated against the allowlist
      const operations = showDialogOperations();
      options = operations[operation] || operations.default;
    } else if (operation && typeof operation === 'object' && !Array.isArray(operation)) {
      // Legacy object form from the pre-context-isolation renderer.
      // Constrain to safe openFile-only dialogs.
      options = {
        properties: Array.isArray(operation.properties)
          ? operation.properties.filter((p) => p === 'openFile')
          : ['openFile'],
        filters: Array.isArray(operation.filters)
          ? operation.filters.filter(
              (f) => f && typeof f === 'object' && Array.isArray(f.extensions) && f.extensions.length <= 20 &&
                !(isLinux && f.extensions.includes('exe')) // Linux apps have no extension to filter by.
            )
          : [],
      };
    } else {
      options = showDialogOperations().default;
    }

    const result = await dialog.showOpenDialog(mainWindow, options);
    return result;
  });

  ipcMain.handle('set-reminder', (_event, payload) => {
    const validation = validateReminderInput(payload || {});
    if (!validation.success) return validation;
    if (payload.collectionItem === undefined) return createReminder(validation.value);
    return createReminder({ ...validation.value, collectionItem: collectionReference(payload.collectionItem) }, true);
  });

  ipcMain.handle('act-on-alert', (event, payload) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) {
      return { success: false, error: localize('Alert controls are unavailable.') };
    }
    return alerts.act(payload || {});
  });
  ipcMain.on('alert-chime-finished', (event, id) => {
    if (event.sender === mainWindow?.webContents && event.senderFrame === event.sender.mainFrame) alerts.finishChime(id);
  });

  ipcMain.handle('start-timer', (_event,payload)=>timers.start(payload));
  ipcMain.handle('cancel-timer', (_event,id)=>timers.cancel(id));
  ipcMain.handle('get-timers', ()=>timers.list());
  ipcMain.handle('get-active-timer', ()=>timers.list().at(-1)||{id:null,label:'',remaining:0,active:false,endTime:0});
  ipcMain.handle('get-timer-remaining', (_event,id)=>timers.list().find(t=>t.id===id)||{remaining:0,active:false});

  ipcMain.handle(
    "update-reminder",
    (event, { id, reminder, reminderTime, sound, recurrence }) => mutateReminders(async () => {
      const reminderIndex = reminders.findIndex((r) => r.id === id);
      if (reminderIndex === -1) {
        return { success: false, error: localize('Reminder not found.') };
      }

      const validation = validateReminderInput({ reminder, reminderTime, sound, recurrence });
      if (!validation.success) return validation;

      const existingReminder = reminders[reminderIndex];
      const updatedReminder = {
        ...existingReminder,
        text: validation.value.text,
        time: validation.value.time,
        sound: validation.value.sound,
        recurrence: validation.value.recurrence,
        recurrenceClock: existingReminder.recurrence===validation.value.recurrence&&existingReminder.time===validation.value.time
          ? existingReminder.recurrenceClock : validation.value.recurrenceClock,
        timeout: null,
      };
      const next = reminders.map(item => item === existingReminder ? updatedReminder : item);

      try {
        await saveReminders(next);
        clearReminderTimeout(existingReminder);
        reminders = next;
        scheduleReminder(updatedReminder);
      } catch (error) {
        console.error('Failed to update reminder:', error);
        return { success: false, error: localize('The reminder could not be updated.') };
      }

      return {
        success: true,
        reminder: {
          id: updatedReminder.id,
          text: updatedReminder.text,
          time: updatedReminder.time,
          sound: updatedReminder.sound,
          recurrence: updatedReminder.recurrence,
        },
      };
    })
  );

  ipcMain.handle('remove-reminder', (_event, id) => mutateReminders(async () => {
    const index = reminders.findIndex(reminder => reminder.id === id);
    if (index < 0) return { success: false, error: localize('That reminder is no longer in the list.') };
    const removed = reminders[index];
    const next = reminders.filter(item => item !== removed);
    try {
      await saveReminders(next);
      reminders = next;
      clearReminderTimeout(removed);
      return { success: true };
    } catch (error) {
      return { success: false, error: localize('Could not delete this reminder. It is still scheduled. Try again.') };
    }
  }));

  ipcMain.handle("get-reminders", () => {
    return reminders.map(({ id, text, time, sound, recurrence, collectionItem }) => ({ id, text, time, sound, recurrence, collectionItem }));
  });

  ipcMain.handle("get-app-version", () => {
    return APP_VERSION;
  });

  ipcMain.handle("check-for-updates", async () => {
    return updater.check();
  });

  let installing = false;
  ipcMain.handle('install-update', async (event, version) => {
    const asset = updater.installer;
    if (process.platform !== 'win32' || process.arch !== 'x64' || installing || !asset ||
        event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame ||
        version !== updater.status.remoteVersion) return false;
    installing = true;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    app.once('before-quit', cancel);
    try {
      await require('./lib/windows-update').installUpdate(asset, {
        temp: app.getPath('temp'), launch: file => shell.openPath(file), signal: controller.signal,
        current: () => !app.isQuitting && updater.installer?.digest === asset.digest &&
          updater.status.remoteVersion === version && !event.sender.isDestroyed(),
      });
      return true;
    } catch {
      return false;
    } finally {
      installing = false;
      app.off('before-quit', cancel);
    }
  });

  ipcMain.handle('open-update-release', async () => {
    const url = updater.releaseUrl;
    if (!url) return { success: false };
    try {
      if (isLinux) await linux.openReleasePage(url, shell);
      else await shell.openExternal(url);
      return { success: true };
    } catch { return { success: false }; }
  });

  ipcMain.handle('copy-update-release', async () => {
    const url = updater.releaseUrl;
    if (!url) return false;
    try { await clipboard.writeText(url); return true; }
    catch { return false; }
  });

  ipcMain.handle("eva-voice-status", async () => {
    if (process.platform !== 'win32') return { bundled: false, present: false, recordings: false };
    if (!evaPresent(evaRoot)) return { bundled: false, present: false, recordings: false };
    try { await checkEvaModel(); } catch { return { bundled: false, present: true, recordings: false }; }
    try {
      await evaClips([{ id: 3100000119 }, { id: 3100000120 }]);
      return { bundled: true, present: true, recordings: true };
    } catch { return { bundled: true, present: true, recordings: false }; }
  });

  const regionAliases = {
    // US states
    al: "Alabama", ak: "Alaska", az: "Arizona", ar: "Arkansas",
    ca: "California", co: "Colorado", ct: "Connecticut", de: "Delaware",
    fl: "Florida", ga: "Georgia", hi: "Hawaii", id: "Idaho",
    il: "Illinois", in: "Indiana", ia: "Iowa", ks: "Kansas",
    ky: "Kentucky", la: "Louisiana", me: "Maine", md: "Maryland",
    ma: "Massachusetts", mi: "Michigan", mn: "Minnesota", ms: "Mississippi",
    mo: "Missouri", mt: "Montana", ne: "Nebraska", nv: "Nevada",
    nh: "New Hampshire", nj: "New Jersey", nm: "New Mexico",
    ny: "New York", nc: "North Carolina", nd: "North Dakota",
    oh: "Ohio", ok: "Oklahoma", or: "Oregon", pa: "Pennsylvania",
    ri: "Rhode Island", sc: "South Carolina", sd: "South Dakota",
    tn: "Tennessee", tx: "Texas", ut: "Utah", vt: "Vermont",
    va: "Virginia", wa: "Washington", wv: "West Virginia",
    wi: "Wisconsin", wy: "Wyoming",
    // Canadian provinces
    ab: "Alberta", bc: "British Columbia", mb: "Manitoba",
    nb: "New Brunswick", nl: "Newfoundland and Labrador",
    ns: "Nova Scotia", nt: "Northwest Territories", nu: "Nunavut",
    on: "Ontario", pe: "Prince Edward Island", qc: "Quebec",
    sk: "Saskatchewan", yt: "Yukon",
    // Country aliases
    uk: "United Kingdom", usa: "United States of America",
    "us": "United States of America",
  };

  ipcMain.handle("get-time-for-location", async (event, cityInput, format) => {
    try {
      const parts = cityInput
        .trim()
        .replace(/[?!.]+$/, '')
        .split(",")
        .map((s) => s.trim());
      const cityName = parts[0];
      const regionFilters = parts.slice(1).map(region => regionAliases[region.toLowerCase()] || region);

      const matches = cityTimezones.lookupViaCity(cityName);
      if (!matches || matches.length === 0) {
        throw new Error(`Could not find timezone for city: ${cityInput}`);
      }

      let filtered = matches;
      if (regionFilters.length) {
        filtered = matches.filter(
          (m) => regionFilters.every(region => {
            const lowerRegion = region.toLowerCase();
            return !!lowerRegion && (
            (m.province && m.province.toLowerCase().includes(lowerRegion)) ||
            m.country.toLowerCase().includes(lowerRegion));
          })
        );
        if (filtered.length === 0) {
          throw new Error(`Could not find a matching region for city: ${cityInput}`);
        }
      }

      if (filtered.length > 1) {
        return {
          ambiguous: true,
          options: filtered.map((m) => ({
            city: m.city,
            province: m.province || "",
            country: m.country,
            timezone: m.timezone,
            fullQuery: m.province
              ? `${m.city}, ${m.province}, ${m.country}`
              : `${m.city}, ${m.country}`,
          })),
        };
      }

      const match = filtered[0];
      const now = new Date();
      const formattedTime = now.toLocaleTimeString(CortanaI18n.locale() || 'en-US', {
        hour: "numeric",
        minute: "2-digit",
        hour12: format === "24" ? false : format === "12" ? true : undefined,
        timeZone: match.timezone,
      });

      return {
        city: match.city,
        country: match.country,
        timeZone: match.timezone,
        time: formattedTime,
      };
    } catch (error) {
      console.error(`Time lookup failed for "${cityInput}":`, error);
      throw new Error(`Failed to get time for ${cityInput}`);
    }
  });

  ipcMain.handle("get-edge-voices", async () => {
    return [
      { ShortName: "en-US-JennyNeural", FriendlyName: "Jenny (English, US)", Gender: "Female" },
      { ShortName: "en-US-GuyNeural", FriendlyName: "Guy (English, US)", Gender: "Male" },
      { ShortName: "en-US-AriaNeural", FriendlyName: "Aria (English, US)", Gender: "Female" },
      { ShortName: "en-US-AndrewNeural", FriendlyName: "Andrew (English, US)", Gender: "Male" },
      { ShortName: "en-US-EmmaNeural", FriendlyName: "Emma (English, US)", Gender: "Female" },
      { ShortName: "en-US-BrianNeural", FriendlyName: "Brian (English, US)", Gender: "Male" },
      { ShortName: "en-US-ChristopherNeural", FriendlyName: "Christopher (English, US)", Gender: "Male" },
      { ShortName: "en-US-EricNeural", FriendlyName: "Eric (English, US)", Gender: "Male" },
      { ShortName: "en-US-MichelleNeural", FriendlyName: "Michelle (English, US)", Gender: "Female" },
      { ShortName: "en-GB-SoniaNeural", FriendlyName: "Sonia (English, UK)", Gender: "Female" },
      { ShortName: "en-GB-RyanNeural", FriendlyName: "Ryan (English, UK)", Gender: "Male" },
      { ShortName: "en-AU-NatashaNeural", FriendlyName: "Natasha (English, AU)", Gender: "Female" },
      { ShortName: "en-AU-WilliamNeural", FriendlyName: "William (English, AU)", Gender: "Male" },
      { ShortName: "en-IE-ConnorNeural", FriendlyName: "Connor (English, IE)", Gender: "Male" },
      { ShortName: "en-IN-NeerjaNeural", FriendlyName: "Neerja (English, IN)", Gender: "Female" },
      { ShortName: "en-IN-PrabhatNeural", FriendlyName: "Prabhat (English, IN)", Gender: "Male" },
      { ShortName: "es-ES-ElviraNeural", FriendlyName: "Elvira (Spanish, ES)", Gender: "Female" },
      { ShortName: "de-DE-TanjaNeural", FriendlyName: "Tanja (German, DE)", Gender: "Female" },
      { ShortName: "fr-FR-YvetteNeural", FriendlyName: "Yvette (French, FR)", Gender: "Female" },
      { ShortName: "nl-NL-FennaNeural", FriendlyName: "Fenna (Dutch, NL)", Gender: "Female" },
      { ShortName: "pl-PL-ZofiaNeural", FriendlyName: "Zofia (Polish, PL)", Gender: "Female" },
    ];
  });

const VALID_TTS_VOICES = [
  "en-US-JennyNeural",
  "en-US-GuyNeural",
  "en-US-AriaNeural",
  "en-US-AndrewNeural",
  "en-US-EmmaNeural",
  "en-US-BrianNeural",
  "en-US-ChristopherNeural",
  "en-US-EricNeural",
  "en-US-MichelleNeural",
  "en-GB-SoniaNeural",
  "en-GB-RyanNeural",
  "en-AU-NatashaNeural",
  "en-AU-WilliamNeural",
  "en-IE-ConnorNeural",
  "en-IN-NeerjaNeural",
  "en-IN-PrabhatNeural",
  "es-ES-ElviraNeural",
  "de-DE-TanjaNeural",
  "fr-FR-YvetteNeural",
  "nl-NL-FennaNeural",
  "pl-PL-ZofiaNeural",
];

ipcMain.handle('synthesize-windows-tts', async (event, request) => {
  if (isLinux) return { success: false };
  const { text, voice, language, pitch, rate, routed, evaPrompt } = request || {};
  const eva = process.platform === 'win32' && typeof voice === 'string' && typeof language === 'string' &&
    isEva({ name: voice, lang: language });
  const valid = event.sender === mainWindow?.webContents && event.senderFrame === event.sender.mainFrame &&
    (settings.speakerDeviceId || settings.listeningSpeakerDeviceId || routed === true || eva) && typeof text === 'string' && text.trim() && text.length <= MAX_TTS_TEXT_LENGTH &&
    typeof voice === 'string' && voice.length > 0 && voice.length <= 256 &&
    typeof language === 'string' && /^[a-z0-9-]{1,64}$/i.test(language) &&
    [pitch, rate].every(value => Number.isFinite(value) && value >= 0.1 && value <= 2);
  if (!valid) return { success: false };

  windowsSynthesis?.abort();
  const controller = new AbortController();
  windowsSynthesis = controller;
  const filename = path.join(os.tmpdir(), 'cortana-tts-' + crypto.randomUUID() + '.wav');
  const script = evaScript;
  const synthesizeOneShot = (text) => new Promise((resolve, reject) => {
    const child = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, filename],
      { windowsHide: true, timeout: 15000, signal: controller.signal }, error => error ? reject(error) : resolve());
    child.stdin.on('error', () => {}); // The child can close stdin when a reply is cancelled.
    child.stdin.end(JSON.stringify({ text, voice, language, pitch, rate, bundledEva: eva }), 'utf8');
  });
  const synthesizeEvaBuffer = async (slot) => {
    if (evaHost) {
      try {
        return await evaHost.synthesize(slot, pitch, controller.signal);
      } catch (error) {
        if (controller.signal.aborted || error?.name === 'AbortError') throw error;
      }
    }
    await synthesizeOneShot(slot);
    return fs.readFile(filename, { signal: controller.signal });
  };
  try {
    let reply;
    let slotSynthFailed = false;
    if (eva) {
      if (!evaPresent(evaRoot)) return { success: false, evaUnavailable: true };
      try { await checkEvaModel(); } catch { return { success: false, evaUnavailable: true }; }
    }
    if (eva && pitch === 1) {
      try {
        reply = await renderEva(text, evaPrompt, async slot => {
          try {
            return await synthesizeEvaBuffer(slot);
          } catch (error) {
            slotSynthFailed = true;
            throw error;
          }
        }, controller.signal, evaClips);
      } catch (error) {
        // Fall back to the complete text if a clip or segment cannot be rendered,
        // without retrying synthesis twice after a cancellation or engine failure.
        controller.signal.throwIfAborted();
        if (slotSynthFailed) throw error;
      }
    }
    if (reply) {
      await fs.writeFile(filename, reply.wav, { signal: controller.signal });
    } else if (eva) {
      const wav = await synthesizeEvaBuffer(text);
      await fs.writeFile(filename, wav, { signal: controller.signal });
    } else {
      await synthesizeOneShot(text);
    }
    const size = (await fs.stat(filename)).size;
    if (controller.signal.aborted || size <= 44) throw new Error('No speech audio');
    generatedTtsFiles.add(filename);
    return { success: true, filePath: filename, playbackRate: eva ? (reply?.playbackRate || 1) * rate : 1,
      evaMode: eva ? (reply?.mode || 'synthesized') : undefined };
  } catch (_) {
    await fs.unlink(filename).catch(() => {});
    return { success: false };
  } finally {
    if (windowsSynthesis === controller) windowsSynthesis = null;
  }
});

ipcMain.handle("synthesize-edge-tts", async (event, { text, voice, pitch, rate }) => {
    let outFile;
    try {
      // Validate text
      if (typeof text !== 'string' || !text.trim()) {
        return { success: false, error: 'Text must be a non-empty string.' };
      }
      if (text.length > MAX_TTS_TEXT_LENGTH) {
        return { success: false, error: `Text exceeds maximum length of ${MAX_TTS_TEXT_LENGTH} characters.` };
      }

      // Validate voice
      if (typeof voice !== 'string' || !VALID_TTS_VOICES.includes(voice)) {
        return { success: false, error: `Invalid voice. Supported voices: ${VALID_TTS_VOICES.join(', ')}` };
      }

      // Validate pitch
      if (typeof pitch !== 'number' || !Number.isFinite(pitch) || pitch < 0.1 || pitch > 2.0) {
        return { success: false, error: 'Pitch must be between 0.1 and 2.0.' };
      }

      // Validate rate
      if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0.1 || rate > 2.0) {
        return { success: false, error: 'Rate must be between 0.1 and 2.0.' };
      }

      const tempDir = os.tmpdir();
      outFile = path.join(tempDir, `cortana-tts-${crypto.randomUUID()}.mp3`);

      const pitchVal = Math.round((pitch - 1) * 100);
      const pitchStr = pitch !== undefined && pitch !== 1
        ? `${pitchVal > 0 ? '+' : ''}${pitchVal}%`
        : "default";

      const rateVal = Math.round((rate - 1) * 100);
      const rateStr = rate !== undefined && rate !== 1
        ? `${rateVal > 0 ? '+' : ''}${rateVal}%`
        : "default";

      const tts = new EdgeTTS({
        voice: voice,
        lang: voice.split("-").slice(0, 2).join("-"),
        outputFormat: "audio-24khz-96kbitrate-mono-mp3",
        pitch: pitchStr,
        rate: rateStr,
      });
      await tts.ttsPromise(text, outFile);
      if ((await fs.stat(outFile)).size === 0) throw new Error('Edge speech returned no audio.');

      generatedTtsFiles.add(outFile);
      return { success: true, filePath: outFile };
    } catch (error) {
      if (outFile) await fs.unlink(outFile).catch(() => {});
      console.error("Edge TTS synthesis failed:", error);
      logSpeech('edge-tts-failed', errorDetails(error));
      return { success: false, error: error.message };
    }
  });

  const media=createMedia({
    dispose:value=>{if(value&&!isLinux)try{require(app.isPackaged?path.join(__dirname,'.winapp','bindings','lifetime'):'#winapp/bindings/lifetime').releaseProjected(value);}catch(error){console.error('Media resource release failed:',error.message);}},
    getManager:async()=>{
      if(isLinux)return linux.mediaManager();
      const runtime=require('@microsoft/dynwinrt');
      try{runtime.roInitialize(0);}catch(error){if(!/80010106|changed.*mode/i.test(error.message))throw error;runtime.roInitialize(1);}
      const {GlobalSystemMediaTransportControlsSessionManager}=require(app.isPackaged?path.join(__dirname,'.winapp','bindings'):'#winapp/bindings');
      return GlobalSystemMediaTransportControlsSessionManager.requestAsync(AbortSignal.timeout(5000));
    },
    volume:(action,level)=>isLinux?linux.volume(action,level):new Promise(resolve=>{
      const script=app.isPackaged?path.join(process.resourcesPath,'media.ps1'):path.join(__dirname,'media.ps1');
      const args=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-Action',action];
      if(action==='setvolume')args.push('-Level',String(level));
      execFile('powershell.exe',args,{windowsHide:true,timeout:10000,maxBuffer:32768},(error,stdout)=>{
        try{resolve(JSON.parse(stdout));}catch{resolve({success:false,error:localize('Windows could not access the default playback device.')});}
      });
    }),
    legacyFallback: isLinux ? null : (() => {
      const runWmp = action => new Promise(resolve => {
        const script = app.isPackaged ? path.join(process.resourcesPath, 'wmp-legacy.ps1') : path.join(__dirname, 'wmp-legacy.ps1');
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Action', action],
          { windowsHide: true, timeout: 4000, maxBuffer: 65536 }, (_error, stdout) => {
            try { resolve(JSON.parse(String(stdout || '').trim())); } catch { resolve({ hasSession: false }); }
          });
      });
      return {
        nowPlaying: () => runWmp('nowplaying'),
        state: () => runWmp('state'),
        control: action => runWmp(action),
      };
    })(),
    playerName: isLinux ? null : id => {
      const bindings = require(app.isPackaged ? path.join(__dirname, '.winapp', 'bindings') : '#winapp/bindings');
      const { releaseProjected } = require(app.isPackaged ? path.join(__dirname, '.winapp', 'bindings', 'lifetime') : '#winapp/bindings/lifetime');
      let info, display;
      try {
        info = bindings.AppInfo.getFromAppUserModelId(id);
        display = info?.displayInfo;
        return display?.displayName;
      } finally {
        if (display) releaseProjected(display);
        if (info) releaseProjected(info);
      }
    },
    readThumbnail:isLinux?null:async thumbnail=>{
      const bindings=require(app.isPackaged?path.join(__dirname,'.winapp','bindings'):'#winapp/bindings');
      const {DataReader,CryptographicBuffer,IRandomAccessStream,IContentTypeProvider}=bindings;
      const release=value=>{if(value)try{require(app.isPackaged?path.join(__dirname,'.winapp','bindings','lifetime'):'#winapp/bindings/lifetime').releaseProjected(value);}catch{}};
      let stream=null,ras=null,ctp=null,inputStream=null,reader=null;
      try {
        stream=await thumbnail.openReadAsync(AbortSignal.timeout(5000));
        if(!stream)return null;
        const rawStream=stream._obj??stream;
        ras=IRandomAccessStream.from(rawStream);
        const size=Number(ras.size||0);
        if(!Number.isFinite(size)||size<=0||size>2*1024*1024)return null;
        ctp=IContentTypeProvider.from(rawStream);
        inputStream=ras.getInputStreamAt(0n);
        reader=DataReader.createDataReader(inputStream);
        const loaded=Number(await reader.loadAsync(size,AbortSignal.timeout(5000)));
        if(loaded!==size)return null;
        const buffer=reader.readBuffer(size);
        try {
          // Stay in WinRT for conversion. Electron's memory cage forbids external buffers.
          const encoded=CryptographicBuffer.encodeToBase64String(buffer);
          const mime=/^iVBOR/.test(encoded)?'image/png':encoded.startsWith('/9j/')?'image/jpeg':ctp.contentType;
          if(!/^image\/(?:png|jpeg|gif|webp|bmp)$/i.test(mime))return null;
          return 'data:'+mime+';base64,'+encoded;
        } finally { release(buffer); }
      }finally{
        try{reader?.close?.();}catch{}
        release(reader);release(inputStream);release(ctp);release(ras);release(stream);
      }
    },
  });
  const clock = require('./lib/windows-clock').windowsClock(app.isPackaged ? process.resourcesPath : __dirname, execFile);
  ipcMain.handle('create-clock-item', async (event, item) => {
    if (!trustedSender(event)) return 'failed';
    // Clock can take focus while its editor is open. A normal blur would
    // cancel the renderer request before Windows confirms the save.
    pendingClockRequests++;
    try {
      return await clock.create(item);
    } finally {
      pendingClockRequests--;
    }
  });
  ipcMain.handle('dismiss-clock-alert', (event, kind, label) => trustedSender(event) ? clock.dismiss(kind, label) : 'failed');
  ipcMain.handle('get-ringing-clock-timers', event => trustedSender(event) ? clock.ringingTimers() : null);
  ipcMain.handle('media-control',(_event,payload)=>media.control(payload));
  ipcMain.handle('media-state',()=>media.state());
  ipcMain.handle('media-now-playing',()=>media.nowPlaying());

  ipcMain.handle("wikipedia-lookup", async (event, query) => {
    try {
      const ua = `Cortana/${APP_VERSION} (https://github.com/SoftBluey/Cortana-Electron)`;
      const fetchJson = (url) => new Promise((resolve, reject) => {
        const req = https.get(url, { timeout: 8000, headers: { "User-Agent": ua } }, (res) => {
          // Validate HTTP status code - follow only redirects we expect
          if (res.statusCode !== 200 && res.statusCode !== 302) {
            reject(new Error(`HTTP ${res.statusCode}`));
            return;
          }
          let data = "";
          res.setEncoding('utf8');
          res.on("data", (chunk) => (data += chunk));
          res.on("end", () => {
            // Do not follow redirects automatically - let the caller handle
            if (res.statusCode === 302) {
              reject(new Error('Wikipedia redirect received - unexpected response'));
              return;
            }
            try { resolve(JSON.parse(data)); } catch(e) { reject(new Error("Invalid JSON response")); }
          });
        });
        req.on("error", reject);
        req.setTimeout(8000, () => { req.destroy(); reject(new Error("Timeout")); });
      });

      const searchData = await fetchJson(
        `https://${CortanaI18n.current()}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=1&namespace=0&format=json&redirects=resolve`
      );

      const pageTitle = Array.isArray(searchData) && searchData[1] && searchData[1][0];
      if (!pageTitle) return { success: false, error: localize('No Wikipedia article found for "{query}".', { query }) };

      const extractData = await fetchJson(
        `https://${CortanaI18n.current()}.wikipedia.org/w/api.php?action=query&format=json&prop=extracts&exintro=1&explaintext=1&titles=${encodeURIComponent(pageTitle)}&redirects=1`
      );

      if (!extractData || !extractData.query || !extractData.query.pages) {
        return { success: false, error: localize("Could not retrieve article content.") };
      }

      const pages = extractData.query.pages;
      const page = pages[Object.keys(pages)[0]];
      if (!page || !page.extract) return { success: false, error: localize("Could not extract article content.") };

      let extract = page.extract;
      if (extract.length > 600) {
        extract = extract.substring(0, extract.lastIndexOf(" ", 600)) + "...";
      }

      return { success: true, title: page.title, extract, url: `https://${CortanaI18n.current()}.wikipedia.org/wiki/${encodeURIComponent(pageTitle)}` };
    } catch (error) {
      console.error("Wikipedia lookup failed:", error);
      return { success: false, error: localize('Could not load Wikipedia. Check your connection and try again.') };
    }
  });

  ipcMain.handle('get-accounts-status', async () => {
    return accountManager ? accountManager.getPublicStatus() : { encryptionAvailable: false, primary: null, providers: {} };
  });
  ipcMain.handle('connect-account', async (event, payload) => {
    if (!trustedSender(event) || !accountManager) return { success: false, error: localize('Account sign-in is unavailable.') };
    const provider = typeof payload?.provider === 'string' ? payload.provider : '';
    const features = payload?.features && typeof payload.features === 'object' ? payload.features : undefined;
    const result = await accountManager.connect(provider, features);
    if (result.success || result.returnedFromBrowser) {
      try { showWindow({ preserveView: true }); } catch (_) {}
    }
    if (result.success && result.status?.providers?.google?.features?.collectionsBackup) {
      const colSync = await syncCollectionsWithDrive().catch(() => ({ changed: false }));
      if (colSync.changed) {
        return { ...result, status: accountManager.getPublicStatus(), notebook };
      }
      return { ...result, status: accountManager.getPublicStatus() };
    }
    return result;
  });
  ipcMain.handle('cancel-account-connect', event => {
    if (!trustedSender(event)) return { success: false };
    accountManager?.cancelConnect();
    return { success: true };
  });
  ipcMain.handle('disconnect-account', async (event, payload) => {
    if (!trustedSender(event) || !accountManager) return { success: false, error: localize('Could not disconnect account.') };
    const provider = typeof payload?.provider === 'string' ? payload.provider : '';
    clearTimeout(autoSettingsBackupTimer);
    autoSettingsBackupTimer = null;
    await flushPendingCollectionsBackup().catch(() => {});
    return accountManager.disconnect(provider);
  });
  ipcMain.handle('update-account-features', async (event, payload) => {
    if (!trustedSender(event) || !accountManager) return { success: false, error: localize('Could not update account sync options.') };
    const provider = typeof payload?.provider === 'string' ? payload.provider : '';
    const features = payload?.features && typeof payload.features === 'object' ? payload.features : {};
    const prevCollectionsBackup = Boolean(accountManager.getPublicStatus()?.providers?.google?.features?.collectionsBackup);
    const result = await accountManager.updateFeatures(provider, features);
    if (result.success && !prevCollectionsBackup && result.status?.providers?.google?.features?.collectionsBackup) {
      const colSync = await syncCollectionsWithDrive().catch(() => ({ changed: false }));
      return { ...result, status: accountManager.getPublicStatus(), notebook: colSync.changed ? notebook : undefined };
    }
    return result;
  });
  ipcMain.handle('sync-accounts', async (event, payload) => {
    if (!trustedSender(event) || !accountManager) return { success: false, error: localize('Account sync is unavailable.') };
    const provider = typeof payload?.provider === 'string' ? payload.provider : undefined;
    const result = await accountManager.syncNow({
      provider,
      getNotebook: () => notebook,
      saveNotebook: async (candidate) => {
        if (!notebookWritable) return;
        if (!validNotebook(candidate)) return;
        await atomicWriteFile(NOTEBOOK_FILE, JSON.stringify(candidate, null, 2));
        notebook = candidate;
      },
    });
    await flushPendingCollectionsBackup().catch(() => {});
    return { ...result, status: accountManager.getPublicStatus(), notebook: result.localTodosChanged ? notebook : undefined };
  });
  ipcMain.handle('backup-settings-cloud', async (event, payload) => {
    if (!trustedSender(event) || !accountManager) return { success: false, error: localize('Cloud settings backup is unavailable.') };
    const provider = typeof payload?.provider === 'string' ? payload.provider : 'google';
    const google = accountManager.getPublicStatus()?.providers?.google;
    if (!google?.connected) return { success: false, error: localize('Google account is not connected.') };
    if (!google.features?.cloudBackup && !google.features?.collectionsBackup) {
      return { success: false, error: localize('Turn on settings or collections backup first.') };
    }
    let lastResult = { success: true, status: accountManager.getPublicStatus() };
    let backedUpSettings = false;
    let backedUpCollections = false;
    if (google.features?.cloudBackup) {
      const backupPayload = buildCloudBackup(settings, notebook, { appVersion: app.getVersion() });
      lastResult = await accountManager.uploadSettingsBackup(provider, backupPayload);
      if (!lastResult.success) return lastResult;
      backedUpSettings = true;
    }
    if (google.features?.collectionsBackup) {
      clearTimeout(autoCollectionsBackupTimer);
      autoCollectionsBackupTimer = null;
      const colPayload = buildCollectionsBackup(notebook, { appVersion: app.getVersion() });
      lastResult = await accountManager.uploadCollectionsBackup(provider, colPayload);
      if (!lastResult.success) return lastResult;
      backedUpCollections = true;
    }
    return { ...lastResult, backedUpSettings, backedUpCollections };
  });
  ipcMain.handle('restore-settings-cloud', async (event, payload) => {
    if (!trustedSender(event) || !accountManager) return { success: false, error: localize('Cloud settings restore is unavailable.') };
    const provider = typeof payload?.provider === 'string' ? payload.provider : 'google';
    const google = accountManager.getPublicStatus()?.providers?.google;
    if (!google?.connected) return { success: false, error: localize('Google account is not connected.') };
    if (!google.features?.cloudBackup && !google.features?.collectionsBackup) {
      return { success: false, error: localize('Turn on settings or collections backup first.') };
    }

    let restoredSettings = false;
    let restoredCollections = false;
    let restoredAt = null;
    let restoredKeys = [];
    let lastNotFoundError = '';
    let needsLanguageRelaunch = false;

    if (google.features?.cloudBackup) {
      const download = await accountManager.downloadSettingsBackup(provider);
      if (download.success) {
        const sanitized = sanitizeRestoredBackup(download.backup);
        if (!sanitized.valid) return { success: false, error: sanitized.error };
        const saved = await setSettings(sanitized.settingsPatch, { skipRelaunch: true });
        if (!saved.success) return saved;
        needsLanguageRelaunch = Boolean(saved.needsRelaunch);
        restoredSettings = true;
        restoredAt = sanitized.updatedAt || restoredAt;
        restoredKeys = Object.keys(sanitized.settingsPatch);
        if (notebookWritable && Object.keys(sanitized.profilePatch).length > 0) {
          const nextNotebook = {
            ...notebook,
            profile: { ...(notebook.profile || { name: '', home: '', work: '', weatherCity: '' }), ...sanitized.profilePatch },
          };
          if (validNotebook(nextNotebook)) {
            await atomicWriteFile(NOTEBOOK_FILE, JSON.stringify(nextNotebook, null, 2));
            notebook = nextNotebook;
          }
        }
      } else if (download.notFound) {
        lastNotFoundError = download.error;
      } else {
        return download;
      }
    }

    if (google.features?.collectionsBackup) {
      const colDownload = await accountManager.downloadCollectionsBackup(provider);
      if (colDownload.success) {
        const sanitizedCols = sanitizeRestoredCollections(colDownload.backup);
        if (!sanitizedCols.valid) return { success: false, error: sanitizedCols.error };
        if (notebookWritable) {
          const merged = mergeCollections(notebook.collections || [], sanitizedCols.collections);
          const nextNotebook = { ...notebook, collections: merged.collections };
          if (validNotebook(nextNotebook)) {
            await atomicWriteFile(NOTEBOOK_FILE, JSON.stringify(nextNotebook, null, 2));
            notebook = nextNotebook;
            restoredCollections = true;
            restoredAt = sanitizedCols.updatedAt || restoredAt;
          }
        }
      } else if (colDownload.notFound) {
        if (!lastNotFoundError) lastNotFoundError = colDownload.error;
      } else {
        return colDownload;
      }
    }

    if (!restoredSettings && !restoredCollections) {
      return { success: false, notFound: true, error: lastNotFoundError || localize('No backup was found in Google Drive yet.') };
    }
    if (needsLanguageRelaunch) {
      setTimeout(() => { relaunch(); app.quit(); }, 400);
    }
    return {
      success: true,
      restoredAt,
      restoredSettings,
      restoredCollections,
      needsLanguageRelaunch,
      settings,
      notebook,
      restoredKeys,
    };
  });
  ipcMain.handle('get-calendar-events', async (_event, payload) => {
    if (!accountManager) return { success: true, connected: false, events: [], dueTasks: [] };
    const days = Number.isInteger(payload?.days) ? payload.days : 7;
    const refresh = payload?.refresh !== false;
    return accountManager.getCalendarEvents({ days, refresh });
  });

  ipcMain.handle('delete-calendar-event', async (event, payload) => {
    if (!trustedSender(event) || !accountManager) return { success: false, error: localize('Google Calendar is unavailable.') };
    const eventId = typeof payload?.eventId === 'string' ? payload.eventId.trim() : '';
    if (!eventId || eventId.length > 256 || /[\\/]/.test(eventId) || hasControlChars(eventId)) {
      return { success: false, error: localize('Invalid calendar event.') };
    }
    return accountManager.deleteCalendarEvent({ eventId });
  });

  ipcMain.handle("create-calendar-event", async (event, { title, dateTime, localOnly = false }) => {
    try {
      const startDate = new Date(dateTime);
      if (!Number.isFinite(startDate.getTime())) {
        return { success: false, error: localize('Invalid date/time.') };
      }
      if (!localOnly && typeof accountManager !== 'undefined' && accountManager) {
        const cloud = await accountManager.createCalendarEvent({ title, dateTime: startDate.toISOString() });
        if (cloud.handled) {
          return cloud.success
            ? { success: true, provider: cloud.provider, eventId: cloud.eventId }
            : { success: false, error: cloud.error || localize('Could not add that event to Google Calendar. Check your connection and try again.') };
        }
      }
      const endDate = new Date(startDate.getTime() + 60 * 60000);
      const pad = (n) => n.toString().padStart(2, "0");
      const fmt = (d) =>
        `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

      const safeTitle = escapeIcsText(title);

      const ics = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Cortana-Electron//EN",
        "BEGIN:VEVENT",
        `DTSTART:${fmt(startDate)}`,
        `DTEND:${fmt(endDate)}`,
        `SUMMARY:${safeTitle}`,
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n");

      const icsPath = path.join(os.tmpdir(), `cortana-event-${Date.now()}.ics`);
      // Owner-only and never into an existing file: it stays in the shared temp folder until the next start.
      await fs.writeFile(icsPath, ics, { flag: 'wx', mode: 0o600 });
      // Keep the file until the next start: a cold-starting calendar app may read it long after openPath returns.
      const openError = await shell.openPath(icsPath);
      return openError ? { success: false, error: isLinux
        ? localize('Could not open the calendar file. Choose a default calendar app in your system settings and try again.')
        : localize('Could not open the calendar file. Choose a calendar app in Windows and try again.') } : { success: true };
    } catch (error) {
      console.error("Failed to create calendar event:", error);
      return { success: false, error: localize('Could not prepare this calendar event. Try again.') };
    }
  });
}

function createWindow() {
  let initialColor = settings.themeColor || '#0078d7';
  if (!isLinux && settings.useWindowsAccent) {
    try { initialColor = normalizeAccentColor(systemPreferences.getAccentColor()) || initialColor; } catch (_) {}
  }
  const primaryAccount = accountManager?.getPublicStatus()?.primary;
  const presentation = { useSidebarAccent: settings.useSidebarAccent, orbSkin: settings.orbSkin, themeColor: initialColor, useWindowsAccent: settings.useWindowsAccent,
    firstRunComplete: settings.firstRunComplete,
    evaPresent: process.platform === 'win32' && evaPresent(evaRoot),
    isMovable: settings.isMovable, idleGreetingMode: settings.idleGreetingMode,
    specificIdleGreeting: settings.specificIdleGreeting, customIdleGreeting: settings.customIdleGreeting,
    name: notebook.profile?.name || '',
    accountFirstName: primaryAccount?.firstName || '' };
  const winOptions = {
    width: winWidth,
    height: winHeight,
    useContentSize: true,
    icon: iconPath,
    frame: settings.isMovable,
    transparent: !settings.isMovable,
    resizable: settings.isMovable,
    alwaysOnTop: !settings.isMovable,
    focusable: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      backgroundThrottling: true,
      additionalArguments: [
        '--cortana-presentation=' + JSON.stringify(presentation),
        '--cortana-resources=' + path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, 'build'), 'Cortana-1607'),
        ...(!app.isPackaged && process.argv.includes('--bundled-icons') ? ['--cortana-test-bundled-icons'] : []),
      ],
    },
  };

  if (!settings.isMovable) {
    const display = classicDisplay();
    const min = classicDefaultSize({ bounds: display.bounds, workArea: displayWorkArea(display) });
    Object.assign(winOptions, classicPanelBounds(), { minWidth: min.width, minHeight: min.height });
  }

  mainWindow = new BrowserWindow({
    ...winOptions,
  });
  headsetButton?.attachWindow(mainWindow);
  if (settings.isMovable) {
    mainWindow.setMenu(null);
  }

  tray = new Tray(iconPath);
  const contextMenu = Menu.buildFromTemplate([
    { label: localize("Show Cortana"), click: showWindow },
    {
      label: localize("Settings"),
      click: () => {
        if (mainWindow) {
          showWindow();
          if (!mainWindow.isDestroyed()) {
            mainWindow.webContents.send("show-settings-ui");
          }
        }
      },
    },
    { type: "separator" },
    {
      label: localize("Quit"),
      click: () => {
        app.isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setToolTip("Cortana");
  tray.setContextMenu(contextMenu);
  tray.on("click", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.isVisible() ? closeApp() : showWindow();
    }
  });

  const handleBlur = () => {
    recordingAssistantShortcut = false;
    if (isSettingsVisible || settings.isMovable || pendingClockRequests || accountManager?.isConnecting?.()) {
      return;
    }
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    closeApp();
  };

  mainWindow.on("blur", handleBlur);
  mainWindow.on("close", (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      if (!mainWindow.isVisible() && !settings.closeToTray) { app.isQuitting = true; app.quit(); return; }
      closeApp();
    }
  });

  mainWindow.webContents.on('will-navigate', event => event.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const safe = validateExternalUrl(url);
    if (safe) shell.openExternal(safe);
    return { action: 'deny' };
  });
  const resetNativeReveal = () => {
    if (!windowRevealTimer) return;
    clearTimeout(windowRevealTimer);
    windowRevealTimer = null;
    mainWindow.setOpacity(1);
  };
  mainWindow.on('minimize', resetNativeReveal);
  mainWindow.on('hide', () => {
    resetNativeReveal();
    const dismissing = isClosing;
    lastHiddenTime = Date.now();
    clearTimeout(dismissTimer);
    isClosing = false;
    quitAfterDismiss = false;
    isSettingsVisible = false;
    recordingAssistantShortcut = false;
    compactWake = false;
    restoreWakeWindowSize();
    mainWindow.webContents.send('window-visibility', false);
    mainWindow.webContents.send('speech-force-stop');
    if (!dismissing) cancelManualSpeech('window-hidden');
    updateSpeechPause();
  });
  mainWindow.on('show', () => mainWindow.webContents.send('window-visibility', true));
  mainWindow.on('focus', () => mainWindow.webContents.send('window-focus', true));
  mainWindow.on('blur', () => mainWindow.webContents.send('window-focus', false));
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    rendererReadyForAlerts = false;
    recordingAssistantShortcut = false;
    logSpeech('renderer-gone', details);
    windowsSynthesis?.abort();
    speech?.setSpeaking(false).catch(() => {});
    cancelManualSpeech();
  });
  const page = path.join(__dirname, 'index.html');
  const pageUrl = pathToFileURL(page).href;
  const fromCortana = (contents, details) => contents === mainWindow?.webContents &&
    details.isMainFrame && details.requestingUrl === pageUrl;
  const { session } = mainWindow.webContents;
  session.setPermissionCheckHandler((contents, permission, _origin, details) => fromCortana(contents, details) &&
    (permission === 'speaker-selection' || (permission === 'media' && details.mediaType === 'audio')));
  // Only local speaker selection is requested here. Actual microphone capture belongs to WinRT.
  session.setPermissionRequestHandler((contents, permission, callback, details) =>
    callback(fromCortana(contents, details) && permission === 'speaker-selection'));
  mainWindow.webContents.on('did-start-loading', () => { rendererReadyForAlerts = false; });
  mainWindow.loadFile(page);
  mainWindow.webContents.on('did-finish-load', () => {
    if (!isLinux && settings.useWindowsAccent) {
      try {
        const accent = normalizeAccentColor(systemPreferences.getAccentColor());
        if (accent) mainWindow.webContents.send('accent-color-updated', accent);
      } catch (_) {}
    }
  });
  let nativeReady = false, paintReady = false, rendererReady = false, started = false;
  const showWhenReady = () => {
    if (started || !nativeReady || !paintReady) return;
    started = true;
    if (!isSilentStart && !app.isQuitting) showWindow();
  };
  const onRendererReady = (event, phase) => {
    if (event.sender !== mainWindow.webContents) return;
    paintReady = true;
    if (isSilentStart && !mainWindow.isVisible()) event.sender.send('window-visibility', false);
    void showWhenReady();
    if (phase === 'paint') return;
    if (!rendererReady) {
      rendererReady = true;
      setTimeout(() => {
        if (app.isQuitting) return;
        speech.initialize();
        warmEva();
        speech.setWake(settings.heyCortana).catch(error => logSpeech('wake-startup-failed', errorDetails(error)));
        if (activateOnStart) activateAssistant({ startListening: true, toggle: false, source: 'cli-trigger' });
      }, 500);
    }
    rendererReadyForAlerts = true;
    event.sender.send('alert-state', alerts.state());
    event.sender.send('update-status', updater.status);
    for (const [channel, details] of pendingRendererAlerts.splice(0)) sendRendererAlert(channel, details);
  };
  ipcMain.on('renderer-ready', onRendererReady);
  mainWindow.once('closed', () => {
    mainWindow = null;
    clearTimeout(windowRevealTimer);
    windowRevealTimer = null;
    ipcMain.removeListener('renderer-ready', onRendererReady);
  });
  mainWindow.on('ready-to-show', () => { nativeReady = true; showWhenReady(); });
}
