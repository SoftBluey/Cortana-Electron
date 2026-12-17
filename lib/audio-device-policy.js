(function(){
// Output/camera changes must not bounce the default microphone session.
function inputFingerprint(devices) {
  return devices.filter(device => device.kind === 'audioinput')
    .map(device => `${device.deviceId}:${device.groupId}`).sort().join('|');
}
function validSpeakerId(value) {
  return typeof value === 'string' && (value === '' || /^[0-9a-f]{64}$/.test(value));
}

function speakersFrom(devices) {
  return devices.filter(device => device.kind === 'audiooutput' && device.deviceId && validSpeakerId(device.deviceId));
}

function defaultSpeakerFrom(devices) {
  const entry = Array.isArray(devices)
    ? devices.find(device => device && device.kind === 'audiooutput' && device.deviceId === 'default')
    : null;
  return entry ? { groupId: entry.groupId || '', label: entry.label || '' } : null;
}

function defaultInputFrom(devices) {
  const entry = Array.isArray(devices)
    ? devices.find(device => device && device.kind === 'audioinput' && device.deviceId === 'default')
    : null;
  return entry && (entry.label || entry.groupId)
    ? { groupId: entry.groupId || '', label: entry.label || '' }
    : null;
}

function normalizeDeviceName(label) {
  let name = String(label || '').trim();
  if (!name) return '';
  name = name.replace(/^(?:default|communications)\s*-\s*/i, '').trim();
  const wrapped = name.match(/^(?:headphones|headset(?:\s+microphone)?|speakers|earphones|microphone(?:\s+array)?|mic)\s*\((.+)\)$/i);
  if (wrapped) name = wrapped[1];
  name = name
    .replace(/\((\d+)\)/g, ' $1 ')
    .replace(/\b(?:hands[- ]?free(?:\s+ag\s+audio)?|handsfree|ag\s+audio|a2dp(?:\s+sink)?|hfp|hsp|stereo|headset|headphones|microphone|mic|bluetooth|audio)\b/gi, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return name.length >= 2 ? name : '';
}

function isHandsFreeOutput(label) {
  return /\b(?:hands[- ]?free|handsfree|hfp|hsp|ag audio|headset)\b/i.test(String(label || ''));
}

function parseWasapiEndpointGuid(deviceId) {
  const match = String(deviceId || '').trim().match(/^(?:wasapi:)?\{0\.0\.1\.00000000\}\.(\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\})$/i);
  return match ? match[1] : '';
}

function isBluetoothHandsFreeInput(label, deviceId = '', interfaceType = '') {
  if (interfaceType === 'bluetooth') return true;
  if (interfaceType === 'usb' || interfaceType === 'built-in') return false;
  if (/\bbluez\b|bluez_(?:input|source)/i.test(String(deviceId || ''))) return true;
  return /\b(?:bluetooth|hands[- ]?free|handsfree|hfp|hsp|ag audio|bthhfenum)\b/i.test(String(label || ''));
}

function matchesInputDevice(speaker, input) {
  if (!input) return true;
  const inputLabel = typeof input === 'string' ? input : (input.label || '');
  const inputGroup = typeof input === 'object' && input ? (input.groupId || '') : '';
  if (!inputLabel && !inputGroup) return true;
  if (inputGroup && speaker?.groupId && speaker.groupId === inputGroup) return true;
  const inputBase = normalizeDeviceName(inputLabel);
  if (!inputBase) return true;
  const speakerBase = normalizeDeviceName(speaker?.label);
  return Boolean(speakerBase && speakerBase === inputBase);
}

function resolveSpeakerTarget({
  selectedId = '',
  selectedLabel = '',
  listeningSpeakerId = '',
  listeningSpeakerLabel = '',
  micActive = false,
  defaultDevice = null,
  activeInput = null,
  defaultInput = null,
  devices = null,
} = {}) {
  if (!Array.isArray(devices)) {
    return { sinkId: (micActive && listeningSpeakerId) ? listeningSpeakerId : selectedId, match: 'pending', device: null };
  }

  const effectiveInput = (activeInput && ((typeof activeInput === 'string' && activeInput.trim()) ||
    (typeof activeInput === 'object' && (activeInput.label || activeInput.groupId))))
    ? activeInput
    : defaultInput;

  function findHandsFreeCompanion(groupId, label, excludeId = '') {
    const base = normalizeDeviceName(label);
    return devices.find(device =>
      device.deviceId !== excludeId &&
      isHandsFreeOutput(device.label) &&
      ((groupId && device.groupId === groupId) || (base && normalizeDeviceName(device.label) === base)));
  }

  function maybeHandsFreeCompanion(device, fallbackLabel = '') {
    if (!micActive || !device || isHandsFreeOutput(device.label)) return null;
    if (!matchesInputDevice(device, effectiveInput)) return null;
    return findHandsFreeCompanion(device.groupId, device.label || fallbackLabel, device.deviceId);
  }

  function matchPreference(prefId, prefLabel, allowHandsFreeSwitch) {
    if (!prefId) return null;
    const exact = devices.find(device => device.deviceId === prefId);
    if (exact) {
      if (allowHandsFreeSwitch) {
        const companion = maybeHandsFreeCompanion(exact, prefLabel);
        if (companion) return { sinkId: companion.deviceId, match: 'companion-handsfree', device: companion };
      }
      return { sinkId: exact.deviceId, match: 'exact', device: exact };
    }
    if (prefLabel) {
      const byLabel = devices.find(device => device.label && device.label === prefLabel);
      if (byLabel) {
        if (allowHandsFreeSwitch) {
          const companion = maybeHandsFreeCompanion(byLabel, prefLabel);
          if (companion) return { sinkId: companion.deviceId, match: 'companion-handsfree', device: companion };
        }
        return { sinkId: byLabel.deviceId, match: 'label', device: byLabel };
      }
    }
    const base = normalizeDeviceName(prefLabel);
    if (base) {
      const candidates = devices.filter(device => normalizeDeviceName(device.label) === base);
      if (candidates.length) {
        const preferHandsFree = Boolean(allowHandsFreeSwitch && matchesInputDevice({ label: prefLabel }, effectiveInput));
        const candidate = candidates.find(device => isHandsFreeOutput(device.label) === preferHandsFree) || candidates[0];
        return {
          sinkId: candidate.deviceId,
          match: preferHandsFree && isHandsFreeOutput(candidate.label) ? 'companion-handsfree' : 'companion',
          device: candidate,
        };
      }
    }
    return { sinkId: '', match: 'fallback', device: null };
  }

  if (micActive && listeningSpeakerId) {
    const listening = matchPreference(listeningSpeakerId, listeningSpeakerLabel, false);
    if (listening && listening.sinkId) return { ...listening, match: 'listening-' + listening.match };
  }
  if (!selectedId) {
    if (micActive && defaultDevice && !isHandsFreeOutput(defaultDevice.label) && matchesInputDevice(defaultDevice, effectiveInput)) {
      const companion = findHandsFreeCompanion(defaultDevice.groupId, defaultDevice.label);
      if (companion) return { sinkId: companion.deviceId, match: 'companion-handsfree', device: companion };
    }
    return { sinkId: '', match: 'default', device: null };
  }
  return matchPreference(selectedId, selectedLabel, micActive);
}

function createSpeakerOutput() {
  let selected = '';
  let selectedLabel = '';
  let listening = '';
  let listeningLabel = '';
  let micActive = false;
  let defaultDevice = null;
  let activeInput = '';
  let defaultInput = null;
  let availableDevices = null;
  const active = new Map();
  const pending = new WeakMap();
  const currentResolution = () => resolveSpeakerTarget({
    selectedId: selected,
    selectedLabel,
    listeningSpeakerId: listening,
    listeningSpeakerLabel: listeningLabel,
    micActive,
    defaultDevice,
    activeInput,
    defaultInput,
    devices: availableDevices,
  });
  const target = () => currentResolution().sinkId;

  function route(audio) {
    const next = target();
    const earlier = pending.get(audio);
    if (!earlier && (typeof audio.setSinkId !== 'function' || audio.sinkId === next)) return;
    const change = Promise.resolve(earlier).catch(() => {}).then(async () => {
      const sink = target();
      if (audio.sinkId === sink) return;
      try {
        await audio.setSinkId(sink);
        return;
      } catch (error) {
        // Chromium can abort a switch on an already loaded, paused media player.
        // Reset its player and retry before falling back or starting the cue.
        if (error.name === 'AbortError' && audio.paused && audio.readyState) {
          const position = audio.currentTime;
          audio.load();
          audio.currentTime = position;
          try { await audio.setSinkId(sink); return; }
          catch (retryError) { if (!sink) throw retryError; }
        } else if (!sink) throw error;
        if (audio.sinkId) await audio.setSinkId('');
      }
    });
    pending.set(audio, change);
    const forget = () => { if (pending.get(audio) === change) pending.delete(audio); };
    change.then(forget, forget);
    return change;
  }

  function refreshActive() {
    for (const audio of active.keys()) route(audio)?.catch(() => {});
  }

  function untrack(audio) {
    active.get(audio)?.abort();
    active.delete(audio);
  }

  return {
    get selected() { return selected; },
    get selectedLabel() { return selectedLabel; },
    get listeningSelected() { return listening; },
    get micActive() { return micActive; },
    resolution() { return currentResolution(); },
    select(id, label = '') {
      selected = id || '';
      selectedLabel = typeof label === 'string' ? label : '';
      refreshActive();
    },
    selectListening(id, label = '') {
      listening = id || '';
      listeningLabel = typeof label === 'string' ? label : '';
      refreshActive();
    },
    setMicActive(activeState) {
      const next = activeState === true;
      if (next === micActive) return;
      const before = target();
      micActive = next;
      if (target() !== before) refreshActive();
    },
    setActiveInput(input = '') {
      const next = input && typeof input === 'object'
        ? { groupId: input.groupId || '', label: input.label || '' }
        : (typeof input === 'string' ? input : '');
      const same = typeof next === 'string' && typeof activeInput === 'string'
        ? next === activeInput
        : Boolean(next && activeInput && typeof next === 'object' && typeof activeInput === 'object' &&
            next.groupId === activeInput.groupId && next.label === activeInput.label);
      if (same) return;
      const before = target();
      activeInput = next;
      if (target() !== before) refreshActive();
    },
    updateDevices(devices) {
      const before = target();
      defaultDevice = defaultSpeakerFrom(devices);
      defaultInput = defaultInputFrom(devices);
      availableDevices = speakersFrom(devices);
      if (target() !== before) refreshActive();
    },
    stop(audio) {
      untrack(audio);
      audio.pause();
    },
    async play(audio, { rewind = false, isCurrent = () => true } = {}) {
      untrack(audio);
      const lifecycle = new AbortController();
      active.set(audio, lifecycle);
      try {
        route(audio);
        while (pending.has(audio) && !lifecycle.signal.aborted) await pending.get(audio);
        if (lifecycle.signal.aborted || !isCurrent()) {
          if (active.get(audio) === lifecycle) untrack(audio);
          return false;
        }
        for (const event of ['pause', 'ended', 'error']) {
          audio.addEventListener?.(event, () => {
            if (event !== 'pause' || audio.paused) untrack(audio);
          }, { signal: lifecycle.signal });
        }
        if (rewind) audio.currentTime = 0;
        await audio.play();
        return true;
      } catch (error) {
        if (active.get(audio) === lifecycle) untrack(audio);
        throw error;
      }
    },
  };
}

const policy = {
  inputFingerprint,
  validSpeakerId,
  speakersFrom,
  defaultSpeakerFrom,
  defaultInputFrom,
  normalizeDeviceName,
  isHandsFreeOutput,
  isBluetoothHandsFreeInput,
  parseWasapiEndpointGuid,
  matchesInputDevice,
  resolveSpeakerTarget,
  createSpeakerOutput,
};
if (typeof module === 'object' && module.exports) module.exports = policy;
else globalThis.CortanaAudioDevicePolicy = policy;
})();
