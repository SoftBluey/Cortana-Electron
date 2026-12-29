const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { SpeechController } = require('../lib/speech-controller');
const {
  normalizeDeviceName,
  isHandsFreeOutput,
  isBluetoothHandsFreeInput,
  parseWasapiEndpointGuid,
  resolveSpeakerTarget,
  createSpeakerOutput,
} = require('../lib/audio-device-policy');
const {
  formatShortcut,
  parseShortcut,
  captureShortcut,
} = require('../lib/shortcuts');
const {
  bluetoothProfiles,
  restoreBluetoothStereo,
  bluezCardNameFromInput,
  parseBluezCardProfile,
  waitForBluetoothCaptureReady,
} = require('../lib/linux');
const {
  WM_APPCOMMAND,
  APPCOMMAND_DICTATE_OR_COMMAND_CONTROL_TOGGLE,
  validHeadsetFallbackKey,
  parseWin32AppCommand,
  appCommandToMediaKey,
  inputToMediaKey,
  isVoiceAssistantAppCommand,
  isVoiceAssistantInput,
  parseActivateArgs,
  parseOfonoVoiceRecognition,
  parseWin32HfpLine,
  createHeadsetButtonController,
} = require('../lib/headset-button');

test('normalizeDeviceName and isHandsFreeOutput match Bluetooth headset companion endpoints', () => {
  assert.equal(normalizeDeviceName('Headphones (Device A Stereo)'), 'device a');
  assert.equal(normalizeDeviceName('Headset (Device A Hands-Free AG Audio)'), 'device a');
  assert.equal(normalizeDeviceName('Device B (A2DP Sink)'), 'device b');
  assert.equal(normalizeDeviceName('Device B (Hands-Free)'), 'device b');
  assert.equal(normalizeDeviceName('Device (2) Stereo'), 'device 2');
  assert.equal(normalizeDeviceName('Device (2) Hands-Free AG Audio'), 'device 2');
  assert.equal(normalizeDeviceName('Headset Microphone (Device A Hands-Free AG Audio)'), 'device a');
  assert.equal(normalizeDeviceName('Microphone (Device C Hands-Free)'), 'device c');
  assert.equal(normalizeDeviceName('Headphones (Device A) (Bluetooth)'), 'device a');
  assert.equal(normalizeDeviceName('Microphone (USB Input)'), 'usb input');
  assert.equal(isBluetoothHandsFreeInput('Headset (Device A Hands-Free)'), true);
  assert.equal(isBluetoothHandsFreeInput('Headset (Device A) (Bluetooth)'), true);
  assert.equal(isBluetoothHandsFreeInput('Headset Microphone (Wired USB)'), false);
  assert.equal(isBluetoothHandsFreeInput('Microphone (USB Input)'), false);
  assert.equal(isBluetoothHandsFreeInput('Headset (Device A)', '', 'bluetooth'), true);
  assert.equal(isBluetoothHandsFreeInput('Headset (Device A)', '', 'usb'), false);
  assert.equal(isBluetoothHandsFreeInput('Headset (Device A)', '', 'built-in'), false);
  assert.equal(isBluetoothHandsFreeInput('Device A', 'bluez_input.00_11_22_33_44_55.headset-head-unit', ''), true);
  assert.equal(
    parseWasapiEndpointGuid('wasapi:{0.0.1.00000000}.{11111111-2222-3333-4444-555555555555}'),
    '{11111111-2222-3333-4444-555555555555}',
  );
  assert.equal(parseWasapiEndpointGuid('wasapi:{0.0.1.00000000}.not-a-guid'), '');
  assert.equal(parseWasapiEndpointGuid('bluez_input.00_11_22_33_44_55'), '');
  assert.equal(isHandsFreeOutput('Headphones (Device A Stereo)'), false);
  assert.equal(isHandsFreeOutput('Headset (Device A Hands-Free AG Audio)'), true);
  assert.equal(isHandsFreeOutput('Device B (HFP)'), true);
});

test('createSpeakerOutput switches to hands-free companion while mic is active and restores stereo output', async () => {
  const stereoId = '1'.repeat(64);
  const handsFreeId = '2'.repeat(64);
  const devices = [
    { kind: 'audiooutput', deviceId: stereoId, groupId: 'bt-1', label: 'Headphones (Device A Stereo)' },
    { kind: 'audiooutput', deviceId: handsFreeId, groupId: 'bt-1', label: 'Headset (Device A Hands-Free AG Audio)' },
  ];
  const output = createSpeakerOutput();
  const audio = new EventTarget();
  audio.sinkId = '';
  audio.setSinkId = async sink => { audio.sinkId = sink; };
  audio.play = async () => {};
  output.updateDevices(devices);
  output.select(stereoId, 'Headphones (Device A Stereo)');
  await output.play(audio);
  assert.equal(audio.sinkId, stereoId);

  output.setMicActive(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(audio.sinkId, handsFreeId);
  assert.equal(output.resolution().match, 'companion-handsfree');

  output.setMicActive(false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(audio.sinkId, stereoId);
  assert.equal(output.resolution().match, 'exact');
});

test('resolveSpeakerTarget honors explicit listening speaker and recovers rotated deviceId by label', () => {
  const oldStereoId = 'a'.repeat(64);
  const newStereoId = 'b'.repeat(64);
  const listeningId = 'c'.repeat(64);
  const devices = [
    { kind: 'audiooutput', deviceId: newStereoId, groupId: 'bt-2', label: 'Device (2) Stereo' },
    { kind: 'audiooutput', deviceId: listeningId, groupId: 'bt-2', label: 'Device (2) Hands-Free AG Audio' },
  ];
  const idle = resolveSpeakerTarget({
    selectedId: oldStereoId,
    selectedLabel: 'Device (2) Stereo',
    listeningSpeakerId: listeningId,
    listeningSpeakerLabel: 'Device (2) Hands-Free AG Audio',
    micActive: false,
    devices,
  });
  assert.equal(idle.sinkId, newStereoId);
  assert.equal(idle.match, 'label');

  const listening = resolveSpeakerTarget({
    selectedId: oldStereoId,
    selectedLabel: 'Device (2) Stereo',
    listeningSpeakerId: listeningId,
    listeningSpeakerLabel: 'Device (2) Hands-Free AG Audio',
    micActive: true,
    devices,
  });
  assert.equal(listening.sinkId, listeningId);
  assert.equal(listening.match, 'listening-exact');
});

test('shortcuts capture and round-trip standalone media and headset keys', () => {
  for (const key of ['MediaPlayPause', 'MediaStop', 'MediaNextTrack', 'MediaPreviousTrack']) {
    assert.equal(captureShortcut({ key }), key);
    assert.equal(parseShortcut(formatShortcut(key)), key);
  }
  assert.equal(captureShortcut({ key: 'AudioVolumeMute' }), 'VolumeMute');
  assert.equal(parseShortcut(formatShortcut('VolumeMute')), 'VolumeMute');
});

test('headset-button parses Win32 WM_APPCOMMAND, assistant keys, CLI args, and oFono HFP signals', () => {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE((APPCOMMAND_DICTATE_OR_COMMAND_CONTROL_TOGGLE << 16) | 0x0001, 0);
  assert.equal(parseWin32AppCommand(buf), APPCOMMAND_DICTATE_OR_COMMAND_CONTROL_TOGGLE);
  assert.equal(isVoiceAssistantAppCommand(parseWin32AppCommand(buf)), true);
  assert.equal(isVoiceAssistantAppCommand('media-record'), true);
  assert.equal(isVoiceAssistantAppCommand('media-play-pause'), false);

  assert.equal(isVoiceAssistantInput({ type: 'keyDown', key: 'LaunchAssistant', isAutoRepeat: false }), true);
  assert.equal(isVoiceAssistantInput({ type: 'keyDown', key: 'LaunchAssistant', isAutoRepeat: true }), false);
  assert.equal(isVoiceAssistantInput({ type: 'keyDown', key: 'a', isAutoRepeat: false }), false);

  assert.equal(parseActivateArgs(['cortana', '--listen']), true);
  assert.equal(parseActivateArgs(['cortana', '--activate']), true);
  assert.equal(parseActivateArgs(['cortana', '--hidden']), false);

  const state = { buffer: '', expectingVoiceRecogValue: false };
  const chunk = [
    'signal time=1.0 sender=:1.2 -> destination=(null destination) serial=10 path=/hfp; interface=org.ofono.Handsfree; member=PropertyChanged',
    '   string "VoiceRecognition"',
    '   variant       boolean true',
    'signal time=2.0 sender=:1.2 -> destination=(null destination) serial=11 path=/hfp; interface=org.ofono.Handsfree; member=PropertyChanged',
    '   string "VoiceRecognition"',
    '   variant       boolean false',
  ].join('\n') + '\n';
  assert.deepEqual(parseOfonoVoiceRecognition(chunk, state), ['start', 'stop']);
});

test('createHeadsetButtonController debounces triggers, prevents hotkey conflicts, and skips idle oFono spawn', async () => {
  let clock = 1000;
  const triggers = [];
  const registered = new Map();
  let spawned = 0;
  const controller = createHeadsetButtonController({
    platform: 'linux',
    globalShortcut: {
      register(key, fn) { registered.set(key, fn); return true; },
      unregister(key) { registered.delete(key); },
    },
    onTrigger: payload => triggers.push(payload),
    checkOfono: async () => false,
    spawnMonitor: () => { spawned++; return new EventEmitter(); },
    debounceMs: 600,
    now: () => clock,
  });

  assert.equal(validHeadsetFallbackKey('MediaStop'), true);
  assert.equal(validHeadsetFallbackKey('Control+C'), false);

  const conflict = controller.registerFallback('MediaStop', { conflictWith: 'MediaStop' });
  assert.equal(conflict.success, false);

  const ok = controller.registerFallback('MediaStop', { conflictWith: 'Control+Shift+C' });
  assert.equal(ok.success, true);
  assert.equal(registered.has('MediaStop'), true);

  registered.get('MediaStop')();
  clock += 200;
  registered.get('MediaStop')();
  assert.equal(triggers.length, 1);

  clock += 700;
  registered.get('MediaStop')();
  assert.equal(triggers.length, 2);

  controller.setEnabled(false);
  assert.equal(registered.has('MediaStop'), false);
  assert.equal(controller.status().fallbackKey, 'MediaStop');
  assert.equal(controller.status().fallbackActive, false);
  controller.setEnabled(true);
  assert.equal(registered.has('MediaStop'), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(spawned, 0);
  assert.equal(WM_APPCOMMAND, 0x0319);

  controller.dispose();
  assert.equal(registered.size, 0);
});

test('attachWindow cleans up safely when BrowserWindow is destroyed before closed and on dispose', () => {
  const controller = createHeadsetButtonController({ platform: 'win32' });

  const makeMockWindow = () => {
    let destroyed = false;
    const wc = new EventEmitter();
    wc.isDestroyed = () => destroyed;
    const win = new EventEmitter();
    win.isDestroyed = () => destroyed;
    Object.defineProperty(win, 'webContents', {
      get() {
        if (destroyed) throw new TypeError('Object has been destroyed');
        return wc;
      },
    });
    win.hookWindowMessage = () => {};
    win.isWindowMessageHooked = () => {
      if (destroyed) throw new TypeError('Object has been destroyed');
      return true;
    };
    win.unhookWindowMessage = () => {
      if (destroyed) throw new TypeError('Object has been destroyed');
    };
    return {
      win,
      wc,
      destroy() {
        destroyed = true;
        win.emit('closed');
      },
    };
  };

  const closedWin = makeMockWindow();
  controller.attachWindow(closedWin.win);
  assert.equal(closedWin.wc.listenerCount('before-input-event'), 1);
  assert.doesNotThrow(() => closedWin.destroy());

  const liveWin = makeMockWindow();
  controller.attachWindow(liveWin.win);
  assert.equal(liveWin.win.listenerCount('app-command'), 1);
  assert.equal(liveWin.wc.listenerCount('before-input-event'), 1);
  assert.doesNotThrow(() => controller.dispose());
  assert.equal(liveWin.win.listenerCount('app-command'), 0);
  assert.equal(liveWin.wc.listenerCount('before-input-event'), 0);
  assert.doesNotThrow(() => liveWin.destroy());
});

test('Windows default Bluetooth speaker auto-switches to hands-free companion and handles Chromium labels', async () => {
  const stereoId = '3'.repeat(64);
  const handsFreeId = '4'.repeat(64);
  const wiredId = '5'.repeat(64);
  const nestedStereoId = '6'.repeat(64);
  const nestedHandsFreeId = '7'.repeat(64);
  const devices = [
    { kind: 'audiooutput', deviceId: 'default', groupId: 'bt-c', label: 'Default - Headphones (Device C) (Bluetooth)' },
    { kind: 'audiooutput', deviceId: stereoId, groupId: 'bt-c', label: 'Headphones (Device C) (Bluetooth)' },
    { kind: 'audiooutput', deviceId: handsFreeId, groupId: 'bt-c', label: 'Headset (Device C Hands-Free) (Bluetooth)' },
    { kind: 'audiooutput', deviceId: wiredId, groupId: 'wired', label: 'Speakers (High Definition Audio Device)' },
    { kind: 'audiooutput', deviceId: nestedStereoId, groupId: 'bt-2', label: 'Headphones (Device (2)) (Bluetooth)' },
    { kind: 'audiooutput', deviceId: nestedHandsFreeId, groupId: 'bt-2', label: 'Headset (Device (2) Hands-Free) (Bluetooth)' },
    { kind: 'audiooutput', deviceId: '8'.repeat(64), groupId: 'bt-3', label: "Headphones (Test's Device) (Bluetooth)" },
    { kind: 'audiooutput', deviceId: '9'.repeat(64), groupId: 'bt-3', label: "Headset (Test's Device Hands-Free) (Bluetooth)" },
  ];
  assert.equal(normalizeDeviceName('Headphones (Device (2)) (Bluetooth)'), 'device 2');
  assert.equal(normalizeDeviceName('Headset (Device (2) Hands-Free) (Bluetooth)'), 'device 2');
  assert.equal(normalizeDeviceName("Headphones (Test's Device) (Bluetooth)"), "test's device");
  assert.equal(normalizeDeviceName("Headset (Test's Device Hands-Free) (Bluetooth)"), "test's device");

  const output = createSpeakerOutput();
  const audio = new EventTarget();
  audio.sinkId = '';
  audio.setSinkId = async sink => { audio.sinkId = sink; };
  audio.play = async () => {};
  output.updateDevices(devices);
  await output.play(audio);
  assert.equal(audio.sinkId, '');

  output.setMicActive(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(audio.sinkId, handsFreeId);
  assert.equal(output.resolution().match, 'companion-handsfree');

  output.setMicActive(false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(audio.sinkId, '');
  assert.equal(output.resolution().match, 'default');

  // Non-Bluetooth default speaker does not auto-switch.
  output.updateDevices([
    { kind: 'audiooutput', deviceId: 'default', groupId: 'wired', label: 'Default - Speakers (High Definition Audio Device)' },
    ...devices.slice(1),
  ]);
  output.setMicActive(true);
  assert.equal(output.resolution().sinkId, '');
  assert.equal(output.resolution().match, 'default');
  output.setMicActive(false);

  // Nested-parenthesis Chromium labels pair correctly.
  output.select(nestedStereoId, 'Headphones (Device (2)) (Bluetooth)');
  output.setMicActive(true);
  assert.equal(output.resolution().sinkId, nestedHandsFreeId);
  assert.equal(output.resolution().match, 'companion-handsfree');
});

test('headset-button captures media keys while recording shortcut and logs unmatched commands only in debug', () => {
  let clock = 1000;
  let recording = true;
  const captured = [];
  const triggers = [];
  const logs = [];
  const registered = new Map();
  const hooks = new Map();
  const wc = new EventEmitter();
  const win = new EventEmitter();
  win.webContents = wc;
  win.hookWindowMessage = (msg, fn) => hooks.set(msg, fn);
  win.isWindowMessageHooked = msg => hooks.has(msg);
  win.unhookWindowMessage = msg => hooks.delete(msg);

  const controller = createHeadsetButtonController({
    platform: 'win32',
    globalShortcut: {
      register(key, fn) { registered.set(key, fn); return true; },
      unregister(key) { registered.delete(key); },
    },
    onTrigger: payload => triggers.push(payload),
    isRecordingShortcut: () => recording,
    onShortcutCaptured: key => captured.push(key),
    debug: true,
    log: (stage, details) => logs.push({ stage, details }),
    now: () => clock,
  });
  controller.attachWindow(win);

  assert.equal(appCommandToMediaKey(14), 'MediaPlayPause');
  assert.equal(appCommandToMediaKey('media-stop'), 'MediaStop');
  assert.equal(inputToMediaKey({ type: 'keyDown', key: 'MediaNextTrack', isAutoRepeat: false }), 'MediaNextTrack');

  // Registered fallback key forwards to shortcut recorder instead of triggering while recording.
  controller.registerFallback('MediaPlayPause', { conflictWith: '' });
  registered.get('MediaPlayPause')();
  assert.deepEqual(captured, ['MediaPlayPause']);
  assert.equal(triggers.length, 0);

  // Deduplicates identical media key within 250ms, then allows next media key.
  const appCmdBuf = Buffer.alloc(4);
  appCmdBuf.writeUInt32LE((14 << 16) | 0x0001, 0);
  hooks.get(WM_APPCOMMAND)(null, appCmdBuf);
  assert.deepEqual(captured, ['MediaPlayPause']);

  clock += 300;
  win.emit('app-command', {}, 'media-stop');
  let prevented = false;
  wc.emit('before-input-event', { preventDefault() { prevented = true; } }, { type: 'keyDown', key: 'MediaNextTrack', isAutoRepeat: false });
  assert.equal(prevented, true);
  assert.deepEqual(captured, ['MediaPlayPause', 'MediaStop', 'MediaNextTrack']);

  // Outside recording: unmatched app-command is logged in debug mode.
  recording = false;
  hooks.get(WM_APPCOMMAND)(null, appCmdBuf);
  assert.equal(triggers.length, 0);
  assert.equal(logs.some(entry => entry.stage === 'headset-app-command-unmatched' && entry.details.command === 14), true);

  controller.dispose();
});

test('headset-button manages Windows RFCOMM HFP monitor lifecycle and parses AT+BVRA JSON events', () => {
  assert.deepEqual(parseWin32HfpLine('{"type":"status","devices":["Device (2)"]}'), { type: 'status', devices: ['Device (2)'] });
  assert.deepEqual(parseWin32HfpLine('{"type":"trigger","action":"start","device":"Device A"}'), { type: 'trigger', action: 'start', device: 'Device A' });
  assert.equal(parseWin32HfpLine('not json'), null);

  const triggers = [];
  const stops = [];
  const statuses = [];
  let child = null;
  let endedStdin = false;
  let killed = false;

  const controller = createHeadsetButtonController({
    platform: 'win32',
    onTrigger: payload => triggers.push(payload),
    onStop: reason => stops.push(reason),
    onStatusChange: status => statuses.push(status),
    win32HfpScript: 'C:\\fake\\hfp-rfcomm.ps1',
    spawnWin32HfpMonitor: () => {
      endedStdin = false;
      killed = false;
      child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stdout.setEncoding = () => {};
      child.stdin = { end() { endedStdin = true; } };
      child.kill = () => { killed = true; child.emit('exit'); };
      return child;
    },
    debounceMs: 0,
  });

  controller.setWin32Rfcomm(true);
  assert.ok(child);
  assert.equal(controller.status().rfcommActive, true);

  child.stdout.emit('data', '{"type":"status","devices":["Device (2)"]}\n{"type":"trigger","action":"start","device":"Device (2)"}\n');
  assert.deepEqual(controller.status().rfcommDevices, ['Device (2)']);
  assert.deepEqual(triggers, [{ source: 'bluetooth-hfp-rfcomm', toggle: true }]);

  child.stdout.emit('data', '{"type":"trigger","action":"stop","device":"Device (2)"}\n');
  assert.deepEqual(stops, ['bluetooth-hfp-rfcomm']);

  controller.setWin32Rfcomm(false);
  assert.equal(endedStdin, true);
  assert.equal(killed, true);
  assert.equal(controller.status().rfcommActive, false);
  assert.deepEqual(controller.status().rfcommDevices, []);

  controller.setWin32Rfcomm(true);
  assert.equal(controller.status().rfcommActive, true);
  controller.setEnabled(false);
  assert.equal(controller.status().rfcommActive, false);
  controller.dispose();
  assert.ok(statuses.length > 0);
});

test('createSpeakerOutput switches Stereo only when active mic is on the same headset and honors rotated IDs', () => {
  const oldStereoId = '3'.repeat(64);
  const newStereoId = '4'.repeat(64);
  const handsFreeId = '5'.repeat(64);
  const devices = [
    { kind: 'audiooutput', deviceId: 'default', groupId: 'bt-1', label: 'Default - Headphones (Device A Stereo)' },
    { kind: 'audiooutput', deviceId: newStereoId, groupId: 'bt-1', label: 'Headphones (Device A Stereo)' },
    { kind: 'audiooutput', deviceId: handsFreeId, groupId: 'bt-1', label: 'Headset (Device A Hands-Free AG Audio)' },
    { kind: 'audioinput', deviceId: 'default', groupId: 'usb-mic', label: 'Default - Microphone (USB Input)' },
  ];

  const output = createSpeakerOutput();
  output.updateDevices(devices);

  // Separate USB desk mic + System Default speaker: stays on default Stereo.
  output.setMicActive(true);
  assert.equal(output.resolution().sinkId, '');
  assert.equal(output.resolution().match, 'default');

  // Switching active input to the headset mic routes System Default Stereo -> Hands-Free.
  output.setActiveInput('Headset Microphone (Device A Hands-Free AG Audio)');
  assert.equal(output.resolution().sinkId, handsFreeId);
  assert.equal(output.resolution().match, 'companion-handsfree');

  // Explicit listening speaker still overrides even when using a separate desk mic.
  output.setActiveInput('Microphone (USB Input)');
  output.selectListening(handsFreeId, 'Headset (Device A Hands-Free AG Audio)');
  assert.equal(output.resolution().sinkId, handsFreeId);
  assert.equal(output.resolution().match, 'listening-exact');

  // Rotated primary speaker ID matched by label also switches to Hands-Free when headset mic is active.
  output.selectListening('', '');
  output.select(oldStereoId, 'Headphones (Device A Stereo)');
  assert.equal(output.resolution().sinkId, newStereoId);
  assert.equal(output.resolution().match, 'label');
  output.setActiveInput('Headset Microphone (Device A Hands-Free AG Audio)');
  assert.equal(output.resolution().sinkId, handsFreeId);
  assert.equal(output.resolution().match, 'companion-handsfree');
});

test('SpeechController emits onCaptureChange only after capture teardown and tracks wake handoff', async () => {
  const captureEvents = [];
  let releaseClose;
  let mode = 'manual';
  const controller = new SpeechController({
    getEngine: () => 'sherpa-onnx',
    log: () => {},
    send: () => {},
    onCaptureChange: state => captureEvents.push(state),
    createLocalCapture: () => {
      if (mode === 'manual') {
        return {
          async recognize({ onReady }) {
            onReady({ inputLabel: 'Headset Microphone (Device A Hands-Free AG Audio)', sampleRate: 16000, channels: 1 });
            return 'hello';
          },
          close() {
            return new Promise(resolve => { releaseClose = resolve; });
          },
        };
      }
      let triggerWake;
      let finishListen;
      return {
        async listen({ onReady, onWake }) {
          onReady({ inputLabel: 'Headset Microphone (Device A Hands-Free AG Audio)', sampleRate: 16000, channels: 1 });
          triggerWake = onWake;
          return await new Promise(resolve => { finishListen = resolve; });
        },
        triggerWake() { triggerWake(); },
        close() {
          finishListen?.('hey cortana test');
          return Promise.resolve();
        },
      };
    },
  });

  const manual = controller.startManual();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(captureEvents.at(-1).active, true);
  assert.equal(captureEvents.at(-1).kind, 'manual');
  assert.equal(captureEvents.at(-1).inputLabel, 'Headset Microphone (Device A Hands-Free AG Audio)');
  assert.equal(controller.capabilities().captureActive, true);
  releaseClose();
  await manual;
  assert.equal(captureEvents.at(-1).active, false);
  assert.equal(controller.capabilities().captureActive, false);

  mode = 'wake';
  captureEvents.length = 0;
  await controller.setWake(true);
  await new Promise(resolve => setTimeout(resolve, 450));
  assert.equal(captureEvents.some(e => e.active && e.kind === 'wake'), true);
  controller.active.localCapture.triggerWake();
  assert.equal(captureEvents.at(-1).kind, 'manual');
  await controller.setSpeaking(true);
  assert.equal(captureEvents.at(-1).active, false);
  await controller.shutdown();
});

test('SpeechController holds Bluetooth HFP mic during TTS without decoding and releases on tts-end or new manual capture', async () => {
  let activeInput = 'Headset (Device A Hands-Free)';
  let holdStarted = 0;
  let holdClosed = 0;
  let releaseHoldClose = null;
  let recognizeCalls = 0;
  const controller = new SpeechController({
    getEngine: () => 'sherpa-onnx',
    log: () => {},
    send: () => {},
    createLocalCapture: () => {
      let mode = '';
      let finishHold = null;
      return {
        async recognize({ onReady }) {
          mode = 'recognize';
          recognizeCalls++;
          onReady({ inputLabel: activeInput, sampleRate: 16000, channels: 1 });
          return 'what time is it';
        },
        async hold({ onReady }) {
          mode = 'hold';
          holdStarted++;
          onReady({ inputLabel: activeInput, sampleRate: 16000, channels: 1 });
          await new Promise(resolve => { finishHold = resolve; });
        },
        async close() {
          if (mode === 'hold') {
            finishHold?.();
            if (releaseHoldClose) await releaseHoldClose;
            holdClosed++;
          }
        },
      };
    },
  });

  // Bluetooth headset: query-submit stop between recognition and tts-begin must preserve HFP hold.
  await controller.startManual();
  await controller.stop(true, 'query-submit');
  await controller.setSpeaking(true);
  assert.equal(holdStarted, 1);
  assert.equal(holdClosed, 0);
  await controller.setSpeaking(false);
  assert.equal(holdClosed, 1);

  // Non-Bluetooth wired USB headset / desk mic: setSpeaking(true) does NOT start HFP hold.
  activeInput = 'Headset Microphone (Wired USB)';
  await controller.startManual();
  await controller.setSpeaking(true);
  assert.equal(holdStarted, 1);
  await controller.setSpeaking(false);

  activeInput = 'Microphone (USB Input)';
  await controller.startManual();
  await controller.setSpeaking(true);
  assert.equal(holdStarted, 1);
  await controller.setSpeaking(false);

  // Starting a new manual capture while HFP hold is active awaits hold release first.
  activeInput = 'Headset (Device A Hands-Free)';
  await controller.startManual();
  await controller.setSpeaking(true);
  assert.equal(holdStarted, 2);
  let resolveSlowClose;
  releaseHoldClose = new Promise(resolve => { resolveSlowClose = resolve; });
  const beforeCalls = recognizeCalls;
  const nextManual = controller.startManual();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(recognizeCalls, beforeCalls);
  resolveSlowClose();
  await nextManual;
  assert.equal(holdClosed, 2);
  assert.equal(recognizeCalls, beforeCalls + 1);
  await controller.shutdown();
});

test('SpeechController uses async hardware isBluetoothInput check when device label omits Bluetooth/Hands-Free', async () => {
  const btId = 'wasapi:{0.0.1.00000000}.{11111111-2222-3333-4444-555555555555}';
  const usbId = 'wasapi:{0.0.1.00000000}.{66666666-7777-8888-9999-aaaaaaaaaaaa}';
  let active = { inputLabel: 'Headset (Device A)', inputDeviceId: btId, inputInterfaceType: 'unknown' };
  let holdStarted = 0;

  const controller = new SpeechController({
    getEngine: () => 'sherpa-onnx',
    log: () => {},
    send: () => {},
    isBluetoothInput: async ({ inputDeviceId }) => inputDeviceId === btId,
    createLocalCapture: () => ({
      async recognize({ onReady }) {
        onReady({ ...active, sampleRate: 16000, channels: 1 });
        return 'what is the weather';
      },
      async hold({ onReady }) {
        holdStarted++;
        onReady({ ...active, sampleRate: 16000, channels: 1 });
      },
      async close() {},
    }),
  });

  await controller.startManual();
  await controller.setSpeaking(true);
  assert.equal(holdStarted, 1);
  await controller.setSpeaking(false);

  active = { inputLabel: 'Headset (Wired USB)', inputDeviceId: usbId, inputInterfaceType: 'usb' };
  await controller.startManual();
  await controller.setSpeaking(true);
  assert.equal(holdStarted, 1);
  await controller.setSpeaking(false);
  await controller.shutdown();
});

test('isBluetoothHandsFreeInput matches PulseAudio and PipeWire bluez device IDs', () => {
  assert.equal(isBluetoothHandsFreeInput('Device A', 'pulseaudio:bluez_input.00:11:22:33:44:55', 'unknown'), true);
  assert.equal(isBluetoothHandsFreeInput('Device A', 'pulseaudio:bluez_source.00_11_22_33_44_55.headset_head_unit', 'unknown'), true);
  assert.equal(isBluetoothHandsFreeInput('USB Microphone', 'pulseaudio:alsa_input.usb-device.mono-fallback', 'unknown'), false);
});

test('SpeechController enforces holdWindowMs boundary and reports hasActiveBluetoothHold', async () => {
  let holdStarted = 0;
  let finishHold = null;
  const controller = new SpeechController({
    getEngine: () => 'sherpa-onnx',
    holdWindowMs: 40,
    log: () => {},
    send: () => {},
    createLocalCapture: () => ({
      async recognize({ onReady }) {
        onReady({ inputLabel: 'Device A', inputDeviceId: 'pulseaudio:bluez_input.00:11:22:33:44:55', sampleRate: 48000, channels: 1 });
        return 'what time is it';
      },
      async hold({ onReady }) {
        holdStarted++;
        onReady({ inputLabel: 'Device A', sampleRate: 48000, channels: 1 });
        await new Promise(resolve => { finishHold = resolve; });
      },
      async close() { finishHold?.(); },
    }),
  });

  // Within holdWindowMs: starts hold and reports active hold state.
  await controller.startManual();
  assert.equal(controller.hasActiveBluetoothHold(), false);
  await controller.setSpeaking(true);
  assert.equal(holdStarted, 1);
  assert.equal(controller.hasActiveBluetoothHold(), true);
  assert.equal(controller.capabilities().holdActive, true);
  await controller.setSpeaking(false);
  assert.equal(controller.hasActiveBluetoothHold(), false);
  assert.equal(controller.capabilities().holdActive, false);

  // Past holdWindowMs (e.g. WirePlumber already restored A2DP): skips hold.
  await controller.startManual();
  await new Promise(resolve => setTimeout(resolve, 60));
  await controller.setSpeaking(true);
  assert.equal(holdStarted, 1);
  assert.equal(controller.hasActiveBluetoothHold(), false);
  await controller.setSpeaking(false);
  await controller.shutdown();
});

test('parseOfonoVoiceRecognition resets on interleaved properties and cleans up spawnMonitor errors', async () => {
  const state = { buffer: '', expectingVoiceRecogValue: false };
  const chunk1 = [
    'signal time=1.0 path=/hfp; interface=org.ofono.Handsfree; member=PropertyChanged',
    '   string "VoiceRecognition"',
    '   string "Features"',
    '   variant       array [ string "echo-canceling-and-noise-reduction" ]',
    'signal time=1.1 path=/hfp; interface=org.ofono.Handsfree; member=PropertyChanged',
    '   string "VoiceRecognition"',
    '   variant       boole',
  ].join('\n');
  assert.deepEqual(parseOfonoVoiceRecognition(chunk1, state), []);
  assert.deepEqual(parseOfonoVoiceRecognition('an true\n', state), ['start']);

  let spawnedChild = null;
  const controller = createHeadsetButtonController({
    platform: 'linux',
    checkOfono: async () => true,
    spawnMonitor: () => {
      spawnedChild = new EventEmitter();
      spawnedChild.stdout = new EventEmitter();
      spawnedChild.stdout.setEncoding = () => {};
      spawnedChild.kill = () => {};
      return spawnedChild;
    },
  });
  const started = await controller.startOfonoMonitor();
  assert.equal(started, true);
  assert.equal(controller.status().ofonoActive, true);
  spawnedChild.emit('error', new Error('dbus-monitor exited'));
  assert.equal(controller.status().ofonoActive, false);
  controller.dispose();
});

test('headset-button manages Linux RFCOMM HFP monitor lifecycle, in-use status, and missing python3', async () => {
  const triggers = [];
  const stops = [];
  let child = null;
  let throwEnoent = false;

  const controller = createHeadsetButtonController({
    platform: 'linux',
    onTrigger: payload => triggers.push(payload),
    onStop: reason => stops.push(reason),
    checkOfono: async () => false,
    linuxHfpScript: '/fake/hfp-rfcomm-linux.py',
    spawnLinuxHfpMonitor: () => {
      if (throwEnoent) {
        const err = new Error('spawn python3 ENOENT');
        err.code = 'ENOENT';
        throw err;
      }
      child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stdout.setEncoding = () => {};
      child.stdin = { end() {} };
      child.kill = () => { child.emit('exit'); };
      return child;
    },
    debounceMs: 0,
  });

  controller.setRfcomm(true);
  assert.ok(child);
  assert.equal(controller.status().rfcommActive, true);
  assert.equal(controller.status().rfcommState, 'waiting');

  child.stdout.emit('data', '{"type":"status","devices":[],"state":"in-use"}\n');
  assert.equal(controller.status().rfcommState, 'in-use');

  child.stdout.emit('data', '{"type":"status","devices":["Device A"],"state":"connected"}\n');
  assert.equal(controller.status().rfcommState, 'connected');
  assert.deepEqual(controller.status().rfcommDevices, ['Device A']);

  child.stdout.emit('data', '{"type":"trigger","action":"start","device":"Device A"}\n');
  assert.deepEqual(triggers, [{ source: 'bluetooth-hfp-rfcomm', toggle: true }]);
  child.stdout.emit('data', '{"type":"trigger","action":"stop","device":"Device A"}\n');
  assert.deepEqual(stops, ['bluetooth-hfp-rfcomm']);

  controller.setRfcomm(false);
  assert.equal(controller.status().rfcommEnabled, false);
  assert.equal(await controller.waitForRfcommStop(1), false);
  const stopped = controller.waitForRfcommStop();
  child.emit('close');
  assert.equal(await stopped, true);
  assert.equal(await controller.waitForRfcommStop(), true);
  assert.equal(controller.status().rfcommActive, false);
  assert.equal(controller.status().rfcommState, '');

  throwEnoent = true;
  controller.setRfcomm(true);
  assert.equal(controller.status().rfcommActive, false);
  assert.equal(controller.status().rfcommState, 'unavailable');
  assert.match(controller.status().rfcommError, /python3/i);
  controller.dispose();
});

test('linux waitForBluetoothCaptureReady waits for A2DP to HFP transition, skips when already HFP, and honors abort', async () => {
  assert.equal(bluezCardNameFromInput('pulseaudio:bluez_input.00:11:22:33:44:55'), 'bluez_card.00_11_22_33_44_55');
  assert.equal(bluezCardNameFromInput('pulseaudio:bluez_source.00_11_22_33_44_55.headset_head_unit'), 'bluez_card.00_11_22_33_44_55');
  assert.equal(bluezCardNameFromInput('pulseaudio:alsa_input.usb-device'), '');

  const cardHfp = [
    'Card #10',
    '\tName: bluez_card.00_11_22_33_44_55',
    '\tProfiles:',
    '\t\ta2dp-sink: High Fidelity Playback',
    '\t\theadset-head-unit: Headset Head Unit',
    '\tActive Profile: headset-head-unit',
  ].join('\n');
  assert.deepEqual(parseBluezCardProfile(cardHfp, 'bluez_card.00_11_22_33_44_55'), {
    activeProfile: 'headset-head-unit',
    hasHeadsetProfile: true,
  });

  // Already in HFP: returns immediately without waiting.
  let waits = 0;
  const immediate = await waitForBluetoothCaptureReady({
    inputDeviceId: 'pulseaudio:bluez_input.00:11:22:33:44:55',
    run: async () => cardHfp,
    wait: async () => { waits++; },
  });
  assert.equal(immediate.switched, false);
  assert.equal(waits, 0);

  // Transitions from a2dp-sink -> headset-head-unit on poll 2, then settles.
  let calls = 0;
  const waitLog = [];
  const cardA2dp = cardHfp.replace('Active Profile: headset-head-unit', 'Active Profile: a2dp-sink');
  const transitioned = await waitForBluetoothCaptureReady({
    inputDeviceId: 'pulseaudio:bluez_input.00:11:22:33:44:55',
    pollMs: 50,
    settleMs: 120,
    run: async () => (++calls < 3 ? cardA2dp : cardHfp),
    wait: async ms => { waitLog.push(ms); },
  });
  assert.equal(transitioned.switched, true);
  assert.deepEqual(waitLog, [50, 50, 120]);

  // Aborting stops polling cleanly.
  const ac = new AbortController();
  ac.abort();
  const aborted = await waitForBluetoothCaptureReady({
    inputDeviceId: 'pulseaudio:bluez_input.00:11:22:33:44:55',
    signal: ac.signal,
    run: async () => cardA2dp,
  });
  assert.equal(aborted.switched, false);
});

test('SpeechController delays speech-ready until waitForInputReady resolves and suppresses cancelled ready', async () => {
  const sent = [];
  let releaseReady;
  const controller = new SpeechController({
    getEngine: () => 'sherpa-onnx',
    log: () => {},
    send: (channel, data) => sent.push({ channel, data }),
    waitForInputReady: () => new Promise(resolve => { releaseReady = resolve; }),
    createLocalCapture: () => {
      let finish;
      return {
        async recognize({ onReady }) {
          onReady({ inputLabel: 'Device A', inputDeviceId: 'pulseaudio:bluez_input.00:11:22:33:44:55', sampleRate: 48000, channels: 1 });
          return await new Promise(resolve => { finish = resolve; });
        },
        close() { finish?.(''); return Promise.resolve(); },
      };
    },
  });

  const p1 = controller.startManual();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.some(e => e.channel === 'speech-ready'), false);
  releaseReady();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.some(e => e.channel === 'speech-ready'), true);
  await controller.stop(false, 'done');
  await p1;

  sent.length = 0;
  const p2 = controller.startManual();
  await new Promise(resolve => setImmediate(resolve));
  await controller.stop(false, 'cancelled-before-ready');
  releaseReady();
  await new Promise(resolve => setImmediate(resolve));
  await p2;
  assert.equal(sent.some(e => e.channel === 'speech-ready'), false);
  await controller.shutdown();
});

test('headset-button exposes waylandSession and triggers fallback key when window is focused', () => {
  const triggers = [];
  const wc = new EventEmitter();
  const win = new EventEmitter();
  win.webContents = wc;
  const controller = createHeadsetButtonController({
    platform: 'linux',
    waylandSession: true,
    globalShortcut: { register: () => true, unregister: () => {} },
    checkOfono: async () => false,
    onTrigger: payload => triggers.push(payload),
    debounceMs: 0,
  });
  controller.attachWindow(win);
  assert.equal(controller.status().waylandSession, true);

  controller.registerFallback('MediaPreviousTrack', { conflictWith: '' });
  let prevented = false;
  wc.emit('before-input-event', { preventDefault() { prevented = true; } }, { type: 'keyDown', key: 'MediaPreviousTrack', isAutoRepeat: false });
  assert.equal(prevented, true);
  win.emit('app-command', {}, 'media-previoustrack');
  assert.deepEqual(triggers, [
    { source: 'headset-fallback', toggle: true },
    { source: 'headset-fallback', toggle: true },
  ]);
  controller.dispose();
});

test('Linux Undo recovers only a previously available stereo transport on an HFP-only card', async () => {
  const card = { name: 'bluez_card.00_11_22_33_44_55', profiles: { 'a2dp-sink-aac': { available: true } } };
  const other = { name: 'bluez_card.11_22_33_44_55_66', profiles: { 'headset-head-unit': {} } };
  let cards = [card, other];
  const calls = [];
  const run = async (tool, args) => {
    if (tool === 'pactl') return JSON.stringify(cards);
    calls.push([tool, ...args]);
  };
  const before = await bluetoothProfiles(run);
  const wait = async () => {};
  assert.equal(await restoreBluetoothStereo(before, run, wait), true);
  cards = [other];
  assert.equal(await restoreBluetoothStereo(before, run, wait), false);
  assert.deepEqual(calls, []);
  cards.push({ ...card, profiles: { 'headset-head-unit': {}, 'a2dp-sink': { available: false } } });
  let polls = 0;
  assert.equal(await restoreBluetoothStereo(before, run, async () => {
    if (++polls === 6) cards = [other, card];
  }), true);
  assert.deepEqual(calls, [['bluetoothctl', 'connect', '00:11:22:33:44:55', '0000110b-0000-1000-8000-00805f9b34fb']]);
});

test('Linux Undo handles unavailable profile tools without reporting stereo recovery', async () => {
  const unavailable = async () => { throw new Error('ENOENT'); };
  const before = await bluetoothProfiles(unavailable);
  assert.equal(await restoreBluetoothStereo(before, unavailable, async () => {}), null);
});

test('headset-button retries RFCOMM monitor with backoff after unexpected exit and supports restartRfcomm', async () => {
  const spawned = [];
  const makeChild = () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stdout.setEncoding = () => {};
    child.stdin = { end() {} };
    child.killed = false;
    child.kill = () => { child.killed = true; };
    spawned.push(child);
    return child;
  };
  const controller = createHeadsetButtonController({
    platform: 'win32',
    win32HfpScript: 'hfp-rfcomm.ps1',
    spawnWin32HfpMonitor: makeChild,
    rfcommRestartDelays: [15, 25],
    debounceMs: 0,
  });
  controller.setRfcomm(true);
  assert.equal(spawned.length, 1);
  assert.equal(controller.status().rfcommActive, true);

  // Unexpected exit schedules an automatic restart and keeps state waiting.
  spawned[0].emit('exit', 1);
  assert.equal(controller.status().rfcommActive, false);
  assert.equal(controller.status().rfcommState, 'waiting');

  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(spawned.length, 2);
  assert.equal(controller.status().rfcommActive, true);

  // Valid status resets backoff attempts.
  spawned[1].stdout.emit('data', '{"type":"status","devices":["Headset A"]}\n');
  assert.deepEqual(controller.status().rfcommDevices, ['Headset A']);
  assert.equal(controller.status().rfcommState, 'connected');

  // Explicit restart replaces the running child cleanly.
  assert.equal(controller.restartRfcomm(), true);
  assert.equal(spawned[1].killed, true);
  assert.equal(spawned.length, 3);

  // Exhausting retry budget stops retrying without hanging.
  spawned[2].emit('exit', 1);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(spawned.length, 4);
  spawned[3].emit('exit', 1);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(spawned.length, 5);
  spawned[4].emit('exit', 1);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(spawned.length, 5);
  assert.equal(controller.status().rfcommActive, false);

  controller.dispose();
});
