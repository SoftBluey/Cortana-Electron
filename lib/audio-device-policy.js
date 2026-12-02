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

function createSpeakerOutput() {
  let selected = '';
  let available = null;
  const active = new Map();
  const pending = new WeakMap();
  const target = () => !available || available.has(selected) ? selected : '';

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
    select(id) {
      selected = id;
      refreshActive();
    },
    updateDevices(devices) {
      const before = target();
      available = new Set(speakersFrom(devices).map(device => device.deviceId));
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

const policy = { inputFingerprint, validSpeakerId, speakersFrom, createSpeakerOutput };
if (typeof module === 'object' && module.exports) module.exports = policy;
else globalThis.CortanaAudioDevicePolicy = policy;
})();
