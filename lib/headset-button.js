const { execFile, spawn } = require('node:child_process');

const WM_APPCOMMAND = 0x0319;
const APPCOMMAND_DICTATE_OR_COMMAND_CONTROL_TOGGLE = 43;

const HEADSET_FALLBACK_KEYS = [
  '',
  'MediaStop',
  'MediaPlayPause',
  'MediaNextTrack',
  'MediaPreviousTrack',
  'F13',
  'F14',
  'F15',
  'F16',
];

const VOICE_ASSISTANT_APP_COMMANDS = new Set([
  'media-record',
  'dictate-or-command-control-toggle',
  'voice-command',
]);

const VOICE_ASSISTANT_KEYS = new Set([
  'LaunchAssistant',
  'XF86Assistant',
  'VoiceCommand',
  'AudioVoiceCommand',
  'MediaRecord',
  'BrowserVoiceSearch',
]);

const APPCOMMAND_TO_MEDIA_KEY = new Map([
  [8, 'VolumeMute'],
  [11, 'MediaNextTrack'],
  [12, 'MediaPreviousTrack'],
  [13, 'MediaStop'],
  [14, 'MediaPlayPause'],
  ['volume-mute', 'VolumeMute'],
  ['media-nexttrack', 'MediaNextTrack'],
  ['media-previoustrack', 'MediaPreviousTrack'],
  ['media-stop', 'MediaStop'],
  ['media-play-pause', 'MediaPlayPause'],
]);

const MEDIA_INPUT_KEYS = new Map([
  ['MediaPlayPause', 'MediaPlayPause'],
  ['MediaStop', 'MediaStop'],
  ['MediaNextTrack', 'MediaNextTrack'],
  ['MediaPreviousTrack', 'MediaPreviousTrack'],
  ['VolumeMute', 'VolumeMute'],
  ['AudioVolumeMute', 'VolumeMute'],
]);

function validHeadsetFallbackKey(value) {
  return typeof value === 'string' && HEADSET_FALLBACK_KEYS.includes(value);
}

function appCommandToMediaKey(command) {
  const key = typeof command === 'string' ? command.toLowerCase() : command;
  return APPCOMMAND_TO_MEDIA_KEY.get(key) || '';
}

function inputToMediaKey(input) {
  if (!input || input.type !== 'keyDown' || input.isAutoRepeat || typeof input.key !== 'string') return '';
  return MEDIA_INPUT_KEYS.get(input.key) || '';
}

function parseHfpLine(line) {
  const text = String(line || '').trim();
  if (!text) return null;
  let parsed;
  try { parsed = JSON.parse(text); } catch { return null; }
  if (!parsed || typeof parsed !== 'object') return null;
  if (parsed.type === 'status' && Array.isArray(parsed.devices)) {
    const devices = parsed.devices
      .filter(device => typeof device === 'string' && device.trim())
      .map(device => device.trim())
      .slice(0, 16);
    const result = { type: 'status', devices };
    if (['waiting', 'connected', 'in-use', 'unavailable'].includes(parsed.state)) result.state = parsed.state;
    if (typeof parsed.error === 'string' && parsed.error.trim()) result.error = parsed.error.trim().slice(0, 256);
    return result;
  }
  if (parsed.type === 'trigger' && (parsed.action === 'start' || parsed.action === 'stop')) {
    return {
      type: 'trigger',
      action: parsed.action,
      device: typeof parsed.device === 'string' ? parsed.device.trim() : '',
    };
  }
  return null;
}

function parseWin32AppCommand(lParam) {
  let raw = 0;
  if (Buffer.isBuffer(lParam)) {
    if (lParam.length < 4) return 0;
    raw = lParam.readUInt32LE(0);
  } else if (typeof lParam === 'number' && Number.isFinite(lParam)) {
    raw = lParam >>> 0;
  } else {
    return 0;
  }
  return (raw >>> 16) & 0x0fff;
}

function isVoiceAssistantAppCommand(command) {
  if (command === APPCOMMAND_DICTATE_OR_COMMAND_CONTROL_TOGGLE) return true;
  return typeof command === 'string' && VOICE_ASSISTANT_APP_COMMANDS.has(command.toLowerCase());
}

function isVoiceAssistantInput(input) {
  return Boolean(
    input &&
    input.type === 'keyDown' &&
    !input.isAutoRepeat &&
    typeof input.key === 'string' &&
    VOICE_ASSISTANT_KEYS.has(input.key),
  );
}

function parseActivateArgs(argv) {
  return Array.isArray(argv) && argv.some(arg => arg === '--activate' || arg === '--listen');
}

function parseOfonoVoiceRecognition(chunk, state) {
  state.buffer = (state.buffer || '') + String(chunk || '');
  const lines = state.buffer.split(/\r?\n/);
  state.buffer = lines.pop() || '';
  const events = [];
  for (const line of lines) {
    if (/^\s*(?:signal|method)\b/i.test(line)) {
      state.expectingVoiceRecogValue = false;
      continue;
    }
    if (/string\s+"VoiceRecognition"/.test(line)) {
      state.expectingVoiceRecogValue = true;
      continue;
    }
    if (/string\s+"[^"]+"/.test(line)) {
      state.expectingVoiceRecogValue = false;
      continue;
    }
    if (state.expectingVoiceRecogValue) {
      const match = line.match(/boolean\s+(true|false)\b/);
      if (match) {
        state.expectingVoiceRecogValue = false;
        events.push(match[1] === 'true' ? 'start' : 'stop');
      }
    }
  }
  return events;
}

function defaultCheckOfono() {
  return new Promise(resolve => {
    execFile(
      'dbus-send',
      [
        '--system',
        '--print-reply',
        '--reply-timeout=2000',
        '--dest=org.freedesktop.DBus',
        '/org/freedesktop/DBus',
        'org.freedesktop.DBus.NameHasOwner',
        'string:org.ofono',
      ],
      { timeout: 2500, maxBuffer: 8192 },
      (error, stdout) => resolve(!error && /boolean\s+true\b/.test(String(stdout || ''))),
    );
  });
}

function defaultSpawnMonitor() {
  return spawn(
    'dbus-monitor',
    ['--system', "type='signal',sender='org.ofono',interface='org.ofono.Handsfree',member='PropertyChanged'"],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  );
}

function defaultSpawnWin32HfpMonitor(scriptPath) {
  return spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
    { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
  );
}

function defaultSpawnLinuxHfpMonitor(scriptPath) {
  return spawn(
    'python3',
    ['-u', scriptPath],
    { stdio: ['pipe', 'pipe', 'ignore'] },
  );
}

function createHeadsetButtonController({
  platform = process.platform,
  waylandSession = platform === 'linux' && (process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY)),
  globalShortcut,
  onTrigger,
  onStop = () => {},
  onStatusChange = () => {},
  isRecordingShortcut = () => false,
  onShortcutCaptured = () => {},
  debug = false,
  win32HfpScript = '',
  linuxHfpScript = '',
  spawnWin32HfpMonitor = defaultSpawnWin32HfpMonitor,
  spawnLinuxHfpMonitor = defaultSpawnLinuxHfpMonitor,
  log = () => {},
  checkOfono = defaultCheckOfono,
  spawnMonitor = defaultSpawnMonitor,
  rfcommRestartDelays = [2000, 5000, 15000, 30000],
  debounceMs = 600,
  now = () => Date.now(),
} = {}) {
  let enabled = true;
  let fallbackKey = '';
  let registeredFallback = '';
  let fallbackError = '';
  let ofonoActive = false;
  let ofonoChild = null;
  let ofonoStarting = null;
  let rfcommEnabled = false;
  let rfcommActive = false;
  let rfcommState = '';
  let rfcommError = '';
  let rfcommDevices = [];
  let rfcommChild = null;
  let rfcommRestartTimer = null;
  let rfcommRestartAttempts = 0;
  const stoppingRfcomm = new Set();

  async function waitForRfcommStop(timeoutMs = 5000) {
    if (!stoppingRfcomm.size) return true;
    let timer;
    try {
      return await Promise.race([
        Promise.all(stoppingRfcomm).then(() => true),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  let lastTriggerAt = -Infinity;
  let lastTrigger = null;
  let lastCaptureAt = -Infinity;
  let lastCaptureKey = '';
  let disposed = false;
  const windowCleanups = new Map();

  function status() {
    return {
      enabled,
      fallbackKey,
      fallbackActive: Boolean(registeredFallback),
      fallbackError,
      ofonoActive,
      rfcommEnabled,
      rfcommActive,
      rfcommState,
      rfcommError,
      rfcommDevices: [...rfcommDevices],
      platform,
      waylandSession: Boolean(waylandSession),
      lastTrigger,
    };
  }

  function emitStatus() {
    if (!disposed) onStatusChange(status());
  }

  function captureShortcutMedia(key) {
    if (disposed || !key) return false;
    const timestamp = now();
    if (key === lastCaptureKey && timestamp - lastCaptureAt < 250) return false;
    lastCaptureAt = timestamp;
    lastCaptureKey = key;
    onShortcutCaptured?.(key);
    return true;
  }

  function trigger(source, { toggle = true } = {}) {
    if (disposed || !enabled) return false;
    const timestamp = now();
    if (timestamp - lastTriggerAt < debounceMs) return false;
    lastTriggerAt = timestamp;
    lastTrigger = { source, at: timestamp };
    log('headset-trigger', { source });
    onTrigger?.({ source, toggle });
    return true;
  }

  function clearRfcommRestartTimer() {
    if (rfcommRestartTimer) {
      clearTimeout(rfcommRestartTimer);
      rfcommRestartTimer = null;
    }
  }

  function stopRfcommMonitor() {
    clearRfcommRestartTimer();
    rfcommRestartAttempts = 0;
    const child = rfcommChild;
    rfcommChild = null;
    rfcommActive = false;
    rfcommState = '';
    rfcommError = '';
    rfcommDevices = [];
    if (child) {
      // BlueZ retains the profile until the Python helper releases it or exits.
      if (platform === 'linux') {
        const stopped = new Promise(resolve => child.once('close', resolve));
        stoppingRfcomm.add(stopped);
        stopped.then(() => stoppingRfcomm.delete(stopped));
      }
      try { child.stdin?.end?.(); } catch (_) {}
      try { child.kill(); } catch (_) {}
    }
  }

  function startRfcommMonitor() {
    clearRfcommRestartTimer();
    const scriptPath = platform === 'win32' ? win32HfpScript : platform === 'linux' ? linuxHfpScript : '';
    const spawnFn = platform === 'win32' ? spawnWin32HfpMonitor : platform === 'linux' ? spawnLinuxHfpMonitor : null;
    if (disposed || !spawnFn || !enabled || !rfcommEnabled || !scriptPath || rfcommChild) {
      return false;
    }
    let child;
    try {
      child = spawnFn(scriptPath);
    } catch (error) {
      if (platform === 'linux' && error?.code === 'ENOENT') {
        rfcommState = 'unavailable';
        rfcommError = 'Direct Bluetooth RFCOMM on Linux requires python3.';
        emitStatus();
      }
      return false;
    }
    if (!child || !child.stdout) return false;
    rfcommChild = child;
    rfcommActive = true;
    rfcommState = 'waiting';
    rfcommError = '';
    let buffer = '';
    child.stdout.setEncoding?.('utf8');
    child.stdout.on('data', chunk => {
      if (child !== rfcommChild || !enabled || !rfcommEnabled) return;
      buffer += String(chunk || '');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        const event = parseHfpLine(line);
        if (!event) continue;
        rfcommRestartAttempts = 0;
        if (event.type === 'status') {
          rfcommDevices = event.devices;
          rfcommState = event.state || (event.devices.length ? 'connected' : 'waiting');
          rfcommError = event.error || '';
          emitStatus();
        } else if (event.type === 'trigger') {
          if (event.action === 'start') trigger('bluetooth-hfp-rfcomm', { toggle: true });
          else if (event.action === 'stop' && enabled) onStop('bluetooth-hfp-rfcomm');
        }
      }
    });
    const cleanup = error => {
      if (rfcommChild === child) {
        rfcommChild = null;
        rfcommActive = false;
        rfcommDevices = [];
        if (platform === 'linux' && error?.code === 'ENOENT') {
          rfcommState = 'unavailable';
          rfcommError = 'Direct Bluetooth RFCOMM on Linux requires python3.';
        } else if (rfcommState !== 'unavailable') {
          rfcommState = '';
          rfcommError = '';
        }
        if (!disposed && enabled && rfcommEnabled && rfcommState !== 'unavailable' &&
            Array.isArray(rfcommRestartDelays) && rfcommRestartAttempts < rfcommRestartDelays.length) {
          const delay = rfcommRestartDelays[rfcommRestartAttempts++];
          rfcommState = 'waiting';
          rfcommRestartTimer = setTimeout(() => {
            rfcommRestartTimer = null;
            if (!disposed && enabled && rfcommEnabled && !rfcommChild) startRfcommMonitor();
          }, delay);
          rfcommRestartTimer.unref?.();
        }
        emitStatus();
      }
    };
    child.once('exit', () => cleanup(null));
    child.once('error', error => cleanup(error));
    emitStatus();
    return true;
  }

  function restartRfcomm() {
    if (disposed || !enabled || !rfcommEnabled) return false;
    if (platform !== 'win32' && platform !== 'linux') return false;
    stopRfcommMonitor();
    return startRfcommMonitor();
  }

  function setRfcomm(value) {
    rfcommEnabled = value === true;
    if (platform === 'win32' || platform === 'linux') {
      if (enabled && rfcommEnabled) startRfcommMonitor();
      else stopRfcommMonitor();
    }
    emitStatus();
  }

  function stopOfonoMonitor() {
    const child = ofonoChild;
    ofonoChild = null;
    ofonoActive = false;
    if (child) {
      try { child.kill(); } catch (_) {}
    }
  }

  function startOfonoMonitor() {
    if (disposed || platform !== 'linux' || !enabled || ofonoChild || ofonoStarting) return Promise.resolve(false);
    const task = Promise.resolve().then(() => checkOfono()).then(available => {
      if (disposed || !enabled || !available || ofonoChild) return false;
      let child;
      try { child = spawnMonitor(); } catch (_) { return false; }
      if (!child) return false;
      const cleanup = () => {
        if (ofonoChild === child) {
          ofonoChild = null;
          ofonoActive = false;
          emitStatus();
        }
      };
      child.once('exit', cleanup);
      child.once('error', cleanup);
      if (!child.stdout) {
        try { child.kill?.(); } catch (_) {}
        return false;
      }
      ofonoChild = child;
      ofonoActive = true;
      const parserState = { buffer: '', expectingVoiceRecogValue: false };
      child.stdout.setEncoding?.('utf8');
      child.stdout.on('data', chunk => {
        if (child !== ofonoChild || !enabled) return;
        for (const event of parseOfonoVoiceRecognition(chunk, parserState)) {
          if (event === 'start') trigger('bluetooth-hfp-ofono', { toggle: false });
          else if (event === 'stop' && enabled) onStop('bluetooth-hfp-ofono');
        }
      });
      emitStatus();
      return true;
    }).catch(() => false).finally(() => {
      if (ofonoStarting === task) ofonoStarting = null;
    });
    ofonoStarting = task;
    return task;
  }

  function setEnabled(value) {
    enabled = value === true;
    // A disabled shortcut still swallows the player's media key if registered.
    if (!enabled && registeredFallback) {
      globalShortcut.unregister(registeredFallback);
      registeredFallback = '';
    } else if (enabled && fallbackKey && !registeredFallback) {
      registerFallback(fallbackKey);
    }
    if (platform === 'linux') {
      if (enabled) void startOfonoMonitor();
      else stopOfonoMonitor();
      if (enabled && rfcommEnabled) startRfcommMonitor();
      else stopRfcommMonitor();
    } else if (platform === 'win32') {
      if (enabled && rfcommEnabled) startRfcommMonitor();
      else stopRfcommMonitor();
    }
    emitStatus();
  }

  function registerFallback(key, { conflictWith = '' } = {}) {
    if (!validHeadsetFallbackKey(key)) {
      return { success: false, key: registeredFallback, error: 'Unsupported headset fallback button.' };
    }
    if (key && conflictWith && key.toLowerCase() === conflictWith.toLowerCase()) {
      const error = 'This key is already used as your Assistant keyboard shortcut. Choose a different fallback button.';
      fallbackError = error;
      emitStatus();
      return { success: false, key: registeredFallback, error };
    }
    if (!enabled || key === registeredFallback) {
      fallbackKey = key;
      fallbackError = '';
      emitStatus();
      return { success: true, key };
    }
    if (!key) {
      if (registeredFallback) globalShortcut?.unregister?.(registeredFallback);
      registeredFallback = '';
      fallbackKey = '';
      fallbackError = '';
      emitStatus();
      return { success: true, key: '' };
    }
    const previous = registeredFallback;
    if (previous) globalShortcut?.unregister?.(previous);
    registeredFallback = '';
    const makeHandler = targetKey => () => {
      if (isRecordingShortcut?.()) {
        captureShortcutMedia(targetKey);
        return;
      }
      trigger('headset-fallback', { toggle: true });
    };
    let registered = false;
    try {
      registered = Boolean(globalShortcut?.register?.(key, makeHandler(key)));
    } catch (_) {
      registered = false;
    }
    if (!registered) {
      if (previous) {
        try {
          if (globalShortcut?.register?.(previous, makeHandler(previous))) {
            registeredFallback = previous;
          }
        } catch (_) {}
      }
      const error = platform === 'linux'
        ? 'This headset fallback button could not be registered on this desktop session. Try another key or bind "cortana-electron --listen" in your desktop shortcuts.'
        : 'This headset fallback button is already in use by Windows or another app. Choose another key.';
      fallbackError = error;
      emitStatus();
      return { success: false, key: registeredFallback, error };
    }
    registeredFallback = key;
    fallbackKey = key;
    fallbackError = '';
    emitStatus();
    return { success: true, key };
  }

  function attachWindow(win) {
    if (!win || windowCleanups.has(win)) return () => {};
    const onAppCommand = (_event, cmd) => {
      const mediaKey = appCommandToMediaKey(cmd);
      if (isRecordingShortcut?.()) {
        if (mediaKey) captureShortcutMedia(mediaKey);
        return;
      }
      if (enabled && (isVoiceAssistantAppCommand(cmd) || (fallbackKey && mediaKey === fallbackKey))) {
        trigger(fallbackKey && mediaKey === fallbackKey ? 'headset-fallback' : 'os-app-command', { toggle: true });
      } else if (debug && cmd) log('headset-app-command-unmatched', { source: 'os-app-command', command: String(cmd) });
    };
    const onBeforeInput = (event, input) => {
      const mediaKey = inputToMediaKey(input);
      if (isRecordingShortcut?.()) {
        if (mediaKey) {
          event?.preventDefault?.();
          captureShortcutMedia(mediaKey);
        }
        return;
      }
      if (enabled && isVoiceAssistantInput(input)) {
        event?.preventDefault?.();
        trigger('os-assistant-key', { toggle: true });
      } else if (enabled && fallbackKey && mediaKey === fallbackKey) {
        event?.preventDefault?.();
        trigger('headset-fallback', { toggle: true });
      }
    };
    const wc = win.webContents;
    win.on?.('app-command', onAppCommand);
    wc?.on?.('before-input-event', onBeforeInput);

    let hookedWin32 = false;
    if (platform === 'win32' && typeof win.hookWindowMessage === 'function') {
      try {
        win.hookWindowMessage(WM_APPCOMMAND, (_wParam, lParam) => {
          const cmd = parseWin32AppCommand(lParam);
          if (isRecordingShortcut?.()) {
            const mediaKey = appCommandToMediaKey(cmd);
            if (mediaKey) captureShortcutMedia(mediaKey);
            return;
          }
          if (enabled && isVoiceAssistantAppCommand(cmd)) {
            trigger('win32-app-command', { toggle: true });
          } else if (debug && cmd) {
            log('headset-app-command-unmatched', { source: 'win32-app-command', command: cmd });
          }
        });
        hookedWin32 = true;
      } catch (_) {}
    }

    const cleanup = () => {
      windowCleanups.delete(win);
      const winDestroyed = typeof win.isDestroyed === 'function' && win.isDestroyed();
      if (!winDestroyed) {
        try { win.removeListener?.('app-command', onAppCommand); } catch (_) {}
        try { win.removeListener?.('closed', cleanup); } catch (_) {}
      }
      if (wc && !(typeof wc.isDestroyed === 'function' && wc.isDestroyed())) {
        try { wc.removeListener?.('before-input-event', onBeforeInput); } catch (_) {}
      }
      if (!winDestroyed && hookedWin32 && typeof win.isWindowMessageHooked === 'function') {
        try {
          if (win.isWindowMessageHooked(WM_APPCOMMAND)) win.unhookWindowMessage(WM_APPCOMMAND);
        } catch (_) {}
      }
    };
    win.once?.('closed', cleanup);
    windowCleanups.set(win, cleanup);
    return cleanup;
  }

  function dispose() {
    disposed = true;
    if (registeredFallback) {
      try { globalShortcut?.unregister?.(registeredFallback); } catch (_) {}
      registeredFallback = '';
    }
    stopOfonoMonitor();
    stopRfcommMonitor();
    for (const cleanup of [...windowCleanups.values()]) cleanup();
    windowCleanups.clear();
  }

  return {
    trigger,
    setEnabled,
    setRfcomm,
    restartRfcomm,
    waitForRfcommStop,
    setWin32Rfcomm: setRfcomm,
    registerFallback,
    attachWindow,
    startOfonoMonitor,
    stopOfonoMonitor,
    status,
    dispose,
  };
}

module.exports = {
  WM_APPCOMMAND,
  APPCOMMAND_DICTATE_OR_COMMAND_CONTROL_TOGGLE,
  HEADSET_FALLBACK_KEYS,
  VOICE_ASSISTANT_APP_COMMANDS,
  VOICE_ASSISTANT_KEYS,
  validHeadsetFallbackKey,
  parseWin32AppCommand,
  appCommandToMediaKey,
  inputToMediaKey,
  isVoiceAssistantAppCommand,
  isVoiceAssistantInput,
  parseActivateArgs,
  parseOfonoVoiceRecognition,
  parseHfpLine,
  parseWin32HfpLine: parseHfpLine,
  createHeadsetButtonController,
};
