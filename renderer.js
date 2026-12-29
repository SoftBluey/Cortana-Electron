window.onerror = (msg, src, line, col, err) => {
    console.error('[renderer] Uncaught:', msg, src, line, err && err.stack);
};

const { localize, plural } = CortanaI18n;

let searchBar, searchIcon, searchPanel, micBtn;
let animationContainer, gifDisplay, resultsDisplay, contentWrapper;
let webLinkContainer, webLink, webIcon;
let appContainer;
let finishSpeakingTimeout = null;
let editingReminderId = null, reminderCollectionItem;
let editingReminderSound = null;
let selectedPanelIndex = -1;
let allPanelItems = [];

let reminderContainer, reminderTextInput, reminderTimeInput, reminderSoundInput, reminderSaveBtn, reminderCancelBtn, reminderSoundBrowseBtn;

let settingsContainer, settingsBtn, settingsBackBtn, voiceSelect, startupToggle, startupWarning, voiceWarning, searchEngineSelect, themeColorPicker, movableToggle, pitchSlider, rateSlider, resetVoiceBtn, resetReminderSoundBtn, resetThemeBtn, resetAllBtn, reminderSoundSettingInput, reminderSoundBrowseSettingBtn, reminderSoundResetSettingBtn;
let evaVoiceContainer, evaVoiceStatus, previewEvaVoiceBtn;
let evaVoiceAvailable = true;
let ttsEngineSelect, edgeVoiceSelect, edgeVoiceContainer;
let timeFormatSelect;
let weatherUnitsSelect;
let idleGreetingModeSelect, specificGreetingContainer, specificGreetingSelect, customGreetingContainer, customGreetingInput;
let customActionFormContainer, customActionFormTitle, customActionTriggerInput, customActionAliasesInput, customActionMatchMode, customActionEnabledToggle, customActionTriggerHint, customActionConditionType, customActionConditionFields, customActionConditionValue, customActionConditionDay, customActionElseSpeak, customActionSaveBtn, customActionCancelBtn, customActionsList, customActionsSearchInput, addCustomActionBtn, actionSequenceList, actionSequenceWarning;
let aiToggle, openaiApiKeyInput, openaiApiKeyContainer;
let aiModelInput, aiApiUrlInput, aiSystemPromptInput, aiPresetSelect, aiCustomFields, aiModelItem, aiApiUrlItem;
let useAccentToggle;
let heyCortanaToggle;
let speechDeviceEl, speechStatusEl, speechLastEventEl, speechErrorLogEl;
const speechDiagnostics = { status: 'Idle', lastEvent: 'None', errors: [] };

let _stopSpeechFromOutside = null;

let availableVoices = [];
let customActions = [];
let currentVoice = null;
let editingActionIndex = null;
let preferredVoiceName = "Microsoft Zira";
let listeningSounds = true;
let currentSearchEngine = "bing";
let isMovableMode = false;
let themeColor = "#0078d7";
let useWindowsAccent = false;
let pitch = 1;
let rate = 1;
let ttsEngine = "edge";
let edgeVoice = "en-US-JennyNeural";
let edgeVoices = [];
let timeFormat = "auto";
let weatherUnits = 'metric';
let searchResultsActive = false;
let aiEnabled = false;
let aiSystemPrompt = '';
let aiModel = '';
let aiApiUrl = '';
let idleGreetingMode = 'random';
let specificIdleGreeting = "What's on your mind?";
let customIdleGreeting = '';
let reminderSound = "notify.wav";
let useWindowsClock = true;
let useListeningLetters = false;
let useEverythingSearch = false;
let heyCortanaEnabled = false;
let everythingPort = 80;
let blurCleanupTimer = null;
let suppressThemeInput = false;

let activeTimerId = null;
let timerCountdownInterval = null;
let timerEndTime = null;
let timerDuration = null;
let activeTimerLabel = null;
let timerPanelInterval = null;

const appRoot = window.cortana.assetRoot;

const cortanaIcon = path.join(appRoot, 'cortana.png');
const searchIconPng = path.join(appRoot, 'search.png');
const closeIconPng = path.join(appRoot, 'Close.png');
const bingPng = path.join(appRoot, 'bing.png');
const documentPng = path.join(appRoot, 'document.png');
function createCue(filename) {
    const audio = new Audio();
    audio.preload = 'none';
    audio.src = window.cortana.fileUrl(path.join(appRoot, filename));
    return audio;
}

const requestSound = createCue('request.wav');
const onSound = createCue('on.wav');
const offSound = createCue('off.wav');
const errorSound = createCue('error.wav');
const drumrollSound = createCue('drumroll.mp3');
const speakerOutput = CortanaAudioDevicePolicy.createSpeakerOutput();

function playCue(audio, { rewind = true, isCurrent } = {}) {
    void speakerOutput.play(audio, { rewind, isCurrent }).catch(() => {});
}

function playListeningSound(sound) {
    if (!listeningSounds) return;
    playCue(sound);
}

let isBusy = false;
let micBtnBusy = false;
let lastQuery = '';
let anim = null;
let notebookAnim = null, collectionAnim = null;
let firstRun = null;
let firstRunNeeded = false, additionalTour = false;
let windowVisible = !document.hidden;
let windowFocused = true;
let visualsActive = true;
function refreshVisualActivity() {
    const visible = windowVisible && windowFocused && !document.hidden;
    const notebookVisible = visible && document.getElementById('notebook-sidebar')?.classList.contains('visible');
    visualsActive = visible && !firstRun?.visible && !settingsContainer?.classList.contains('visible') && !notebookVisible;
    const collectionsVisible = notebookVisible && !document.getElementById('notebook-collections')?.hidden &&
        !document.getElementById('collection-overview')?.hidden;
    for (const [renderer, active] of [
        [anim?.renderer, visualsActive],
        [notebookAnim?.renderer, notebookVisible && !document.getElementById('notebook-intro')?.hidden],
        [collectionAnim?.renderer, collectionsVisible],
    ]) {
        if (!renderer) continue;
        renderer.active = active;
        if (!active) { clearTimeout(renderer.timer); renderer.timer = null; renderer._nextFrameAt = null; }
        else if (renderer.running && !renderer.timer) renderer._tick();
    }
    firstRun?.setActivity(visible);
}
ipcRenderer.on('window-visibility', (_event, visible) => { windowVisible = visible; refreshVisualActivity(); });
ipcRenderer.on('window-focus', (_event, focused) => { windowFocused = focused; refreshVisualActivity(); });
document.addEventListener('visibilitychange', refreshVisualActivity);

// ===================== ANIMATION STATE MACHINE =====================
const AnimationState = Object.freeze({
  IDLE: 'idle',
  ENTRANCE: 'entrance',
  RESUME: 'resume',
  TRANSITION_TO_IDLE: 'transition_to_idle',
  LISTENING_BEGIN: 'listening_begin',
  LISTENING: 'listening',
  LISTENING_END: 'listening_end',
  SPEAKING_BEGIN: 'speaking_begin',
  SPEAKING: 'speaking',
  SPEAKING_END: 'speaking_end',
  THINKING: 'thinking',
  WORKING: 'working',
  AUDIO: 'audio',
  ERROR: 'error',
  HOP: 'hop',
  BOW: 'bow',
  STATIC: 'static',
});

const ANIMATION_FILES = {
  [AnimationState.ENTRANCE]: 'circle_entrance.gif',
  [AnimationState.RESUME]: 'cortana_resume.gif',
  [AnimationState.TRANSITION_TO_IDLE]: 'circle_transition_idle.gif',
  [AnimationState.LISTENING_BEGIN]: 'circle_begin_listen.gif',
  [AnimationState.LISTENING]: 'circle_listening.gif',
  [AnimationState.LISTENING_END]: 'circle_listen_end.gif',
  [AnimationState.SPEAKING_BEGIN]: 'circle_begin_speaking.gif',
  [AnimationState.SPEAKING]: 'circle_speaking.gif',
  [AnimationState.SPEAKING_END]: 'circle_speaking_end.gif',
  [AnimationState.THINKING]: 'circle_spin.gif',
  [AnimationState.ERROR]: 'circle_error.gif',
  [AnimationState.HOP]: 'circle_hop.gif',
  [AnimationState.BOW]: 'circle_bow.gif',
  [AnimationState.STATIC]: 'circle_static.gif',
  idle_start: 'circle_idle_start.gif',
  idle_mid: 'circle_idle_mid.gif',
  idle_end: 'circle_idle_end.gif',
  idle_start_to_hop: 'circle_idle_start_to_hop.gif',
  idle_mid_to_hop: 'circle_idle_mid_to_hop.gif',
  idle_end_to_hop: 'circle_idle_end_to_hop.gif',
};

const IDLE_PLAYBACK_RATES = {
  idle_start: 0.85,
  idle_mid: 0.72,
  idle_end: 0.72,
};
const IDLE_TO_HOP_STATES = ['idle_start_to_hop', 'idle_mid_to_hop', 'idle_end_to_hop'];

const MIANTUAN_ALIASES = {
  listening_begin: 'listening', speaking_begin: 'speaking', transition_to_idle: 'idle',
  static: 'idle', working: 'thinking2', bow: 'happy', error: 'error_start',
};
const MIANTUAN_SPECIALS = ['flip', 'happy', 'hop', 'wink'];
const MIANTUAN_EASTER_EGG_SPECIALS = {
  Birthday: 'happy',
  Clippy: 'wink',
  'Clippy Retired': 'wink',
  Halloween: 'hop',
  'Harry Potter': 'hop',
  Lightbulb: 'wink',
  Lock: 'hop',
  Marriage: 'happy',
  Minions: 'wink',
  Record: 'flip',
  Rocket: 'flip',
  Space: 'flip',
  'Star Wars': 'hop',
  Trophy: 'happy',
};
const MIANTUAN_NEXT = {
  entrance: 'idle', resume: 'idle', listening_end: 'idle', speaking_end: 'idle',
  calm: 'idle', audio: 'audio_end', audio_end: 'idle',
  error_start: 'error_mid', error_mid: 'error_end', error_end: 'idle',
  finished_thinking: 'idle', flip: 'idle', happy: 'idle', hop: 'idle', wink: 'idle',
};
const MIANTUAN_FILES = Object.fromEntries([
  ...Object.keys(MIANTUAN_NEXT), 'idle', 'listening', 'speaking', 'thinking', 'thinking2',
].map(name => [name, `miantuan_${name}.gif`]));

// Original calm, audio and speaking sequences still stored under their extraction names.
MIANTUAN_FILES.calm = 'b30_g0_f40.gif';
MIANTUAN_FILES.audio = 'b43_g0_f24.gif';
MIANTUAN_FILES.audio_end = 'b43_g1_f31.gif';
MIANTUAN_FILES.speaking_end = 'b40_g1_f29.gif';

const SPECIAL_ANIMATIONS = [
  { name: 'Birthday', start: 'bday_start.gif', loop: 'bday_static.gif' },
  { name: 'Clippy', start: 'clippy_start.gif', loop: 'clippy_static.gif' },
  { name: 'Clippy Retired', start: 'clippy_retired_start.gif', loop: 'clippy_retired_static.gif' },
  { name: 'Halloween', start: 'halloween_start.gif', loop: 'halloween_static.gif' },
  { name: 'Harry Potter', start: 'harrypotter_start.gif', loop: 'harrypotter_static.gif' },
  { name: 'Lightbulb', start: 'lightbulb_start.gif', loop: 'lightbulb_static.gif' },
  { name: 'Lock', start: 'lock_start.gif', loop: 'lock_static.gif' },
  { name: 'Marriage', start: 'marriage_start.gif', loop: 'marriage_static.gif' },
  { name: 'Minions', start: 'minions_start.gif', loop: 'minions_static.gif' },
  { name: 'Record', start: 'record_start.gif', loop: 'record_loop.gif' },
  { name: 'Rocket', start: 'rocket_start.gif', loop: 'rocket_loop.gif' },
  { name: 'Space', start: 'space_start.gif', loop: 'space_static.gif' },
  { name: 'Star Wars', start: 'starwars_start.gif', loop: 'starwars_static.gif' },
  { name: 'Trophy', start: 'trophy_start.gif', loop: 'trophy_static.gif' },
];

const CHROMA_KEY_THRESHOLD = 10;

function parseHexColor(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return { r, g, b };
}

function getLuminance(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function getReadableTextColor(hex) {
  const { r, g, b } = parseHexColor(hex);
  const lum = getLuminance(r, g, b);
  const MIN_LUM = 130;

  if (lum >= MIN_LUM) return hex;

  const alpha = (255 - MIN_LUM) / (255 - lum);
  const nr = Math.round(r * alpha + 255 * (1 - alpha));
  const ng = Math.round(g * alpha + 255 * (1 - alpha));
  const nb = Math.round(b * alpha + 255 * (1 - alpha));
  return `#${nr.toString(16).padStart(2, '0')}${ng.toString(16).padStart(2, '0')}${nb.toString(16).padStart(2, '0')}`;
}

const gifCache = new Map();
const pendingGifs = new Map();
const GIF_CACHE_MAX = 20;
const GIF_CACHE_BYTES = 96 * 1024 * 1024;
function animationHeight() { return Math.round(200 * Math.min(2, window.devicePixelRatio || 1)); }
async function loadAnimation(filename, height = animationHeight()) {
  const key = `${filename}:${height}`;
  if (gifCache.has(key)) {
    const cached = gifCache.get(key); gifCache.delete(key); gifCache.set(key, cached);
    return cached;
  }
  if (pendingGifs.has(key)) return pendingGifs.get(key);
  const pending = window.cortana.decodeAnimation(filename, height).then(decoded => {
    const bytes = decoded.frames.reduce((total, frame) => total + frame.data.byteLength + (frame.alpha?.byteLength || 0), 0);
    let cachedBytes = [...gifCache.values()].reduce((total, entry) => total + entry.bytes, 0);
    while (gifCache.size && (gifCache.size >= GIF_CACHE_MAX || cachedBytes + bytes > GIF_CACHE_BYTES)) {
      const oldest = gifCache.keys().next().value;
      cachedBytes -= gifCache.get(oldest).bytes; gifCache.delete(oldest);
    }
    const entry = { ...decoded, bytes };
    if (bytes <= GIF_CACHE_BYTES) gifCache.set(key, entry);
    return entry;
  }).finally(() => pendingGifs.delete(key));
  pendingGifs.set(key, pending);
  return pending;
}

// Main supplies only presentation preferences, before the first greeting can paint.
const initialPresentation = window.cortana.presentation || {};
evaVoiceAvailable = initialPresentation.evaPresent !== false;
const isLinux = window.cortana.platform === 'linux';
if (isLinux) document.documentElement.classList.add('linux');
if (/^#[\da-f]{6}$/i.test(initialPresentation.themeColor || '')) themeColor = initialPresentation.themeColor;
useWindowsAccent = initialPresentation.useWindowsAccent === true;
document.documentElement.classList.toggle('sidebar-accent', initialPresentation.useSidebarAccent === true);
idleGreetingMode = initialPresentation.idleGreetingMode || idleGreetingMode;
specificIdleGreeting = initialPresentation.specificIdleGreeting || specificIdleGreeting;
customIdleGreeting = initialPresentation.customIdleGreeting || '';
document.documentElement.style.setProperty('--primary-color', themeColor);
document.documentElement.style.setProperty('--text-color', getReadableTextColor(themeColor));
function prefetchAnimation(filename) {
  if (filename) loadAnimation(filename).catch(error => console.warn('Animation prefetch failed:', error.message));
}
const NEXT_ANIMATION_STATES = {
  [AnimationState.ENTRANCE]: AnimationState.TRANSITION_TO_IDLE,
  [AnimationState.RESUME]: AnimationState.TRANSITION_TO_IDLE,
  [AnimationState.TRANSITION_TO_IDLE]: AnimationState.IDLE,
  [AnimationState.LISTENING_BEGIN]: AnimationState.LISTENING,
  [AnimationState.LISTENING_END]: AnimationState.TRANSITION_TO_IDLE,
  [AnimationState.SPEAKING_BEGIN]: AnimationState.SPEAKING,
  [AnimationState.SPEAKING_END]: AnimationState.TRANSITION_TO_IDLE,
  [AnimationState.ERROR]: AnimationState.TRANSITION_TO_IDLE,
  [AnimationState.HOP]: AnimationState.TRANSITION_TO_IDLE,
  [AnimationState.BOW]: AnimationState.TRANSITION_TO_IDLE,
};

class GifRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.frames = [];
    this.currentIndex = 0;
    this.timer = null;
    this.running = false;
    this.loops = 0;
    this.maxLoops = 0;
    this.onComplete = null;
    this.onLoop = null;
    this.playbackRate = 1;
    this.themeColor = { r: 0, g: 120, b: 215 };
    this.gifWidth = 0;
    this.gifHeight = 0;
    this._imageData = null;
  }

  async load(filePath, height) {
    const generation = this._loadGeneration = (this._loadGeneration || 0) + 1;
    const filename = path.basename(filePath);
    const decoded = await loadAnimation(filename, height);
    if (generation !== this._loadGeneration) return;
    this.stop(); this._lastFrame = null;
    this.playbackRate = 1;
    this.frames = decoded.frames; this.gifWidth = decoded.gifWidth; this.gifHeight = decoded.gifHeight;
    if (this.canvas.width !== this.gifWidth || this.canvas.height !== this.gifHeight) {
      this.canvas.width = this.gifWidth; this.canvas.height = this.gifHeight;
      this._imageData = null;
    }
    this._imageData ||= this.ctx.createImageData(this.gifWidth, this.gifHeight);
    this.currentIndex = 0;
    this.loops = 0;
  }

  start(loop = true) {
    const savedOnComplete = this.onComplete;
    this.stop();
    this.onComplete = savedOnComplete;
    this.running = true;
    this.currentIndex = 0;
    this.loops = 0;
    this.maxLoops = loop ? Infinity : 1;
    this._nextFrameAt = null;
    this._tick();
  }

  playOneShot(onComplete) {
    this.onComplete = onComplete;
    this.start(false);
  }

  stop() {
    this.running = false;
    this._finishing = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.onComplete = null;
  }

  _tick() {
    this.timer = null;
    if (!this.running || this.active === false || this.frames.length === 0) return;
    if (this._finishing) {
      this.running = false;
      this._finishing = false;
      const cb = this.onComplete;
      this.onComplete = null;
      if (cb) cb();
      return;
    }
    const now = performance.now();
    const delay = this.frames[this.currentIndex].delay / (this.playbackRate || 1);
    // Carry small timer lateness forward without adding render time to every frame.
    // After a long stall or a hidden window, resume gently rather than racing old frames.
    if (this._nextFrameAt == null || now - this._nextFrameAt > delay) this._nextFrameAt = now;
    this._nextFrameAt += delay;
    this._renderFrame(this.currentIndex);
    if (this.frames.length === 1 && this.maxLoops === Infinity) { this.running = false; return; }

    this.currentIndex++;

    if (this.currentIndex >= this.frames.length) {
      this.loops++;
      if (this.loops >= this.maxLoops) {
        // Hold the last frame for its authored duration before changing GIFs.
        this._finishing = true;
        this.timer = setTimeout(() => this._tick(), Math.max(0, this._nextFrameAt - performance.now()));
        return;
      }
      this.currentIndex = 0;
      if (this.onLoop) this.onLoop();
    }

    this.timer = setTimeout(() => this._tick(), Math.max(0, this._nextFrameAt - performance.now()));
  }

  _renderFrame(index) {
    const frame = this.frames[index];
    if (!frame) return;

    const imageData = this._imageData;
    const pxData = frame.data;
    const { r, g, b } = this.themeColor;
    const colorKey = `${r},${g},${b},${!!this.lightSurface}`;
    if (this._lastFrame === pxData && this._lastColor === colorKey) return;
    if (this._paletteKey !== colorKey) {
      this._palette = new Uint32Array(256);
      // On white, let the page show through the softer outer ring. Cap very pale
      // accents so even a white system colour leaves a visible silhouette.
      const scale = this.lightSurface ? Math.min(1, 145 / getLuminance(r, g, b)) : 1;
      for (let value = 1; value < 256; value++) {
        const intensity = this.lightSurface ? scale : value / 255;
        this._palette[value] = (255 << 24) | (Math.round(b * intensity) << 16) |
          (Math.round(g * intensity) << 8) | Math.round(r * intensity);
      }
      this._paletteKey = colorKey;
    }
    const rgba = new Uint32Array(imageData.data.buffer);
    for (let i = 0; i < pxData.length; i++) {
      const value = pxData[i];
      const coverage = frame.alpha?.[i] ?? 255;
      const alpha = this.lightSurface ? Math.round(coverage * value / 255) : coverage;
      rgba[i] = value ? (this._palette[value] & 0xffffff) | (alpha << 24) : 0;
    }
    this.ctx.putImageData(imageData, 0, 0);
    this._lastFrame = pxData;
    this._lastColor = colorKey;
  }

  setThemeColor(hex) {
    this.themeColor = parseHexColor(hex);
    if (this.frames.length > 0) {
      this._renderFrame(this._finishing ? this.frames.length - 1 : this.currentIndex % this.frames.length);
    }
  }

  get loaded() {
    return this.frames.length > 0;
  }
}

class AnimationManager {
  constructor(canvasElement, skin = 'cortana') {
    this.skin = skin;
    this.renderer = new GifRenderer(canvasElement);
    this.state = null;
    this.queue = [];
    this._pendingNext = null;
    this._idleCycleIndex = 0;
    this._idlePlaying = false;
    this._destroyed = false;
    this._generation = 0;

    this._isPlayingSpecial = false;
    this._currentSpecialIndex = -1;
    this._lastSpecialIndex = -1;
  }

  async init() {
    await this.goToState(AnimationState.STATIC);
  }

  setSkin(skin) {
    if (this.skin === skin) return;
    this.skin = skin;
    this._lastSpecialIndex = -1;
    if (!this.state) return;
    const state = this.state;
    this.state = null;
    return this.goToState(['thinking', 'listening', 'speaking'].includes(state) ? state : 'idle');
  }

  async goToState(state, options = {}) {
    if (this._destroyed) return;
    if (this.skin === 'miantuan') {
      const destination = MIANTUAN_ALIASES[options.nextState] || options.nextState || 'idle';
      const endingSpeech = state === AnimationState.SPEAKING_END;
      if (endingSpeech && this._shownState !== 'speaking') state = destination;
      state = MIANTUAN_ALIASES[state] || state;
      options = state === AnimationState.SPEAKING_END ? { nextState: destination } : {};
      // A fast lookup can finish during the listening exit, before the cloud
      // even appears. Change the destination without cutting that GIF short.
      if (['listening_end', 'finished_thinking'].includes(this.state) &&
          ['speaking', 'idle', 'error_start'].includes(state)) {
        this._pendingNext = state;
        return;
      }
      // Let a short song lookup finish its two-part animation. Only the
      // visual handoff waits. The player card and voice are independent.
      if (['audio', 'audio_end'].includes(this.state) && (state === 'speaking' || endingSpeech)) {
        this._pendingNext = state;
        return;
      }
      if (['speaking_end', 'audio_end', 'calm'].includes(this.state) && state === 'idle') {
        this._pendingNext = 'idle';
        return;
      }
      // Only unwind a pose that actually reached the canvas. A new request
      // can interrupt these exits just like any other one-shot.
      if (state === 'idle' && this._shownState === 'thinking2') {
        state = 'calm';
      } else if (state === 'idle' && this._shownState === 'audio') {
        state = 'audio_end';
      } else if (['speaking', 'idle', 'error_start', 'thinking', 'thinking2', 'audio'].includes(state) &&
          this._shownState === this.state && state !== this.state &&
          ['listening', 'thinking'].includes(this.state)) {
        options.nextState = state;
        state = this.state === 'thinking' ? 'finished_thinking' : 'listening_end';
      }
    } else if (state === AnimationState.WORKING || state === AnimationState.AUDIO) state = AnimationState.THINKING;
    const idleToHopState = this.skin !== 'miantuan' && state === AnimationState.HOP && this._idlePlaying
      ? IDLE_TO_HOP_STATES[this._idleCycleIndex]
      : null;
    if (idleToHopState) {
      options = { ...options, nextState: AnimationState.HOP };
      state = idleToHopState;
    }
    if (this.state === state && !this._isPlayingSpecial && !options.nextState &&
        [AnimationState.ENTRANCE, AnimationState.RESUME, AnimationState.IDLE, AnimationState.STATIC, AnimationState.LISTENING,
          AnimationState.SPEAKING, AnimationState.THINKING].includes(state)) return;

    this.queue = [];
    this._stopIdleCycle();
    this._stopSpecial();
    await this._playState(state, options);
  }

  queueAnimation(state) {
    if (this._destroyed) return;
    this.queue.push(state);
  }

  setThemeColor(hex) {
    this.renderer.setThemeColor(hex);

    const textColor = getReadableTextColor(hex);
    document.documentElement.style.setProperty('--text-color', textColor);
  }

  destroy() {
    this._destroyed = true;
    ++this._generation;
    this.renderer.stop();
    this._stopIdleCycle();
    this.queue = [];
  }

  async _playState(state, options = {}) {
    const generation = ++this._generation;
    if (this._destroyed) return;

    this.state = state;
    this._shownState = null;
    const completingState = state;
    this._pendingNext = options.nextState || null;

    const miantuan = this.skin === 'miantuan';
    if (!miantuan && state === AnimationState.IDLE) {
      await this._startIdleCycle();
      return;
    }

    const files = miantuan ? MIANTUAN_FILES : ANIMATION_FILES;
    const file = files[state];
    if (!file) {
      console.warn(`No animation file for state: ${state}`);
      return;
    }

    try {
      await this.renderer.load(path.join(appRoot, file));
    } catch (e) {
      console.warn(`Failed to load animation file ${file}:`, e && e.message);
      return;
    }
    if (generation !== this._generation) return;
    this._shownState = state;
    const next = options.nextState || (miantuan ? MIANTUAN_NEXT : NEXT_ANIMATION_STATES)[state];
    prefetchAnimation(!miantuan && next === AnimationState.IDLE ? files.idle_mid : files[next]);
    if (miantuan && state === 'listening') prefetchAnimation(files.listening_end);
    if (miantuan && state === 'speaking') prefetchAnimation(files.speaking_end);
    if (miantuan && state === 'thinking') prefetchAnimation(files.finished_thinking);

    const isLooping = (
      state === 'thinking2' || state === AnimationState.IDLE ||
      state === AnimationState.LISTENING ||
      state === AnimationState.SPEAKING ||
      state === AnimationState.THINKING
    );

    if (state === AnimationState.STATIC || isLooping) {
      this.renderer.start(true);
    } else {
      this.renderer.playOneShot(() => {
        if (generation !== this._generation) return;
        this._onAnimationEnd(completingState);
      });
    }
  }

  async _onAnimationEnd(completingState) {
    if (this._destroyed) return;

    if (this.queue.length > 0) {
      const next = this.queue.shift();
      await this._playState(next);
      return;
    }

    if (this._pendingNext) {
      const next = this._pendingNext;
      this._pendingNext = null;
      if (completingState === AnimationState.AUDIO) await this._playState('audio_end', { nextState: next });
      else await this._playState(next);
      return;
    }

    // Use completingState (the state we were playing) not this.state
    // (which may have been updated by a concurrent goToState call)
    const next = (this.skin === 'miantuan' ? MIANTUAN_NEXT : NEXT_ANIMATION_STATES)[completingState];
    if (next) {
      await this._playState(next);
    }
  }

  async _startIdleCycle() {
    const generation = ++this._generation;
    this._idlePlaying = true;
    this._idleCycleIndex = 1;
    await this._playIdleFrame();
    prefetchAnimation(ANIMATION_FILES[AnimationState.RESUME]);
  }

  async _playIdleFrame() {
    const generation = this._generation;
    if (this._destroyed || !this._idlePlaying) return;

    const files = ['idle_start', 'idle_mid', 'idle_end'];
    const key = files[this._idleCycleIndex];
    const file = ANIMATION_FILES[key];

    if (!file) {
      this._idleCycleIndex = (this._idleCycleIndex + 1) % files.length;
      await this._playIdleFrame();
      return;
    }

    await this.renderer.load(path.join(appRoot, file));
    if (generation !== this._generation) return;
    this.renderer.playbackRate = IDLE_PLAYBACK_RATES[key] || 1;
    prefetchAnimation(ANIMATION_FILES[files[(this._idleCycleIndex + 1) % files.length]]);
    this.renderer.playOneShot(() => {
      if (this._destroyed || !this._idlePlaying) return;
      if (this._generation !== generation) return;
      this._idleCycleIndex = (this._idleCycleIndex + 1) % files.length;
      this._playIdleFrame();
    });
  }

  _stopIdleCycle() {
    this._idlePlaying = false;
  }

  pickSpecial() {
    const count = (this.skin === 'miantuan' ? MIANTUAN_SPECIALS : SPECIAL_ANIMATIONS).length;
    if (count === 0) return -1;
    let id;
    do {
      id = Math.floor(Math.random() * count);
    } while (id === this._lastSpecialIndex && count > 1);
    this._lastSpecialIndex = id;
    return id;
  }

  async playSpecial(id) {
    if (this.skin === 'miantuan') {
      if (MIANTUAN_SPECIALS[id]) await this.goToState(MIANTUAN_SPECIALS[id]);
      return;
    }
    if (this._destroyed || id < 0 || id >= SPECIAL_ANIMATIONS.length) return;
    const generation = ++this._generation;
    this.queue = [];
    this._pendingNext = null;
    this._stopIdleCycle();
    this._stopSpecial();
    this._isPlayingSpecial = true;
    this._currentSpecialIndex = id;
    await this._playSpecialStart(generation);
  }

  async playNamedSpecial(name) {
    if (!name) return false;
    if (this.skin === 'miantuan') {
      const mapped = MIANTUAN_EASTER_EGG_SPECIALS[name] || MIANTUAN_SPECIALS[this.pickSpecial()];
      if (!mapped) return false;
      await this.goToState(mapped);
      return true;
    }
    const specialIndex = SPECIAL_ANIMATIONS.findIndex(item => item.name === name);
    if (specialIndex === -1) return false;
    await this.playSpecial(specialIndex);
    return true;
  }

  _stopSpecial() {
    if (this._isPlayingSpecial) {
      this._isPlayingSpecial = false;
      this.renderer.stop();
      this._currentSpecialIndex = -1;
    }
  }

  async _playSpecialStart(generation) {
    const special = SPECIAL_ANIMATIONS[this._currentSpecialIndex];
    await this.renderer.load(path.join(appRoot, special.start));
    if (this._destroyed || generation !== this._generation || !this._isPlayingSpecial) return;
    prefetchAnimation(special.loop);
    this.renderer.playOneShot(() => this._onSpecialStartEnd(generation));
  }

  async _onSpecialStartEnd(generation) {
    if (this._destroyed || !this._isPlayingSpecial || generation !== this._generation) return;
    await this._playSpecialLoop(generation);
  }

  async _playSpecialLoop(generation) {
    const special = SPECIAL_ANIMATIONS[this._currentSpecialIndex];
    await this.renderer.load(path.join(appRoot, special.loop));
    if (this._destroyed || generation !== this._generation || !this._isPlayingSpecial) return;
    this.renderer.start(true);
  }
}
// ===================== END ANIMATION STATE MACHINE =====================

// Returns the English text unchanged so it can stay the stored specificIdleGreeting value (and WINDOWS_SETTINGS names); the extractor still collects it.
const english = { localize: text => text };
const WINDOWS_SETTINGS = [
  { name: english.localize('Display'), uri: 'ms-settings:display' },
  { name: english.localize('Sound'), uri: 'ms-settings:sound' },
  { name: english.localize('Notifications & actions'), uri: 'ms-settings:notifications' },
  { name: english.localize('Focus assist'), uri: 'ms-settings:quiethours' },
  { name: english.localize('Power & sleep'), uri: 'ms-settings:powersleep' },
  { name: english.localize('Battery'), uri: 'ms-settings:battery' },
  { name: english.localize('Storage'), uri: 'ms-settings:storagesense' },
  { name: english.localize('Tablet mode'), uri: 'ms-settings:tabletmode' },
  { name: english.localize('Multitasking'), uri: 'ms-settings:multitasking' },
  { name: english.localize('Clipboard'), uri: 'ms-settings:clipboard' },
  { name: english.localize('Bluetooth & other devices'), uri: 'ms-settings:bluetooth' },
  { name: english.localize('Printers & scanners'), uri: 'ms-settings:printers' },
  { name: english.localize('Mouse'), uri: 'ms-settings:mousetouchpad' },
  { name: english.localize('Touchpad'), uri: 'ms-settings:devices-touchpad' },
  { name: english.localize('Typing'), uri: 'ms-settings:typing' },
  { name: english.localize('Pen & Windows Ink'), uri: 'ms-settings:pen' },
  { name: english.localize('AutoPlay'), uri: 'ms-settings:autoplay' },
  { name: english.localize('USB'), uri: 'ms-settings:usb' },
  { name: english.localize('Network & Internet'), uri: 'ms-settings:network' },
  { name: english.localize('Wi-Fi'), uri: 'ms-settings:network-wifi' },
  { name: english.localize('Ethernet'), uri: 'ms-settings:network-ethernet' },
  { name: english.localize('VPN'), uri: 'ms-settings:network-vpn' },
  { name: english.localize('Airplane mode'), uri: 'ms-settings:network-airplanemode' },
  { name: english.localize('Mobile hotspot'), uri: 'ms-settings:network-mobilehotspot' },
  { name: english.localize('Data usage'), uri: 'ms-settings:datausage' },
  { name: english.localize('Proxy'), uri: 'ms-settings:network-proxy' },
  { name: english.localize('Personalization'), uri: 'ms-settings:personalization' },
  { name: english.localize('Background'), uri: 'ms-settings:personalization-background' },
  { name: english.localize('Colors'), uri: 'ms-settings:personalization-colors' },
  { name: english.localize('Lock screen'), uri: 'ms-settings:lockscreen' },
  { name: english.localize('Themes'), uri: 'ms-settings:themes' },
  { name: english.localize('Fonts'), uri: 'ms-settings:fonts' },
  { name: english.localize('Start'), uri: 'ms-settings:personalization-start' },
  { name: english.localize('Taskbar'), uri: 'ms-settings:taskbar' },
  { name: english.localize('Apps & features'), uri: 'ms-settings:appsfeatures' },
  { name: english.localize('Default apps'), uri: 'ms-settings:defaultapps' },
  { name: english.localize('Offline maps'), uri: 'ms-settings:maps' },
  { name: english.localize('Video playback'), uri: 'ms-settings:videoplayback' },
  { name: english.localize('Accounts'), uri: 'ms-settings:accounts' },
  { name: english.localize('Your info'), uri: 'ms-settings:yourinfo' },
  { name: english.localize('Email & app accounts'), uri: 'ms-settings:emailandaccounts' },
  { name: english.localize('Sign-in options'), uri: 'ms-settings:signinoptions' },
  { name: english.localize('Work access'), uri: 'ms-settings:workplace' },
  { name: english.localize('Family & other people'), uri: 'ms-settings:otherusers' },
  { name: english.localize('Date & time'), uri: 'ms-settings:dateandtime' },
  { name: english.localize('Region & language'), uri: 'ms-settings:regionlanguage' },
  { name: english.localize('Speech'), uri: 'ms-settings:speech' },
  { name: english.localize('Game bar'), uri: 'ms-settings:gaming-gamebar' },
  { name: english.localize('Captures'), uri: 'ms-settings:gaming-gamedvr' },
  { name: english.localize('Game Mode'), uri: 'ms-settings:gaming-gamemode' },
  { name: english.localize('Ease of Access'), uri: 'ms-settings:easeofaccess' },
  { name: english.localize('Narrator'), uri: 'ms-settings:easeofaccess-narrator' },
  { name: english.localize('Magnifier'), uri: 'ms-settings:easeofaccess-magnifier' },
  { name: english.localize('High contrast'), uri: 'ms-settings:easeofaccess-highcontrast' },
  { name: english.localize('Closed captions'), uri: 'ms-settings:easeofaccess-closedcaptioning' },
  { name: english.localize('Keyboard'), uri: 'ms-settings:easeofaccess-keyboard' },
  { name: english.localize('Cortana'), uri: 'ms-settings:cortana' },
  { name: english.localize('Search'), uri: 'ms-settings:search' },
  { name: english.localize('Privacy'), uri: 'ms-settings:privacy' },
  { name: english.localize('Update & Security'), uri: 'ms-settings:windowsupdate' },
  { name: english.localize('Windows Update'), uri: 'ms-settings:windowsupdate' },
  { name: english.localize('Backup'), uri: 'ms-settings:backup' },
  { name: english.localize('Troubleshoot'), uri: 'ms-settings:troubleshoot' },
  { name: english.localize('Recovery'), uri: 'ms-settings:recovery' },
  { name: english.localize('About'), uri: 'ms-settings:about' },
];

const morningMessages = [
    localize("Good morning!"),
    localize("How's your morning going?"),
    localize("Hello there."),
    localize("Hi there!"),
    localize("Hey. What can I do for you?"),
    localize("How can I help?"),
    localize("What's on your mind?"),
];

const afternoonMessages = [
    localize("Good afternoon."),
    localize("How's your day going?"),
    localize("Hi there!"),
    localize("Hello!"),
    localize("Hey there."),
    localize("How can I help?"),
    localize("Need anything?"),
    localize("What can I help you with?"),
    localize("What's up?"),
];

const eveningMessages = [
    localize("Good evening."),
    localize("How was your day?"),
    localize("Hello there."),
    localize("Hi!"),
    localize("Hey. What can I do for you?"),
    localize("How can I help?"),
    localize("Need anything?"),
];

const nightMessages = [
    localize("It's getting late."),
    localize("Hello."),
    localize("Hi there!"),
    localize("How can I help?"),
    localize("What's on your mind?"),
    localize("Still up? What can I do for you?"),
];

const idleMessages = [
    english.localize("Hello there."),
    english.localize("Hello!"),
    english.localize("Hello. What can I do for you?"),
    english.localize("Hey there."),
    english.localize("Hey. What can I do for you?"),
    english.localize("Hi there!"),
    english.localize("Hi!"),
    english.localize("Hi! How can I help?"),
    english.localize("Hi! What's up?"),
    english.localize("Hi. What's on your mind?"),
    english.localize("Greetings!"),
    english.localize("Oh hey!"),
    english.localize("Anything I can do for you?"),
    english.localize("Anything I can get started?"),
    english.localize("Can I be of assistance?"),
    english.localize("How can I help?"),
    english.localize("Need anything?"),
    english.localize("Need something?"),
    english.localize("Something I can do for you?"),
    english.localize("What can I help you with?"),
    english.localize("What would you like me to do?"),
    english.localize("What's on your mind?"),
    english.localize("What's up?"),
    english.localize("Ask me anything."),
    english.localize("I'm Cortana! I can help with your day."),
];

let lastHomeGreeting = '';

function getIdleMessage(previous = '') {
    switch (idleGreetingMode) {
        case 'specific':
            return localize(specificIdleGreeting);
        case 'custom':
            return customIdleGreeting.trim() || localize("Hello!");
        case 'random':
        default: {
            const name = notebookData.profile?.name?.trim();
            const hour = new Date().getHours();
            let period;
            if (hour >= 5 && hour < 12) {
                period = name ? [...morningMessages, localize('Good morning, {name}.', { name })] : morningMessages;
            } else if (hour >= 12 && hour < 17) {
                period = name ? [...afternoonMessages, localize('Good afternoon, {name}.', { name })] : afternoonMessages;
            } else if (hour >= 17 && hour < 22) {
                period = name ? [...eveningMessages, localize('Good evening, {name}.', { name })] : eveningMessages;
            } else {
                period = name ? [...nightMessages, localize('Still up, {name}?', { name })] : nightMessages;
            }
            const general = idleMessages.map(message => localize(message));
            if (name) general.push(localize('Hi, {name}. What can I do for you?', { name }));
            const pools = Math.random() < 0.25 ? [general, period] : [period, general];
            for (const pool of pools) {
                const choices = [...new Set(pool)].filter(message => message !== previous);
                if (choices.length) return choices[Math.floor(Math.random() * choices.length)];
            }
            return previous;
        }
    }
}

function renderHomeGreeting(element) {
    element.textContent = getIdleMessage(lastHomeGreeting);
    if (appContainer.classList.contains('visible') && !firstRun?.visible) lastHomeGreeting = element.textContent;
}

const jokes = [
    localize("Why don't scientists trust atoms? Because they make up everything!"),
    localize("I told my wife she should embrace her mistakes. She gave me a hug."),
    localize("Why did the scarecrow win an award? Because he was outstanding in his field!"),
    localize("I'm reading a book on anti-gravity. It's impossible to put down!"),
    localize("What do you call a fake noodle? An Impasta!"),
    localize("Why don't skeletons fight each other? They don't have the guts."),
    localize("Why did the math book look sad? Because it had too many problems."),
    localize("Why can't you hear a pterodactyl go to the bathroom? Because the 'P' is silent."),
    localize("What do you call cheese that isn't yours? Nacho cheese."),
    localize("Why did the golfer bring two pairs of pants? In case he got a hole in one."),
    localize("How do you organize a space party? You planet."),
    localize("Why did the bicycle fall over? Because it was two-tired."),
    localize("What do you call a fish wearing a bowtie? Sofishticated."),
    localize("What did the zero say to the eight? Nice belt!"),
    localize("Where do you learn to make ice cream? Sundae school."),
    localize("How does a penguin build its house? Igloos it together."),
    localize("I used to be a baker, but I couldn't make enough dough."),
    localize("Why don't eggs tell jokes? They'd crack each other up."),
    localize("What's a vampire's favorite fruit? A neck-tarine."),
    localize("What did one wall say to the other? I'll meet you at the corner."),
    localize("Why did the invisible man turn down the job offer? He couldn't see himself doing it."),
    localize("What's orange and sounds like a parrot? A carrot."),
    localize("Did you hear about the restaurant on the moon? Great food, no atmosphere."),
    localize("What do you call a bear with no teeth? A gummy bear."),
    localize("Why are pirates called pirates? Because they arrrr!"),
    localize("Why couldn't the bicycle stand up by itself? Because it was two tired."),
    localize("When does a joke become a dad joke? When it becomes apparent."),
    localize("I have a joke about construction, but I'm still working on it."),
    localize("Why do bees have sticky hair? Because they use a honeycomb."),
    localize("What do you call a sad strawberry? A blueberry."),
    localize("I don't trust stairs. They're always up to something."),
    localize("What do you call someone with no body and no nose? Nobody knows."),
    localize("Why was the stadium so cool? It was full of fans."),
    localize("What do you call a dog that does magic tricks? A Labracadabrador."),
    localize("Why don't oysters share their pearls? Because they're shellfish."),
    localize("I'm on a seafood diet. I see food and I eat it."),
    localize("What do you call a sleeping bull? A bulldozer."),
    localize("Why did the student eat his homework? Because the teacher told him it was a piece of cake."),
    localize("What do you call a fake stone? A shamrock."),
    localize("Why do mushrooms get invited to all the parties? Because they're fun-guys."),
    localize("What's the best thing about Switzerland? I don't know, but the flag is a big plus."),
    localize("Why did the tomato turn red? Because it saw the salad dressing."),
    localize("What do you call a bear that's stuck in the rain? A drizzly bear."),
    localize("Why don't some couples go to the gym? Because some relationships don't work out."),
    localize("Did you hear about the guy who invented the knock-knock joke? He won the no-bell prize."),
    localize("What do you call an alligator in a vest? An investigator."),
    localize("Why do cows have hooves instead of feet? Because they lactose."),
    localize("What did the ocean say to the beach? Nothing, it just waved."),
    localize("Why did the picture go to jail? Because it was framed."),
    localize("What did the grape do when it got stepped on? Nothing, it just let out a little wine."),
    localize("How do you catch a unique rabbit? Unique up on it."),
    localize("Why do eggs hate jokes? Because they'd crack up.")
];
function getJoke() { return jokes[Math.floor(Math.random() * jokes.length)]; }
const timeZoneAbbreviations = { 'est': 'America/New_York', 'edt': 'America/New_York', 'cst': 'America/Chicago', 'cdt': 'America/Chicago', 'mst': 'America/Denver', 'mdt': 'America/Denver', 'pst': 'America/Los_Angeles', 'pdt': 'America/Los_Angeles', 'gmt': 'Etc/GMT', 'utc': 'Etc/UTC', 'bst': 'Europe/London' };

function applyMovableModeStyles(isMovable) {
    if (isMovable) {
        document.body.classList.add('movable-mode');
    } else {
        document.body.classList.remove('movable-mode');
    }
}

function setupClassicResizeHandles() {
    const handles = [
        { id: 'classic-resize-top', axis: 'y' },
        { id: 'classic-resize-right', axis: 'x' },
        { id: 'classic-resize-corner', axis: 'xy' },
    ];
    for (const spec of handles) {
        const el = document.getElementById(spec.id);
        if (!el) continue;
        let activePointerId = null;
        let rafId = 0;

        el.addEventListener('pointerdown', event => {
            if (event.button !== 0 || isMovableMode || document.body.classList.contains('slim-mode')) return;
            event.preventDefault();
            event.stopPropagation();
            activePointerId = event.pointerId;
            try { el.setPointerCapture(event.pointerId); } catch (_) {}
            el.classList.add('dragging');
            window.cortana?.resizeClassicWindow?.({ action: 'start', axis: spec.axis }).catch(() => {});
        });

        el.addEventListener('pointermove', event => {
            if (activePointerId === null || event.pointerId !== activePointerId) return;
            event.preventDefault();
            if (!rafId) {
                rafId = requestAnimationFrame(() => {
                    rafId = 0;
                    if (activePointerId !== null) {
                        window.cortana?.resizeClassicWindow?.({ action: 'move' }).catch(() => {});
                    }
                });
            }
        });

        const endDrag = event => {
            if (activePointerId === null || (event && event.pointerId !== undefined && event.pointerId !== activePointerId)) return;
            if (rafId) {
                cancelAnimationFrame(rafId);
                rafId = 0;
            }
            const pointerId = activePointerId;
            activePointerId = null;
            el.classList.remove('dragging');
            if (el.hasPointerCapture(pointerId)) {
                try { el.releasePointerCapture(pointerId); } catch (_) {}
            }
            window.cortana?.resizeClassicWindow?.({ action: 'end' }).catch(() => {});
        };

        el.addEventListener('pointerup', endDrag);
        el.addEventListener('pointercancel', endDrag);
        el.addEventListener('dblclick', event => {
            if (isMovableMode || document.body.classList.contains('slim-mode')) return;
            event.preventDefault();
            event.stopPropagation();
            window.cortana?.resizeClassicWindow?.({ reset: true }).catch(() => {});
        });
    }
}

function autoResizeSearchBar() {
    const overlay = document.getElementById('speech-text');
    if (!overlay.hidden) {
        // Only a transcript can expand the field. Clear any previous query's
        // height before measuring the overlay in its shared grid row.
        searchBar.style.height = '';
        overlay.style.height = '';
        if (!overlay.classList.contains('has-words')) {
            overlay.scrollTop = 0;
            searchBar.style.height = overlay.style.height = '40px';
            return;
        }
        searchBar.style.height = `${Math.min(Math.max(overlay.scrollHeight, 40), 92)}px`;
        overlay.style.height = searchBar.style.height;
        overlay.scrollTop = overlay.scrollHeight;
    } else if (searchBar.value) {
        searchBar.style.height = 'auto';
        searchBar.style.height = `${Math.min(searchBar.scrollHeight, 145)}px`;
    } else {
        searchBar.style.height = '';
    }
}

function clearSpeechText() {
    const overlay = document.getElementById('speech-text');
    overlay.hidden = true;
    overlay.style.height = '';
    for (const part of overlay.children) part.textContent = '';
    searchBar.classList.remove('speech-rendering');
}

function clearSearchBar() {
    clearSpeechText();
    searchBar.value = '';
    searchBar.style.height = '';
    autoResizeSearchBar();
}

// Leaving the home view abandons an unsent query, as Windows 10 Cortana did.
function resetSearchInput() {
    clearTimeout(blurCleanupTimer);
    hideSearchPanel();
    clearSearchBar();
    searchBar.placeholder = localize('Type here to search');
    searchIcon.src = cortanaIcon;
}

window.addEventListener('DOMContentLoaded', async () => {
    try {
    appContainer = document.getElementById('app-container');
    searchBar = document.getElementById('search-bar');
    searchIcon = document.getElementById('search-icon');
    searchPanel = document.getElementById('search-panel');
    micBtn = document.getElementById('mic-btn');
    animationContainer = document.getElementById('animation-container');
    gifDisplay = document.getElementById('circle-canvas');
    resultsDisplay = document.getElementById('results-display');
    contentWrapper = document.getElementById('content-wrapper');
    // First paint must not wait for GIF decoding, voice inventory or diagnostics.
    const greetingPreferences = () => JSON.stringify([idleGreetingMode, specificIdleGreeting, customIdleGreeting, notebookData.profile?.name]);
    const initialGreetingPreferences = greetingPreferences();
    const initialGreeting = document.createElement('p');
    initialGreeting.className = 'idle-greeting';
    initialGreeting.textContent = getIdleMessage();
    resultsDisplay.replaceChildren(initialGreeting);
    
    const circleCanvas = document.getElementById('circle-canvas');
    anim = new AnimationManager(circleCanvas, initialPresentation.orbSkin);
    anim.renderer.active = false;
    anim.setThemeColor(themeColor);
    applyMovableModeStyles(initialPresentation.isMovable === true);
    setupFirstRun();

    let cancelWindowClose = null;
    let wakeExpansion = null;
    let wakeAnimations = [];
    const navigation = document.getElementById('cortana-navigation');
    function clearWakeMotion() {
        for (const animation of wakeAnimations) animation.cancel();
        wakeAnimations = [];
        navigation.inert = false;
        appContainer.classList.remove('wake-expanding');
    }
    function revealAppContainer() {
        if (cancelWindowClose) {
            cancelWindowClose();
            if (micBtn.classList.contains('listening') || searchBar.classList.contains('speech-rendering')) resetSpeechUI();
            if (!wakeExpansion) clearWakeMotion();
        }
        appContainer.inert = false;
        if (!appContainer.classList.contains('visible')) {
            const greeting = !document.body.classList.contains('slim-mode') && !animationContainer.inert && !firstRun?.visible &&
                resultsDisplay.querySelector('.idle-greeting');
            if (greeting && lastHomeGreeting) renderHomeGreeting(greeting);
            // Establish the hidden position before starting the existing slide.
            void appContainer.offsetWidth;
            appContainer.classList.add('visible');
            if (greeting) lastHomeGreeting = greeting.textContent;
        }
        refreshVisualActivity();
    }

    function expandWakeWindow() {
        if (wakeExpansion) return wakeExpansion;
        if (!document.body.classList.contains('slim-mode')) return Promise.resolve(true);
        const expansion = (async () => {
            const fullHeight = await ipcRenderer.invoke('expand-wake-window').catch(() => false);
            if (!fullHeight || wakeExpansion !== expansion) return false;
            const compactHeight = appContainer.offsetHeight;
            appContainer.classList.add('wake-expanding');
            navigation.inert = true;
            void appContainer.offsetHeight;
            document.body.classList.remove('slim-mode');
            setStateActive();
            if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
                const timing = { duration: 300, easing: 'cubic-bezier(.1,.9,.2,1)' };
                wakeAnimations = [
                    appContainer.animate([{ height: `${compactHeight}px` }, { height: `${fullHeight}px` }], timing),
                    navigation.animate([
                        { opacity: 0, transform: 'translateX(-24px)' },
                        { opacity: 1, transform: 'none' },
                    ], timing),
                ];
                await Promise.allSettled(wakeAnimations.map(animation => animation.finished));
            }
            if (wakeExpansion !== expansion) return false;
            const completed = await ipcRenderer.invoke('expand-wake-window', true).catch(() => false);
            return completed && wakeExpansion === expansion;
        })().finally(() => {
            if (wakeExpansion === expansion) {
                wakeExpansion = null;
                clearWakeMotion();
            }
        });
        wakeExpansion = expansion;
        return expansion;
    }

    ipcRenderer.on('trigger-enter-animation', (event, { timeSinceHidden, preserveView } = {}) => {
        if (document.body.classList.contains('slim-mode')) {
            revealAppContainer();
            void expandWakeWindow();
            return;
        }
        if (speechActive || wakeExpansion) {
            revealAppContainer();
            return;
        }
        if (!preserveView) {
            closeSettings(true);
            if (notebookPage === 'day') { closeNotebook({ immediate: true }); setStateIdle(); }
        }
        revealAppContainer();
        const state = timeSinceHidden > 5000
            ? AnimationState.ENTRANCE
            : AnimationState.RESUME;
        if (firstRun?.visible) return;
        anim.goToState(state);
    });

    circleCanvas.addEventListener('click', () => {
      if (anim._destroyed) return;
      if (anim._isPlayingSpecial || anim.state === AnimationState.IDLE) {
        const id = anim.pickSpecial();
        if (id >= 0) {
          anim.playSpecial(id);
        }
      }
    });
    
    const updateAvailableDiv = document.getElementById('update-available');
    const updateButton = document.getElementById('update-button');
    const currentVersionSpan = document.getElementById('current-version');

    const popup = document.getElementById('update-alert');
    const openButton = document.getElementById('update-open');
    const copyButton = document.getElementById('update-copy');
    const updateHint = document.getElementById('update-hint');
    const feedback = document.getElementById('update-feedback');
    const checked = document.getElementById('update-checked');
    const installButtons = ['update-install', 'install-update'].map(id => document.getElementById(id));
    for (const button of installButtons) {
        button.hidden = isLinux;
        button.onclick = async () => {
            if (!offeredVersion || isLinux || button.disabled) return;
            const version = offeredVersion;
            const report = message => {
                feedback.textContent = updateHint.textContent = message;
                updateHint.hidden = false;
            };
            installButtons.forEach(item => { item.disabled = true; });
            report(localize('Downloading and verifying Setup…'));
            const started = await ipcRenderer.invoke('install-update', version).catch(() => false);
            installButtons.forEach(item => { item.disabled = false; });
            if (version === offeredVersion) report(started ? localize('Setup has opened.') :
                localize('Could not install the update. Try again or open the update page.'));
        };
    }
    let offeredVersion = '', dismissedVersion = '', opening = false;
    try { dismissedVersion = localStorage.getItem('dismissedUpdate'); } catch {}

    function renderUpdateStatus({ available, currentVersion, remoteVersion, error, checkedAt, retryAt }) {
        if (currentVersion) currentVersionSpan.textContent = currentVersion;
        if (available === undefined && !error) return;
        updateAvailableDiv.style.display = available ? 'block' : 'none';
        updateButton.disabled = !available || opening;
        checked.textContent = checkedAt ? localize('Last checked {time}', { time: new Date(checkedAt).toLocaleString(CortanaI18n.locale()) }) :
            retryAt ? localize('Trying again at {time}', { time: new Date(retryAt).toLocaleString(CortanaI18n.locale()) }) : '';
        feedback.textContent = error ? localize('Could not check for updates. Try again later.') :
            available ? (isLinux ? localize('Download and install the update from its release page.') : localize('Setup will open after the download is verified.')) :
            remoteVersion === currentVersionSpan.textContent ? localize('You have the latest release.') : localize('No newer release is available.');
        if (offeredVersion !== remoteVersion) copyButton.hidden = updateHint.hidden = true;
        offeredVersion = available ? remoteVersion : '';
        if (available) {
            const message = localize('Version {version} is available.', { version: remoteVersion });
            updateAvailableDiv.querySelector('.update-message').textContent = message;
            document.getElementById('update-label').textContent = 'Cortana Electron ' + remoteVersion;
        }
        if (offeredVersion && dismissedVersion !== offeredVersion) showAlertPanel(popup);
        else if (!popup.hidden) void hideAlertPanel(popup);
    }

    document.getElementById('update-dismiss').onclick = () => {
        dismissedVersion = offeredVersion;
        try { localStorage.setItem('dismissedUpdate', dismissedVersion); } catch {}
        if (popup.contains(document.activeElement)) searchBar.focus({ preventScroll: true });
        void hideAlertPanel(popup);
    };
    function showUpdateHint(message, fromPopup) {
        feedback.textContent = message;
        if (!fromPopup) return;
        updateHint.textContent = message;
        copyButton.hidden = updateHint.hidden = false;
    }
    openButton.onclick = updateButton.onclick = async function() {
        if (opening || !offeredVersion) return;
        const version = offeredVersion;
        opening = updateButton.disabled = openButton.disabled = true;
        const result = await ipcRenderer.invoke('open-update-release').catch(() => ({ success: false }));
        opening = openButton.disabled = false;
        updateButton.disabled = !offeredVersion;
        if (version === offeredVersion) showUpdateHint(result.success ?
            localize('If the page didn’t open, copy the link into your browser.') :
            localize('Could not open your browser. Copy the update link and try it there.'), this === openButton);
    };
    copyButton.onclick = document.getElementById('copy-update').onclick = async function() {
        const version = offeredVersion;
        const copied = await ipcRenderer.invoke('copy-update-release').catch(() => false);
        if (version === offeredVersion) showUpdateHint(copied ? localize('Update link copied.') : localize('Could not copy the link. Check for updates again.'), this === copyButton);
    };
    const checkButton = document.getElementById('check-updates-button');
    checkButton.onclick = async () => {
        checkButton.disabled = true;
        feedback.textContent = localize('Checking for updates...');
        try { renderUpdateStatus(await ipcRenderer.invoke('check-for-updates')); }
        catch (_) { renderUpdateStatus({ available: false, error: localize('Could not check for updates. Try again.') }); }
        finally { checkButton.disabled = false; }
    };
    ipcRenderer.on('update-status', (_event, status) => renderUpdateStatus(status));
    document.getElementById('community-discord').onclick = () =>
        ipcRenderer.send('open-external-link', 'https://discord.gg/PenwDkZNtb');

    webLinkContainer = document.getElementById('web-link-container');
    webLink = document.getElementById('web-link');
    webIcon = document.getElementById('web-icon');

    reminderContainer = document.getElementById('reminder-container');
    reminderTextInput = document.getElementById('reminder-text-input');
    reminderTimeInput = document.getElementById('reminder-time-input');
    reminderSoundInput = document.getElementById('reminder-sound-input'); // May be null initially
    reminderSoundBrowseBtn = document.getElementById('reminder-sound-browse-btn'); // May be null initially
    reminderSaveBtn = document.getElementById('reminder-save-btn');
    reminderCancelBtn = document.getElementById('reminder-cancel-btn');

    settingsContainer = document.getElementById('settings-container');
    for (const toggle of document.querySelectorAll('.toggle-switch')) {
        toggle.dataset.on = localize('On');
        toggle.dataset.off = localize('Off');
        toggle.querySelector('input')?.setAttribute('role', 'switch');
    }
    settingsBtn = document.getElementById('settings-btn');
    settingsBackBtn = document.getElementById('settings-back-btn');
    reminderSoundSettingInput = document.getElementById('reminder-sound-setting');
    reminderSoundBrowseSettingBtn = document.getElementById('reminder-sound-browse-setting');
    reminderSoundResetSettingBtn = document.getElementById('reminder-sound-reset-setting');
    voiceSelect = document.getElementById('voice-select');
    startupToggle = document.getElementById('startup-toggle');
    startupWarning = document.getElementById('startup-warning');
    voiceWarning = document.getElementById('voice-warning');
    searchEngineSelect = document.getElementById('search-engine-select');
    themeColorPicker = document.getElementById('theme-color-picker');
    useAccentToggle = document.getElementById('use-accent-toggle');
    heyCortanaToggle = document.getElementById('hey-cortana-toggle');
    if (isLinux) {
        // Same layout on Linux; index.html carries replacements for wording that names Windows.
        for (const element of document.querySelectorAll('[data-linux]')) element.textContent = element.dataset.linux;
        for (const id of ['use-accent-toggle', 'everything-toggle', 'windows-clock-toggle']) {
            document.getElementById(id).closest('.setting-item').hidden = true;
        }
        for (const id of ['everything-port-container', 'voice-warning', 'eva-voice-container', 'online-speech-warning', 'windows-clock-hint'])
            document.getElementById(id).hidden = true;
        document.getElementById('everything-warning').style.display = 'none';
        document.getElementById('everything-hint').hidden = true;
        // Windows recognition does not exist here; local speech is the one recognition engine.
        for (const option of document.querySelectorAll('#recognition-mode-select option:not([value="local"])')) option.hidden = true;
    }
    movableToggle = document.getElementById('movable-toggle');
    pitchSlider = document.getElementById('pitch-slider');
    rateSlider = document.getElementById('rate-slider');
    resetVoiceBtn = document.getElementById('reset-voice-btn');
    resetReminderSoundBtn = document.getElementById('reset-reminder-sound-btn');
    resetThemeBtn = document.getElementById('reset-theme-btn');
    resetAllBtn = document.getElementById('reset-all-btn');
    evaVoiceContainer = document.getElementById('eva-voice-container');
    evaVoiceStatus = document.getElementById('eva-voice-status');
    previewEvaVoiceBtn = document.getElementById('preview-eva-voice-btn');

    speechDeviceEl = document.getElementById('speech-input-device');
    speechStatusEl = document.getElementById('speech-recognition-status');
    speechLastEventEl = document.getElementById('speech-last-event');
    speechErrorLogEl = document.getElementById('speech-error-log');

    ttsEngineSelect = document.getElementById('tts-engine-select');
    edgeVoiceSelect = document.getElementById('edge-voice-select');
    edgeVoiceContainer = document.getElementById('edge-voice-container');
    timeFormatSelect = document.getElementById('time-format-select');
    const languageSelect = document.getElementById('language-select');
    // Native language names stay untranslated so people can always find their own language.
    const languageName = code => { try { return new Intl.DisplayNames([code.replace(/_/g, '-')], { type: 'language' }).of(code.replace(/_/g, '-')); } catch { return code; } };
    const available = window.cortana.translations?.available || ['en'];
    for (const code of ['en', ...available.filter(code => code !== 'en').sort()]) {
        const name = languageName(code);
        languageSelect.add(new Option(name.charAt(0).toLocaleUpperCase(code.replace(/_/g, '-')) + name.slice(1), code));
    }
    languageSelect.addEventListener('change', () => saveSetting('language', languageSelect.value));
    weatherUnitsSelect = document.getElementById('weather-units-select');

    idleGreetingModeSelect = document.getElementById('idle-greeting-mode-select');
    specificGreetingContainer = document.getElementById('specific-greeting-container');
    specificGreetingSelect = document.getElementById('specific-greeting-select');
    customGreetingContainer = document.getElementById('custom-greeting-container');
    customGreetingInput = document.getElementById('custom-greeting-input');

    customActionFormContainer = document.getElementById('custom-action-form-container');
    customActionFormTitle = document.getElementById('custom-action-form-title');
    customActionTriggerInput = document.getElementById('custom-action-trigger-input');
    customActionAliasesInput = document.getElementById('custom-action-aliases-input');
    customActionMatchMode = document.getElementById('custom-action-match-mode');
    customActionEnabledToggle = document.getElementById('custom-action-enabled-toggle');
    customActionTriggerHint = document.getElementById('custom-action-trigger-hint');
    customActionConditionType = document.getElementById('custom-action-condition-type');
    customActionConditionFields = document.getElementById('custom-action-condition-fields');
    customActionConditionValue = document.getElementById('custom-action-condition-value');
    customActionConditionDay = document.getElementById('custom-action-condition-day');
    customActionElseSpeak = document.getElementById('custom-action-else-speak');
    customActionSaveBtn = document.getElementById('custom-action-save-btn');
    customActionCancelBtn = document.getElementById('custom-action-cancel-btn');
    customActionsList = document.getElementById('custom-actions-list');
    customActionsSearchInput = document.getElementById('custom-actions-search');
    addCustomActionBtn = document.getElementById('add-custom-action-btn');
    actionSequenceList = document.getElementById('action-sequence-list');
    actionSequenceWarning = document.getElementById('action-sequence-warning');

    aiToggle = document.getElementById('ai-toggle');
    openaiApiKeyInput = document.getElementById('openai-api-key-input');
    openaiApiKeyContainer = document.getElementById('openai-api-key-container');
    aiModelInput = document.getElementById('ai-model-input');
    aiApiUrlInput = document.getElementById('ai-api-url-input');
    aiSystemPromptInput = document.getElementById('ai-system-prompt-input');
    aiPresetSelect = document.getElementById('ai-preset-select');
    aiCustomFields = document.getElementById('ai-custom-fields');
    aiModelItem = document.getElementById('ai-model-item');
    aiApiUrlItem = document.getElementById('ai-api-url-item');

    document.getElementById('close-btn-icon').src = closeIconPng;
    searchIcon.src = cortanaIcon;

    new Image().src = drumrollSound.src;

    document.getElementById('close-btn').addEventListener('click', () => {
        if (document.body.classList.contains('slim-mode') || wakeExpansion) {
            ipcRenderer.send('close-app');
            return;
        }
        if (searchResultsActive) {
            hideSearchResults();
        } else {
            ipcRenderer.send('close-app');
        }
    });
    
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !event.defaultPrevented &&
            (document.body.classList.contains('slim-mode') || wakeExpansion)) {
            event.preventDefault();
            ipcRenderer.send('close-app');
        }
    });
    setupClassicResizeHandles();

    // Search bar event listeners
    const filters = document.getElementById('search-filters');
    const buttons = [...filters.querySelectorAll('button')];
    const scopes = document.getElementById('home-scopes');
    for (const button of buttons) {
        if (!['app', 'file', 'web'].includes(button.dataset.filter)) continue;
        const tile = button.cloneNode(true);
        tile.append(button.title);
        scopes.append(tile);
    }
    for (const button of [...buttons, ...scopes.children]) button.onclick = () => {
        clearTimeout(blurCleanupTimer);
        searchBar.focus({ preventScroll: true });
        setSearchFilter(searchFilter === button.dataset.filter ? '' : button.dataset.filter);
        // An empty Home search chooses a category before there is a query.
        if (searchBar.value.trim()) void onSearchInput();
    };
    filters.onkeydown = event => {
        if (event.key === 'Escape') { event.preventDefault(); searchBar.focus(); }
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault();
            const offset = event.key === 'ArrowRight' ? 1 : -1;
            buttons[(buttons.indexOf(event.target) + buttons.length + offset) % buttons.length].focus();
        }
    };
    searchBar.addEventListener('input', onSearchInput);
    searchBar.addEventListener('input', autoResizeSearchBar);
    searchBar.addEventListener('keydown', event => {
        if (!speechActive) return onSearchKeyDown(event);
        if (event.isComposing) return;
        if (event.key === 'Enter') event.preventDefault();
        if (event.key === 'Escape') {
            event.preventDefault();
            stopSpeechRecognition();
        }
    });
    searchBar.addEventListener('beforeinput', () => {
        if (speechActive) stopSpeechRecognition();
    });
    searchBar.addEventListener('blur', event => {
        if (filters.contains(event.relatedTarget) || event.relatedTarget?.closest('.track-controls, #music-note, #mic-btn')) return;
        if (speechActive || appContainer.inert) {
            // Preserve the transcript while focus moves to a control or the panel dismisses.
            return;
        }
        if (!searchPanel.classList.contains('visible')) {
            searchIcon.src = cortanaIcon;
        }
        if (animationContainer.className === 'idle') {
            if (!searchFilter) searchBar.placeholder = localize('Type here to search');
            return;
        }
        blurCleanupTimer = setTimeout(() => {
            hideSearchPanel();
            clearSearchBar();
            searchBar.placeholder = localize('Type here to search');
            setStateIdle();
        }, 200);
        playListeningSound(offSound);
    });

    searchBar.addEventListener('focus', () => {
        if (speechActive) return;
        searchIcon.src = searchIconPng;
        if (animationContainer.className === 'active') setStateIdle();
        if (animationContainer.className === 'idle' && !searchFilter) searchBar.placeholder = localize('Type here to search');
    });

    let speechUiGeneration = 0;
    let speechReady = true;
    searchBar.addEventListener('pointerdown', () => { if (speechActive) stopSpeechRecognition(); });
    let speechFinal = '';
    const speechTextEl = document.getElementById('speech-text');
    const speechWordsEl = document.getElementById('speech-words');
    const lines = document.getElementById('speech-soundlines');
    const micGlyph = document.getElementById('mic-icon');
    let meterTimer = null;

    function setSpeechButton() {
        micGlyph.textContent = speechActive ? '\uE72A' : '\uE720';
        micBtn.title = speechActive ? localize('Submit voice command') : localize('Voice search');
        micBtn.setAttribute('aria-label', micBtn.title);
    }

    // Earlier releases shuffled a short grey word every 250 ms.
    function speechShuffle() {
        const chars = 'abcdefghijklmnopqrstuvwxyz';
        const length = 7 + Math.floor(Math.random() * 2);
        return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    }

    function paintSoundlines() {
        if (!speechActive || !speechReady || !meterTimer) return;
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (useListeningLetters) {
            if (!reduced || !lines.textContent) lines.textContent = speechShuffle();
            return;
        }
        if (!speechFinal) return;
        // SearchUI 14393.2189, SpeechTextInputViewModel.SetupScrambleTimer and
        // its tick callback (RVA 4ca500). This suffix is independent of audio.
        const native = document.documentElement.classList.contains('classic-soundlines');
        const glyphs = native ? '\uE000\uE001\uE002\uE003\uE004\uE005\uE006\uE007' : '▁▂▃▄▅▆▇█';
        const steady = [1, 3, 5, 4, 2, 0, 1, 3, 6, 5, 2, 0];
        lines.textContent = Array.from({ length: 12 }, (_, i) =>
            glyphs[reduced ? steady[i] : Math.floor(Math.random() * 8)]).join('');
    }

    function renderSpeechText(words, live = true) {
        const label = speechReady ? localize('Listening...') : localize('Starting local speech...');
        const letters = useListeningLetters && live && speechReady;
        lines.classList.toggle('listening-letters', letters);
        speechWordsEl.textContent = words ? words + (live ? ' ' : '') : letters ? '' : label;
        if (live && (words || letters)) paintSoundlines();
        else lines.textContent = '';
        speechTextEl.classList.toggle('has-words', !!words);
        setSpeechButton();
        searchBar.classList.add('speech-rendering');
        speechTextEl.hidden = false;
        searchBar.value = words;
        autoResizeSearchBar();
    }

    function stopSpeechVisualizer() {
        clearInterval(meterTimer);
        meterTimer = null;
        lines.textContent = '';
        setSpeechButton();
    }

    function flashMicError() {
        setSpeechDiagnosticStatus('Error');
        micBtn.classList.add('error');
        setTimeout(() => micBtn.classList.remove('error'), 1200);
    }

    function startSpeechUI() {
        ++speechUiGeneration;
        ++assistantRequestGeneration;
        setAlertListening(true);
        firstRun?.suspend();
        void hideAlertPanel(document.getElementById('speech-feedback'));
        cancelSpeechOutput();
        clearTimeout(finishSpeakingTimeout);
        finishSpeakingTimeout = null;
        speakerOutput.stop(requestSound);
        requestSound.currentTime = 0;
        speakerOutput.stop(drumrollSound);
        drumrollSound.currentTime = 0;
        isBusy = false;
        speechActive = true;
        speechReady = recognitionEngine !== 'sherpa-onnx';
        speechFinal = '';
        setSpeechDiagnosticStatus(recognitionEngine === 'sherpa-onnx' ? 'Starting local speech' : 'Listening');
        clearTimeout(blurCleanupTimer);
        document.getElementById('listening-greeting').textContent = getIdleMessage();
        micBtn.classList.add('listening');
        anim.goToState(AnimationState.LISTENING_BEGIN);
        if (recognitionEngine !== 'sherpa-onnx') playListeningSound(onSound);
        hideSearchPanel();
        searchBar.placeholder = '';
        stopSpeechVisualizer();
        meterTimer = setInterval(paintSoundlines, useListeningLetters ? 250 : 100);
        renderSpeechText('');
    }

    function startSpeechRecognition() {
        startSpeechUI();
        syncSpeakerCaptureState();
        ipcRenderer.send('speech-start');
    }

    function resetSpeechUI({ keepPresentation = false } = {}) {
        ++speechUiGeneration;
        speechActive = false;
        syncSpeakerCaptureState();
        setAlertListening(false);
        setSpeechDiagnosticStatus('Idle');
        stopSpeechVisualizer();
        if (keepPresentation) return;
        clearSpeechText();
        clearSearchBar();
        searchBar.placeholder = localize('Type here to search');
        micBtn.classList.remove('listening');
    }

    function stopSpeechRecognition() {
        playListeningSound(offSound);
        resetSpeechUI();
        if (document.body.classList.contains('slim-mode') || wakeExpansion) {
            ipcRenderer.send('close-app');
            return;
        }
        ipcRenderer.send('speech-stop', 'microphone/user-cancel');
        setStateIdle();
    }

    _stopSpeechFromOutside = () => {
        if (speechActive) stopSpeechRecognition();
    };

    async function submitVoiceSearch() {
        const generation = speechUiGeneration;
        const requestGeneration = assistantRequestGeneration;
        speechActive = false;
        syncSpeakerCaptureState();
        setSpeechDiagnosticStatus('Idle');
        stopSpeechVisualizer();
        micBtn.classList.remove('listening');
        ipcRenderer.send('speech-stop', 'query-submit');
        searchBar.placeholder = localize('Type here to search');

        const query = speechFinal.trim();
        if (query && (document.body.classList.contains('slim-mode') || wakeExpansion)) {
            resultsDisplay.replaceChildren();
            hideWebLink();
            if (!await expandWakeWindow() || generation !== speechUiGeneration ||
                requestGeneration !== assistantRequestGeneration) return;
        }
        clearSpeechText();
        if (handleAlertQuery(query)) { setStateIdle(); return; }
        setAlertListening(false);
        if (!query) {
            clearSearchBar();
            if (document.body.classList.contains('slim-mode')) ipcRenderer.send('close-app');
            else setStateIdle();
            return;
        }

        clearSearchBar();
        const categories = await generateCategorizedResults(query, '', true);
        if (generation !== speechUiGeneration || requestGeneration !== assistantRequestGeneration) return;
        let topItem = null;
        for (const cat of categories) {
            if (cat.items.length > 0) {
                topItem = cat.items[0];
                break;
            }
        }

        if (topItem) {
            topItem.action();
        } else {
            searchBar.value = query;
            onSearch();
        }
    }

    ipcRenderer.on('speech-result', (_event, data) => {
        if (!speechActive) return;
        const generation = speechUiGeneration;
        if (data.final) {
            const fullText = (data.text || '').trim();
            if (!fullText) { submitVoiceSearch(); return; }
            recordSpeechEvent('Final utterance received');
            setSpeechDiagnosticStatus('Recognised');
            const submitAfterPause = () => {
                const submit = () => {
                    if (speechActive && generation === speechUiGeneration) void submitVoiceSearch();
                };
                if (document.body.classList.contains('slim-mode') || wakeExpansion) submit();
                else setTimeout(submit, 300);
            };
            // Local recognition already streamed these words, so only WinRT replays them.
            if (recognitionEngine === 'sherpa-onnx') {
                stopSpeechVisualizer();
                speechFinal = fullText;
                renderSpeechText(fullText, false);
                submitAfterPause();
                return;
            }
            const words = fullText.split(/\s+/);
            let wordIndex = 0;
            speechFinal = '';
            const typeWord = () => {
                if (!speechActive || generation !== speechUiGeneration) return;
                if (wordIndex < words.length) {
                    speechFinal += (wordIndex > 0 ? ' ' : '') + words[wordIndex];
                    renderSpeechText(speechFinal);
                    wordIndex++;
                    setTimeout(typeWord, 200);
                } else {
                    stopSpeechVisualizer();
                    renderSpeechText(speechFinal, false);
                    submitAfterPause();
                }
            };
            typeWord();
        } else {
            speechFinal = (data.text || '').trim();
            if (speechReady && meterTimer) renderSpeechText(speechFinal);
        }
    });

    ipcRenderer.on('speech-ready', (_event, details) => {
        if (!speechActive || recognitionEngine !== 'sherpa-onnx') return;
        speechReady = true;
        renderSpeechText(speechFinal);
        setSpeechDiagnosticStatus('Listening locally');
        lastSpeechInputLabel = details?.inputLabel || '';
        if (speechDeviceEl && lastSpeechInputLabel) speechDeviceEl.textContent = lastSpeechInputLabel;
        playListeningSound(onSound);
    });

    ipcRenderer.on('speech-error', (event, error) => {
        if (!speechActive) return;
        const message = typeof error === 'string' ? error : error?.message;
        const localAdvice = {
            LOCAL_INPUT_MISSING: localize('Your selected microphone is unavailable. Reconnect it or choose a microphone in Speech settings.'),
            LOCAL_INPUT_FAILED: isLinux
                ? localize("I couldn't start the microphone. Check your system sound settings and your selected input in Speech settings.")
                : localize("I couldn't start the microphone. Check Windows microphone access and your selected input in Speech settings."),
            LOCAL_INPUT_STALLED: localize('Your microphone stopped sending audio. Reconnect it or choose another input, then try again.'),
            LOCAL_INPUT_OVERFLOW: localize('Local speech could not keep up with the microphone. Try again, or type your request.'),
            LOCAL_MODEL_MISSING: localize('The offline speech model is missing. Run {command} for a source build, or repair the installed app.', { command: 'npm run speech:prepare' }),
            LOCAL_MODEL_INVALID: localize('The offline speech model failed verification. Run {command} for a source build, or repair the installed app.', { command: 'npm run speech:prepare' }),
        };
        // Other languages download their model in Voice settings instead.
        const downloadable = CortanaI18n.current() !== 'en' && ['LOCAL_MODEL_MISSING', 'LOCAL_MODEL_INVALID'].includes(error?.code);
        // A file can have the right size but fail its checksum; the status check only compares sizes.
        if (downloadable && error.code === 'LOCAL_MODEL_INVALID') speechModelInvalid = true;
        if (downloadable) localAdvice[error.code] = localize('Voice commands in {language} need the speech model. Download it in Voice settings. Typed commands still work.', { language: speechLanguageName() });
        recordSpeechError(message || 'Speech error');
        console.error('[speech]', message || 'Speech error');
        stopSpeechRecognition();
        flashMicError();
        document.getElementById('speech-feedback-message').textContent = localAdvice[error?.code] || (/timed out|no speech|without a final utterance/i.test(message || '')
            ? localize("I couldn't hear a complete request. Try again or type your question.")
            : localize('Speech recognition is unavailable right now. Try again or type your question.'));
        const speechFeedback = document.getElementById('speech-feedback');
        speechFeedback.dataset.settingsTarget = downloadable ? 'local-speech-model-status' : 'recognition-mode-select';
        showAlertPanel(speechFeedback);
    });
    document.getElementById('speech-feedback-dismiss').onclick = () => { void hideAlertPanel(document.getElementById('speech-feedback')); };
    document.getElementById('speech-feedback-settings').onclick = async () => {
        const speechFeedback = document.getElementById('speech-feedback');
        const target = speechFeedback.dataset.settingsTarget || 'recognition-mode-select';
        void hideAlertPanel(speechFeedback, true);
        await showSettingsUI();
        document.getElementById(target).scrollIntoView({ block: 'center' });
        document.getElementById(target).focus();
    };

    document.addEventListener('keydown', event => {
        if (speechActive && event.key === 'Escape' && !event.defaultPrevented) {
            event.preventDefault();
            stopSpeechRecognition();
        }
    });
    micBtn.addEventListener('click', (e) => {
        e.preventDefault();
        if (settingsContainer.classList.contains('visible')) return;
        if (wakeExpansion) return;
        if (speechActive && speechFinal.trim()) {
            micBtnBusy = true;
            setTimeout(() => { micBtnBusy = false; }, 300);
            void submitVoiceSearch();
            return;
        }
        if (micBtnBusy) return;
        micBtnBusy = true;
        setTimeout(() => { micBtnBusy = false; }, 300);
        if (speechActive) {
            stopSpeechRecognition();
        } else {
            startSpeechRecognition();
        }
    });

    ipcRenderer.on('activate-assistant', (_event, details) => {
        if (speechActive && details?.toggle) _stopSpeechFromOutside?.();
        else if (!speechActive) startSpeechRecognition();
    });

    ipcRenderer.on('wake-slim', () => {
        if (settingsContainer.classList.contains('visible')) return;
        document.body.classList.add('slim-mode');
        revealAppContainer();
        startSpeechUI();
        syncSpeakerCaptureState();
    });

    ipcRenderer.on('wake-listen', () => {
        if (settingsContainer.classList.contains('visible')) return;
        if (document.body.classList.contains('slim-mode')) {
            document.body.classList.remove('slim-mode');
        }
        startSpeechUI();
        syncSpeakerCaptureState();
    });

    ipcRenderer.on('speech-force-stop', (_event, reason) => {
        // A quick action can close the pane before its stop request returns from main.
        if (reason === 'pane-opened' && !settingsContainer.classList.contains('visible') &&
            !document.getElementById('notebook-sidebar').classList.contains('visible') && !firstRun?.visible) return;
        const inVoiceView = speechActive || wakeExpansion || document.body.classList.contains('slim-mode') ||
            micBtn.classList.contains('listening');
        if (!windowVisible) {
            appContainer.classList.remove('visible');
            appContainer.inert = true;
        }
        ++speechUiGeneration;
        wakeExpansion = null;
        clearWakeMotion();
        if (inVoiceView) resetSpeechUI();
        cancelSpeechOutput();
        clearTimeout(finishSpeakingTimeout);
        finishSpeakingTimeout = null;
        speakerOutput.stop(requestSound);
        requestSound.currentTime = 0;
        isBusy = false;
        if (windowVisible && document.body.classList.contains('slim-mode')) {
            ipcRenderer.send('close-app');
            return;
        }
        document.body.classList.remove('slim-mode');
        setStateIdle();
    });

    webLink.addEventListener('click', (e) => {
        e.preventDefault();
        if (lastQuery) {
            const url = getSearchUrl(lastQuery);
            ipcRenderer.send('open-external-link', url);
            if (!isMovableMode) {
                ipcRenderer.send('close-app');
            }
        }
    });

    reminderSaveBtn.addEventListener('click', onSaveReminder);
    reminderCancelBtn.addEventListener('click', setStateIdle);
    reminderTextInput.addEventListener('input', updateSaveButtonState);
    reminderTimeInput.addEventListener('input', updateSaveButtonState);

    settingsBtn.addEventListener('click', showSettingsUI);
    settingsBackBtn.addEventListener('click', () => {
        if (customActionFormContainer.classList.contains('visible')) {
            hideCustomActionForm();
        } else {
            closeSettings();
        }
    });
    voiceSelect.addEventListener('change', onVoiceChanged);
    startupToggle.addEventListener('change', onStartupToggleChanged);
    searchEngineSelect.addEventListener('change', onSearchEngineChanged);

    themeColorPicker.addEventListener('input', onThemeColorChanged, false);
    const skinPicker = document.getElementById('orb-skin');
    skinPicker.addEventListener('change', async () => {
        const skin = skinPicker.value;
        skinPicker.disabled = true;
        const result = await saveSetting('orbSkin', skin);
        if (result.success) applyOrbSkin(skin);
        else skinPicker.value = anim.skin;
        skinPicker.disabled = false;
    });

    useAccentToggle.addEventListener('change', async () => {
        useWindowsAccent = useAccentToggle.checked;
        saveSetting('useWindowsAccent', useWindowsAccent);
        if (useWindowsAccent) {
            themeColorPicker.disabled = true;
            await fetchAndApplyAccentColor();
        } else {
            themeColorPicker.disabled = false;
            applyThemeColor(themeColor);
        }
    });
    heyCortanaToggle.addEventListener('change', () => {
        heyCortanaEnabled = heyCortanaToggle.checked;
        saveSetting('heyCortana', heyCortanaEnabled);

    });
    movableToggle.addEventListener('change', onMovableToggleChanged);
    pitchSlider.addEventListener('input', onPitchChanged);
    rateSlider.addEventListener('input', onRateChanged);
    document.getElementById('speaker-select').addEventListener('change', onSpeakerChanged);
    document.getElementById('listening-speaker-select').addEventListener('change', onListeningSpeakerChanged);
    document.getElementById('refresh-speakers').addEventListener('click', refreshSpeakerDevices);
    ttsEngineSelect.addEventListener('change', onTtsEngineChanged);
    edgeVoiceSelect.addEventListener('change', onEdgeVoiceChanged);
    timeFormatSelect.addEventListener('change', onTimeFormatChanged);
    weatherUnitsSelect?.addEventListener('change', () => {
        weatherUnits = weatherUnitsSelect.value;
        saveSetting('weatherUnits', weatherUnits);
    });
    resetVoiceBtn.addEventListener('click', onResetVoiceSettings);
    resetReminderSoundBtn.addEventListener('click', onResetReminderSound);
    resetThemeBtn.addEventListener('click', onResetThemeColors);
    resetAllBtn.addEventListener('click', onResetAllSettings);
    previewEvaVoiceBtn.addEventListener('click', onPreviewEvaVoice);
    
    aiToggle.addEventListener('change', onAIChanged);
    openaiApiKeyInput.addEventListener('input', onOpenAIKeyChanged);
    aiModelInput.addEventListener('input', onAIModelChanged);
    aiApiUrlInput.addEventListener('change', onAIApiUrlChanged);
    aiSystemPromptInput.addEventListener('input', onAISystemPromptChanged);
    aiPresetSelect.addEventListener('change', onPresetChanged);

    idleGreetingModeSelect.addEventListener('change', onIdleGreetingModeChanged);
    specificGreetingSelect.addEventListener('change', onSpecificIdleGreetingChanged);
    customGreetingInput.addEventListener('input', onCustomIdleGreetingChanged);

    const everythingToggle = document.getElementById('everything-toggle');
    const everythingPortInput = document.getElementById('everything-port-input');
    let everythingCheckGeneration = 0;
    const checkEverythingConnection = async () => {
        const generation = ++everythingCheckGeneration;
        const warning = document.getElementById('everything-warning');
        warning.textContent = localize('Checking Everything...');
        let ok = false;
        try { ok = await ipcRenderer.invoke('check-everything'); } catch (_) {}
        if (generation !== everythingCheckGeneration || !useEverythingSearch) return;
        warning.textContent = ok ? localize('Connected to Everything. File searches are ready.') :
            localize('Could not connect to Everything. Open Everything, enable its HTTP server and check that the port above matches.');
        warning.style.color = ok ? '#a2a2a2' : '#e74c3c';
    };
    everythingToggle.addEventListener('change', async event => {
        useEverythingSearch = event.target.checked;
        document.getElementById('everything-port-container').style.display = useEverythingSearch ? 'block' : 'none';
        everythingCheckGeneration++;
        const result = await saveSetting('useEverythingSearch', useEverythingSearch);
        if (result.success && useEverythingSearch) await checkEverythingConnection();
    });
    everythingPortInput.addEventListener('change', async event => {
        const value = Number(event.target.value);
        if (!Number.isInteger(value) || value < 1 || value > 65535) {
            const warning = document.getElementById('everything-warning');
            warning.textContent = localize('Enter a port from {min} to {max}. Your saved port has not changed.', { min: 1, max: 65535 }); warning.style.color = '#e74c3c'; return;
        }
        everythingPort = value;
        const result = await saveSetting('everythingPort', value);
        if (result.success && useEverythingSearch) await checkEverythingConnection();
    });

    // Reminder sound setting event listeners
    if (reminderSoundSettingInput) {
        reminderSoundSettingInput.addEventListener('change', (e) => {
            reminderSound = e.target.value;
            saveSetting('reminderSound', e.target.value);
        });
    }
    
    if (reminderSoundBrowseSettingBtn) {
        reminderSoundBrowseSettingBtn.addEventListener('click', () => {
            ipcRenderer.invoke('show-open-dialog', { 
                properties: ['openFile'],
                filters: [{ name: localize('Audio Files'), extensions: ['wav', 'mp3', 'ogg', 'm4a', 'aac'] }]
            }).then(result => {
                if (!result.canceled && result.filePaths.length > 0) {
                    // Store the full file path to allow custom sounds from anywhere
                    const fullPath = result.filePaths[0];
                    if (reminderSoundSettingInput) {
                        reminderSoundSettingInput.value = fullPath;
                        reminderSound = fullPath;
                        saveSetting('reminderSound', fullPath);
                    }
                }
            });
        });
    }
    
    if (reminderSoundResetSettingBtn) {
        reminderSoundResetSettingBtn.addEventListener('click', () => {
            if (reminderSoundSettingInput) {
                reminderSoundSettingInput.value = "notify.wav";
                reminderSound = "notify.wav";
                saveSetting('reminderSound', "notify.wav");
            }
        });
    }
    
    addCustomActionBtn.addEventListener('click', () => showCustomActionForm());
    customActionSaveBtn.addEventListener('click', onSaveCustomAction);
    customActionCancelBtn.addEventListener('click', hideCustomActionForm);
    customActionTriggerInput.addEventListener('input', validateAndApplyActionFormState);
    if (customActionAliasesInput) customActionAliasesInput.addEventListener('input', validateAndApplyActionFormState);
    if (customActionMatchMode) customActionMatchMode.addEventListener('change', validateAndApplyActionFormState);
    if (customActionConditionType) customActionConditionType.addEventListener('change', () => {
        updateCustomActionConditionUI();
        validateAndApplyActionFormState();
    });
    if (customActionConditionValue) customActionConditionValue.addEventListener('input', validateAndApplyActionFormState);
    if (customActionConditionDay) customActionConditionDay.addEventListener('change', validateAndApplyActionFormState);
    if (customActionElseSpeak) customActionElseSpeak.addEventListener('input', validateAndApplyActionFormState);
    if (customActionsSearchInput) customActionsSearchInput.addEventListener('input', () => renderCustomActions());
    document.getElementById('add-action-to-sequence-btn').addEventListener('click', () => {
        const currentActions = getCurrentActionsFromForm();
        if (currentActions.length >= CortanaCustomActions.MAX_ACTION_COUNT_PER_SEQUENCE) return;
        const newAction = { type: currentActions.length === 0 ? 'speak' : 'open_app', value: '' };
        renderActionSequenceUI([...currentActions, newAction], { index: currentActions.length, selector: '.action-item-value-input' });
        actionSequenceList.scrollTop = actionSequenceList.scrollHeight;
    });

    idleMessages.forEach(msg => {
        const option = document.createElement('option');
        option.value = msg;
        option.textContent = localize(msg);
        specificGreetingSelect.appendChild(option);
    });

    ipcRenderer.on('go-idle-and-close', () => {
        if (cancelWindowClose) return;
        if (speechActive || wakeExpansion) resetSpeechUI({ keepPresentation: true });
        else ++speechUiGeneration;
        ++assistantRequestGeneration;
        wakeExpansion = null;
        appContainer.inert = true;
        clearTimeout(blurCleanupTimer);
        cancelSpeechOutput();

        let fallback;
        const cleanup = () => {
            clearTimeout(fallback);
            appContainer.removeEventListener('transitionend', onTransitionEnd);
            cancelWindowClose = null;
        };
        const finish = () => {
            if (cancelWindowClose !== cleanup) return;
            cleanup();
            if (!appContainer.classList.contains('visible')) {
                ipcRenderer.send('hide-window');
                if (notebookPage === 'day') closeNotebook({ immediate: true });
                resetSearchInput();
                setStateIdle();
            }
        };
        const onTransitionEnd = event => {
            if (event.target === appContainer && event.propertyName === 'transform') finish();
        };

        cancelWindowClose = cleanup;
        appContainer.addEventListener('transitionend', onTransitionEnd);
        appContainer.classList.remove('visible');
        // Without a rendered transition, acknowledge immediately. Bound the wait
        // if native visibility changes before Chromium can deliver transitionend.
        const waitingForSlide = appContainer.getAnimations().some(animation => animation.transitionProperty === 'transform');
        fallback = setTimeout(finish, waitingForSlide ? 350 : 0);
    });

    ipcRenderer.on('command-failed', (event, { command }) => {
        let errorText = localize("I couldn't complete that command. Try again.");
        if (command === 'open-application') {
            errorText = localize("I couldn't open that app. Check that it's still installed.");
        } else if (command === 'run-command') {
            errorText = localize("I couldn't run that command. Check the command and file paths.");
        }
        displayAndSpeak(errorText, onActionFinished, {}, true);
    });

    ipcRenderer.on('show-settings-ui', showSettingsUI);

    ipcRenderer.on('alert-state', (_event, state) => renderAlert(state));
    document.getElementById('alert-dismiss').onclick = () => void actOnAlert({ action: 'dismiss' });
    document.getElementById('alert-snooze').onclick = () =>
        void actOnAlert({ action: 'snooze', minutes: CortanaAlerts.DEFAULT_SNOOZE_MINUTES });
    document.getElementById('ring-until-dismissed').onchange = async event => {
        const toggle = event.target;
        toggle.disabled = true;
        const result = await saveSetting('ringUntilDismissed', toggle.checked);
        if (!result.success) toggle.checked = !toggle.checked;
        toggle.disabled = false;
    };
    document.getElementById('windows-clock-toggle').onchange = async event => {
        const toggle = event.target;
        toggle.disabled = true;
        const previous = useWindowsClock;
        useWindowsClock = toggle.checked;
        const result = await saveSetting('useWindowsClock', useWindowsClock);
        if (!result.success) {
            useWindowsClock = previous;
            toggle.checked = previous;
        }
        toggle.disabled = false;
    };

    ipcRenderer.on('settings-force-close', () => {
        closeNotebook();
        closeSettings(true);
    });

    ipcRenderer.on('online-speech-status', (event, { enabled }) => {
        onlineSpeechConsent = enabled === true;
        updateSpeechEngineControls();
    });
    ipcRenderer.on('hey-cortana-status', (_event, status) => {
        document.getElementById('hey-cortana-status').textContent = status.enabled ?
            (recognitionEngine === 'sherpa-onnx' ? localize('Listening locally for Hey Cortana.') : localize('Windows wake listening is active.')) :
            status.reason || localize('Wake listening is paused.');
    });

    ipcRenderer.on('accent-color-updated', (event, color) => {
        applyAccentColor(color);
    });

    ipcRenderer.on('timer-fired', (event, { id, label, loop }) => {
        if (document.getElementById('timer-list')) void showTimersPanel({announce:false});
        const display = id===activeTimerId ? document.getElementById('timer-display') : null;
        if(id===activeTimerId) { clearInterval(timerCountdownInterval);timerCountdownInterval=null;activeTimerId=null;timerEndTime=null;timerDuration=null;activeTimerLabel=null; }
        if(display)display.textContent=localize("Time's up!");
        // The chime and Windows notification cover busy or hidden windows.
        // Only add spoken output when the visible assistant is idle.
        if (loop || speechActive || isBusy || !windowVisible || document.hidden || firstRun?.visible) return;

        // App is idle and visible — speak the alert
        setStateActive();
        anim.goToState(AnimationState.SPEAKING_BEGIN);
        speak(label ? localize("{label}: time's up!", { label }) : localize("Time's up! Your timer has finished."), () => {
            isBusy = false;
            searchBar.disabled = false;
            searchBar.placeholder = localize('Type here to search');
            anim.goToState(AnimationState.SPEAKING_END,
                { nextState: AnimationState.TRANSITION_TO_IDLE });
        });
    });

    animationContainer.className = 'idle';
    new ResizeObserver(([entry])=>document.getElementById('app-container').style.setProperty('--search-height', `${entry.target.getBoundingClientRect().height}px`)).observe(document.querySelector('.search-container'));
    // Returning users can see the initial panel once its handlers are wired.
    // A fresh profile waits for the tour to be ready before its first reveal.
    if (initialPresentation.firstRunComplete === true) window.cortana.rendererReady('paint');
    await Promise.all([setupNotebookAndSystemControls(), loadAndApplySettings(),
        initialPresentation.firstRunComplete === false ? Promise.resolve() :
            anim.goToState(AnimationState.ENTRANCE).catch(error => console.warn('Initial orb could not be loaded:', error.message))]);
    setupTTS();
    refreshEvaVoiceStatus();

    // Apply the loaded nickname/greeting preference without a second text entrance.
    if (initialGreeting.isConnected && !isBusy && animationContainer.className === 'idle' && greetingPreferences() !== initialGreetingPreferences)
        renderHomeGreeting(initialGreeting);

    hideWebLink();
    searchBar.disabled = false;
    searchBar.placeholder = localize('Type here to search');
    isBusy = false;
    searchIcon.src = cortanaIcon;
    if (firstRunNeeded) await openFirstRun({ focus: false });
    window.cortana.rendererReady();
    } catch (e) {
        console.error('Init error:', e);
        ipcRenderer.send('renderer-error', e.message + '\n' + (e.stack || ''));
        window.cortana.rendererReady();
    }
});

// Search panel functionality
const PANEL_ICONS = {
  cortana: 'cortana',
  app: 'app',
  setting: 'setting',
  file: 'file',
  web: 'web',
};

let searchPanelGeneration = 0;
let searchPanelQuery = '';
let searchFilter = '';
async function onSearchInput(event) {
    const generation=++searchPanelGeneration;
    cancelSpeechOutput();
    const query = searchBar.value.trim();
    if (query.length === 0) {
        hideSearchPanel();
        return;
    }
    const filter = searchFilter;
    const categories = await generateCategorizedResults(query, filter);
    if (generation!==searchPanelGeneration || searchBar.disabled || searchBar.value.trim() !== query) return;
    const visible = categories.map(group => ({ ...group, items: group.items.filter(item => !filter || item.type === filter) }))
        .filter(group => group.items.length);
    // Preserve command priority. Promote local matches before AI and web fallbacks.
    const items = visible.flatMap(group => group.items);
    const lower = query.toLowerCase();
    const best = items.find(item => item.command) ||
        items.find(item => ['app', 'folder', 'setting'].includes(item.type) && item.title.toLowerCase() === lower) ||
        items.find(item => item.type === 'app' && item.title.toLowerCase().startsWith(lower)) || items[0];
    const groups = visible.map(group => ({ ...group, items: group.items.filter(item => item !== best) }))
        .filter(group => group.items.length);
    groups.sort((a, b) => Number(['web','cortana'].includes(a.items[0].type)) - Number(['web','cortana'].includes(b.items[0].type)));
    if (best) groups.unshift({ name: localize('Best match'), items: [best] });
    document.getElementById('search-empty').hidden = !!best;
    showSearchPanel(groups);
    if (!categories.suggestions) return;
    const web = await categories.suggestions;
    if (web.length && generation === searchPanelGeneration && searchBar.value.trim() === query) {
        const index = selectedPanelIndex, top = searchPanel.scrollTop;
        showSearchPanel([...groups, ...web]);
        selectedPanelIndex = index; searchPanel.scrollTop = top; updatePanelSelection();
    }
}

async function generateCategorizedResults(query, filter = '', spoken = false) {
    const alertCommand = currentAlertCommand(query);
    if (alertCommand) {
        return [{ name: 'Cortana', items: [{
            type: 'cortana', title: alertCommand.action === 'dismiss' ? localize('Dismiss alert') : localize('Snooze alert'),
            icon: PANEL_ICONS.cortana, action: () => handleAlertQuery(query),
        }] }];
    }
    const categories = [];
    const lowerQuery = query.toLowerCase();

    const customActionItems = [];
    for (const a of customActions) {
        if (!a.trigger) continue;
        const triggerLower = a.trigger.toLowerCase();
        const matches = lowerQuery === triggerLower || new RegExp(`\\b${triggerLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lowerQuery);
        if (matches && a.actions.length > 0) {
            customActionItems.push({
                type: 'cortana',
                command: true, title: a.trigger,
                subtitle: plural('{count} action', '{count} actions', a.actions.length),
                icon: PANEL_ICONS.cortana,
                action: () => {
                    lastQuery = query;
                    isBusy = true;
                    setStateActive();
                    resultsDisplay.innerHTML = '';
                    playCue(requestSound);
                    executeActionSequence(a.actions);
                }
            });
        }
    }
    if (customActionItems.length > 0) {
        categories.push({ name: localize('Custom Actions'), items: customActionItems });
    }

    const cortanaItems = [];

    const { matchedSkill, matchedCommand, text, localClock } = matchBuiltIn(query);

    if (matchedSkill || matchedCommand) {
        cortanaItems.push({
            type: 'cortana',
            command: true, title: localize('Run "{query}"', { query }),
            subtitle: localize('Use a built-in command'),
            icon: PANEL_ICONS.cortana,
            action: () => {
                ++assistantRequestGeneration;
                lastQuery = query;
                isBusy = true;
                setStateActive();
                resultsDisplay.innerHTML = '';
                if (matchedSkill) {
                    executeAssistantSkill(matchedSkill);
                } else {
                    matchedCommand.handler(text.match(matchedCommand.regex), text, matchedCommand.clockCreation && useWindowsClock && !localClock && !isLinux);
                }
            }
        });
    }

    if (aiEnabled && (navigator.onLine || isLoopback(aiApiUrl))) {
        cortanaItems.push({
            type: 'cortana',
            title: localize('Ask AI about "{query}"', { query }),
            subtitle: isLoopback(aiApiUrl) ? localize('Use your local AI server') : navigator.onLine ? localize('Get an AI-generated answer') : localize('Requires internet connection'),
            icon: PANEL_ICONS.cortana,
            action: () => {
                lastQuery = query;
                isBusy = true;
                setStateActive();
                anim.goToState(AnimationState.THINKING);
                resultsDisplay.innerHTML = '';
                const p = document.createElement('p');
                p.className = 'fade-in-item';
                p.textContent = localize('Thinking...');
                resultsDisplay.appendChild(p);
                playCue(requestSound);
                requestAIAnswer(query);
            }
        });
    }

    if (navigator.onLine) cortanaItems.push({
        type: 'web',
        title: localize('Search for "{query}"', { query }),
        subtitle: localize('Search the web with Cortana'),
        icon: PANEL_ICONS.cortana,
        action: () => {
            lastQuery = query;
            isBusy = true;
            setStateActive();
            anim.goToState(AnimationState.THINKING);
            resultsDisplay.innerHTML = '';
            playCue(requestSound);
            performWebSearch(query);
        }
    });

    categories.push({ name: 'Cortana', items: cortanaItems });

    if (spoken && categories.some(group => group.items.length)) return categories;
    const [apps, files] = await Promise.all([
        !filter || filter === 'app' ? ipcRenderer.invoke('search-applications', query).catch(() => []) : [],
        !filter || ['file', 'folder', 'photo', 'video', 'music'].includes(filter) ? ipcRenderer.invoke('search-files', query, filter).catch(() => []) : [],
    ]);
    if (apps.length > 0) {
        categories.push({
            name: localize('Apps'),
            items: apps.slice(0, 6).map(name => ({
                type: 'app',
                title: name,
                subtitle: isLinux ? localize('Application') : localize('Desktop app'),
                icon: PANEL_ICONS.app,
                action: () => {
                    handleOpenApplication(name, true);
                }
            }))
        });
    }

    const settingsCatalog = isLinux ? [
        { name: localize('System Settings'), uri: 'settings' },
        { name: localize('File Manager'), uri: 'explorer' },
    ] : WINDOWS_SETTINGS;
    const matchingSettings = settingsCatalog.filter(s =>
        [s.name, localize(s.name)].some(name => name.toLowerCase().includes(lowerQuery))
    );
    if (matchingSettings.length > 0) {
        categories.push({
            name: localize('Settings'),
            items: matchingSettings.slice(0, 6).map(s => ({
                type: 'setting',
                title: localize(s.name),
                subtitle: isLinux ? localize('Desktop tools') : localize('Windows setting'),
                icon: PANEL_ICONS.setting,
                action: () => {
                    ipcRenderer.send('run-special-command', s.uri);
                }
            }))
        });
    }

    const mediaLabel = { photo: localize('Photos'), video: localize('Videos'), music: localize('Music') }[filter];
    for (const folder of [true, false]) {
        const items = files.filter(entry => !!entry.folder === folder);
        if (items.length) categories.push({
            name: folder ? localize('Folders') : mediaLabel || localize('Documents'),
            items: items.slice(0, 6).map(file => ({
                type: folder ? 'folder' : mediaLabel ? filter : 'file', title: file.name, subtitle: file.path,
                icon: folder ? 'folder' : PANEL_ICONS.file,
                action: () => ipcRenderer.send('open-path', file.path, 'open-application'),
            })),
        });
    }
    if ((!filter || filter === 'web') && !customActionItems.length && !matchedSkill && !matchedCommand)
        categories.suggestions = generateWebSuggestions(query).then(webResults);
    return categories;
}

function webResults(webSuggestions) {
    const categories = [];
    if (webSuggestions.length > 0) {
        categories.push({
            name: localize('Web'),
            items: webSuggestions.slice(0, 4).map(s => ({
                type: 'web',
                title: s,
                subtitle: localize('Search with Cortana'),
                icon: PANEL_ICONS.web,
                action: () => {
                    lastQuery = s;
                    isBusy = true;
                    setStateActive();
                    playCue(requestSound);
                    performWebSearch(s);
                }
            }))
        });
    }

    return categories;
}

function generateWebSuggestions(query) {
    return navigator.onLine ? ipcRenderer.invoke('search-suggestions', query).catch(()=>[]) : Promise.resolve([]);
}

function showSearchPanel(categories) {
    const query = searchBar.value.trim();
    searchPanelQuery = query;
    selectedPanelIndex = -1;
    allPanelItems = [];
    searchPanel.innerHTML = ''; searchPanel.scrollTop = 0;

    let globalIndex = 0;
    categories.forEach((cat, ci) => {
        const group = document.createElement('div');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-labelledby', `search-category-${ci}`);
        const header = document.createElement('div');
        header.className = 'search-panel-category';
        header.id = `search-category-${ci}`;
        header.textContent = cat.name;
        group.appendChild(header);
        searchPanel.appendChild(group);

        cat.items.forEach((item, ii) => {
            const el = document.createElement('div');
            el.className = 'search-panel-item';
            el.dataset.index = globalIndex;
            el.dataset.type = item.type;
            el.title = [item.title, item.subtitle].filter(Boolean).join('\n');
            el.id = `search-item-${globalIndex}`;
            el.setAttribute('role', 'option');

            const icon = document.createElement('div');
            icon.className = 'search-panel-item-icon';
            icon.setAttribute('aria-hidden', 'true');
            if (item.icon === 'cortana' || item.icon === 'web') {
                const img = document.createElement('img');
                img.src = searchIconPng;
                img.style.cssText = 'width:24px;height:24px;';
                icon.appendChild(img);
            } else if (item.icon === 'file') {
                const img = document.createElement('img');
                img.src = documentPng;
                img.style.cssText = 'width:24px;height:24px;';
                icon.appendChild(img);
            } else {
                icon.textContent = getIconChar(item.icon);
                if (item.type === 'app') loadApplicationIcon(icon, item.title);
            }

            const content = document.createElement('div');
            content.className = 'search-panel-item-content';

            const title = document.createElement('div');
            title.className = 'search-panel-item-title';
            title.textContent = item.title;

            const subtitle = document.createElement('div');
            subtitle.className = 'search-panel-item-subtitle';
            subtitle.textContent = item.subtitle;

            content.appendChild(title);
            content.appendChild(subtitle);
            el.appendChild(icon);
            el.appendChild(content);

            el.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (searchBar.value.trim() !== query) {
                    hideSearchPanel();
                    return;
                }
                clearTimeout(blurCleanupTimer);
                hideSearchPanel();
                clearSearchBar();
                item.action();
                searchIcon.src = cortanaIcon;
            });

            allPanelItems.push({ el, action: item.action });
            group.appendChild(el);
            globalIndex++;
        });
    });

    if (allPanelItems.length > 0 || query) {
        document.getElementById('search-panel-viewport').inert = false;
        searchPanel.inert = false; document.getElementById('app-container').classList.add('search-panel-open');
        searchPanel.classList.add('visible');
        searchBar.setAttribute('aria-expanded', 'true');
        selectedPanelIndex = allPanelItems.length ? 0 : -1;
        updatePanelSelection();
    } else {
        hideSearchPanel();
    }
}

async function loadApplicationIcon(icon, name) {
    try {
        const src = await ipcRenderer.invoke('get-application-icon', name);
        if (!src || !icon.isConnected) return;
        const image = new Image();
        image.alt = '';
        image.src = src;
        await image.decode();
        if (icon.isConnected) icon.replaceChildren(image);
    } catch {
        // Missing shortcuts and damaged icons keep the existing app glyph.
    }
}

function getIconChar(type) {
    switch (type) {
        case 'cortana': return '\uE721';
        case 'app': return '\uE74C';
        case 'folder': return '\uE8D5';
        case 'setting': return '\uE713';
        case 'file': return '\uE7C3';
        case 'web': return '\uE774';
        default: return '\uE73B';
    }
}

function setSearchFilter(filter) {
    searchFilter = filter;
    searchPanelQuery = '';
    searchBar.placeholder = localize('Type here to search');
    for (const button of document.querySelectorAll('button[data-filter]')) {
        const selected = button.dataset.filter === filter;
        button.setAttribute('aria-pressed', String(selected));
        if (selected) searchBar.placeholder = button.title;
    }
}

function hideSearchPanel() {
    ++searchPanelGeneration;
    searchPanelQuery = '';
    if (searchFilter) setSearchFilter('');
    document.getElementById('search-panel-viewport').inert = true;
    searchPanel.inert = true; document.getElementById('app-container').classList.remove('search-panel-open');
    searchPanel.classList.remove('visible');
    searchBar.setAttribute('aria-expanded', 'false');
    searchBar.removeAttribute('aria-activedescendant');
    allPanelItems = [];
    selectedPanelIndex = -1;
}

function onSearchKeyDown(event) {
    if (event.isComposing) return;
    // Never submit a filtered query to a fallback while local results are still pending.
    if (event.key === 'Tab' && event.shiftKey && searchPanel.classList.contains('visible')) {
        event.preventDefault();
        const filters = document.getElementById('search-filters');
        (filters.querySelector('[aria-pressed="true"]') || filters.querySelector('button')).focus();
        return;
    }
    if (searchFilter) {
        if (event.key === 'Escape') {
            event.preventDefault(); hideSearchPanel(); clearSearchBar(); return;
        }
        if (event.key === 'Enter' && (searchPanelQuery !== searchBar.value.trim() || selectedPanelIndex < 0)) {
            event.preventDefault(); return;
        }
    }
    if (event.key === 'Enter' && allPanelItems.length && searchPanelQuery !== searchBar.value.trim()) hideSearchPanel();
    if (allPanelItems.length === 0) {
        if (event.key === 'Enter') {
            event.preventDefault();
            onSearch();
        }
        return;
    }

    switch (event.key) {
        case 'ArrowDown':
            event.preventDefault();
            selectedPanelIndex = Math.min(selectedPanelIndex + 1, allPanelItems.length - 1);
            updatePanelSelection();
            break;

        case 'ArrowUp':
            event.preventDefault();
            selectedPanelIndex = Math.max(selectedPanelIndex - 1, -1);
            updatePanelSelection();
            break;

        case 'Enter':
            event.preventDefault();
            searchBar.blur();
            clearTimeout(blurCleanupTimer);
            const enterIndex = selectedPanelIndex;
            const enterItems = allPanelItems;
            hideSearchPanel();
            if (enterIndex >= 0 && enterIndex < enterItems.length) {
                clearSearchBar();
                enterItems[enterIndex].action();
                searchIcon.src = cortanaIcon;
            } else {
                onSearch();
            }
            break;

        case 'Escape':
            event.preventDefault();
            hideSearchPanel();
            clearSearchBar();
            searchBar.placeholder = localize('Type here to search');
            setStateIdle();
            break;
    }
}

function updatePanelSelection() {
    const selected = allPanelItems[selectedPanelIndex];
    if (selected) searchBar.setAttribute('aria-activedescendant', selected.el.id);
    else searchBar.removeAttribute('aria-activedescendant');
    allPanelItems.forEach((item, index) => {
        item.el.setAttribute('aria-selected', String(index === selectedPanelIndex));
        if (index === selectedPanelIndex) {
            item.el.classList.add('selected');
            const top=item.el.offsetTop, bottom=top+item.el.offsetHeight;
            if(top<searchPanel.scrollTop)searchPanel.scrollTop=top;
            else if(bottom>searchPanel.scrollTop+searchPanel.clientHeight)searchPanel.scrollTop=bottom-searchPanel.clientHeight;
        } else {
            item.el.classList.remove('selected');
        }
    });
}

function renderSpeechErrors() {
    if (!speechErrorLogEl) return;
    if (speechDiagnostics.errors.length === 0) {
        speechErrorLogEl.textContent = localize('None');
        return;
    }
    speechErrorLogEl.innerHTML = '';
    speechDiagnostics.errors.forEach(entry => {
        const p = document.createElement('div');
        p.textContent = entry;
        speechErrorLogEl.appendChild(p);
    });
}

// Status values stay English in speechDiagnostics; literal keys here let the extractor see them.
function speechStatusLabel(status) {
    return {
        Idle: localize('Idle'), Error: localize('Error'), Listening: localize('Listening'),
        'Listening locally': localize('Listening locally'), 'Starting local speech': localize('Starting local speech'),
        Recognised: localize('Recognised'),
    }[status] ?? status;
}

function setSpeechDiagnosticStatus(status) {
    speechDiagnostics.status = status;
    if (speechStatusEl) speechStatusEl.textContent = speechStatusLabel(status);
}

function recordSpeechEvent(text) {
    speechDiagnostics.lastEvent = `${new Date().toLocaleTimeString(CortanaI18n.locale())} - "${text}"`;
    if (speechLastEventEl) speechLastEventEl.textContent = speechDiagnostics.lastEvent;
}

function recordSpeechError(message) {
    speechDiagnostics.errors.unshift(`${new Date().toLocaleTimeString(CortanaI18n.locale())} - ${message}`);
    speechDiagnostics.errors = speechDiagnostics.errors.slice(0, 5);
    renderSpeechErrors();
}

let recognitionEngine = 'sherpa-onnx', recognitionMode = 'dictation', speechInputDeviceId = '', speechInputDeviceLabel = '';
let onlineSpeechConsent = false, lastSpeechInputLabel = '';
let localSpeechDevices = [], localSpeechInputRefresh = 0, speechSettingsRevision = 0;
let speechActive = false;
let speechCaptureState = { active: false, kind: 'idle', inputLabel: '' };
let voiceReplyRoutingHold = false;
let voiceReplyHoldInput = '';
let voiceReplyHoldTimer = null;

function clearVoiceReplyHoldTimer() {
    clearTimeout(voiceReplyHoldTimer);
    voiceReplyHoldTimer = null;
}

function releaseVoiceReplyHold() {
    clearVoiceReplyHoldTimer();
    if (!voiceReplyRoutingHold && !voiceReplyHoldInput) return;
    voiceReplyRoutingHold = false;
    voiceReplyHoldInput = '';
    syncSpeakerCaptureState();
}

function syncSpeakerCaptureState() {
    const active = speechCaptureState.active || voiceReplyRoutingHold;
    const inputLabel = speechCaptureState.inputLabel || voiceReplyHoldInput || (recognitionEngine === 'sherpa-onnx' ? speechInputDeviceLabel : '');
    speakerOutput.setActiveInput(inputLabel);
    speakerOutput.setMicActive(active);
    if (settingsContainer?.classList?.contains('visible')) renderSpeakerOptions();
}

function resetCaptureRouting({ keepReplyHold = false } = {}) {
    speechCaptureState = { active: false, kind: 'idle', inputLabel: '' };
    if (!keepReplyHold) {
        clearVoiceReplyHoldTimer();
        voiceReplyRoutingHold = false;
        voiceReplyHoldInput = '';
    }
    syncSpeakerCaptureState();
}

ipcRenderer.on('speech-capture-state', (_event, state) => {
    const wasActive = speechCaptureState.active;
    const prevInputLabel = speechCaptureState.inputLabel;
    const currentMatch = speakerOutput.resolution().match;
    const wasHandsFreeRouted = wasActive && (currentMatch === 'companion-handsfree' || currentMatch.startsWith('listening-'));
    const nextActive = state?.active === true;
    speechCaptureState = {
        active: nextActive,
        kind: typeof state?.kind === 'string' ? state.kind : 'idle',
        inputLabel: typeof state?.inputLabel === 'string' ? state.inputLabel : '',
    };
    if (nextActive) {
        clearVoiceReplyHoldTimer();
        voiceReplyRoutingHold = false;
        voiceReplyHoldInput = '';
    } else if (wasHandsFreeRouted && speechActive) {
        voiceReplyRoutingHold = true;
        voiceReplyHoldInput = prevInputLabel;
        clearVoiceReplyHoldTimer();
        voiceReplyHoldTimer = setTimeout(releaseVoiceReplyHold, 15000);
    }
    syncSpeakerCaptureState();
});

function applySavedSpeechPreferences(settings) {
    recognitionEngine = settings.recognitionEngine === 'winrt' ? 'winrt' : 'sherpa-onnx';
    recognitionMode = settings.recognitionMode || 'dictation';
    speechInputDeviceId = settings.speechInputDeviceId || '';
    speechInputDeviceLabel = settings.speechInputDeviceLabel || '';
    syncSpeakerCaptureState();
}

async function refreshSavedSpeechPreferences(result, revision) {
    if (revision !== speechSettingsRevision) return;
    try {
        const saved = await ipcRenderer.invoke('get-settings');
        if (revision !== speechSettingsRevision) return;
        applySavedSpeechPreferences(saved);
        lastSpeechInputLabel = '';
        updateSpeechEngineControls();
        if (result.success) await refreshLocalSpeechInputs();
    } catch (error) {
        if (revision !== speechSettingsRevision) return;
        console.error('[speech] Preference refresh failed:', error.message);
        const feedback = document.getElementById('settings-save-error');
        feedback.textContent = result.success ? localize('Your preference was saved, but Voice settings could not refresh. Close and reopen Settings.') :
            localize('Voice settings could not refresh after the failed save. Close and reopen Settings before using the microphone.');
        feedback.hidden = false;
        showSavedToast(result.success ? localize('Saved; refresh needed') : localize('Not saved'), true);
    }
}

// The app language's name, written in that language's interface (e.g. "Deutsch").
const speechLanguageName = () => new Intl.DisplayNames([CortanaI18n.locale()], { type: 'language' }).of(CortanaI18n.current());

function updateSpeechEngineControls() {
    const local = recognitionEngine === 'sherpa-onnx';
    // Windows' built-in command grammar is English, so other languages always use Windows dictation.
    const english = CortanaI18n.current() === 'en';
    document.querySelector('#recognition-mode-select option[value="commands"]').disabled = !english;
    const windowsHint = document.getElementById('windows-speech-language-hint');
    windowsHint.hidden = local || english;
    windowsHint.textContent = english ? '' : localize('Windows recognition uses the Windows speech language. Set it to {language} in Windows Settings > Time & language > Speech. Built-in commands are only available in English, so Windows recognition uses online dictation.', { language: speechLanguageName() });
    document.getElementById('local-speech-settings').hidden = !local;
    const windowsMicHint = document.getElementById('windows-mic-hint');
    if (windowsMicHint) windowsMicHint.hidden = local;
    document.getElementById('hey-cortana-toggle').disabled = false;
    document.getElementById('online-speech-warning').style.display =
        !local && (recognitionMode === 'dictation' || !english) && !onlineSpeechConsent ? 'flex' : 'none';
    if (!local) ++localSpeechInputRefresh;
    else void refreshSpeechModelStatus();
}

// Other app languages need the downloadable speech model; nothing downloads without a click.
let speechModelDownloading = false;
let speechModelInvalid = false;
let speechModelMoving = false;
async function refreshSpeechModelStatus(error = '') {
    const block = document.getElementById('speech-model-download');
    const location = document.getElementById('speech-model-location');
    if (CortanaI18n.current() === 'en') {
        block.hidden = true;
        if (location) location.hidden = true;
        return;
    }
    let status;
    try { status = await ipcRenderer.invoke('get-speech-model-status'); }
    catch (failure) { console.error('[speech] Model status failed:', failure.message); return; }
    const language = speechLanguageName();
    const size = new Intl.NumberFormat(CortanaI18n.locale()).format(Math.round(status.size / 1e6));
    speechModelDownloading = status.downloading;
    speechModelMoving = Boolean(status.moving);
    const available = status.available && !speechModelInvalid;
    block.hidden = available && !status.downloading;
    document.getElementById('speech-model-progress').hidden = !status.downloading;
    document.getElementById('speech-model-cancel-button').hidden = !status.downloading;
    const button = document.getElementById('speech-model-download-button');
    button.hidden = status.downloading;
    button.disabled = speechModelMoving;
    button.textContent = localize('Download speech model for {language} ({size} MB)', { language, size });
    if (location) {
        location.hidden = false;
        const pathEl = document.getElementById('speech-model-path');
        const changeBtn = document.getElementById('speech-model-folder-button');
        const resetBtn = document.getElementById('speech-model-reset-folder-button');
        pathEl.textContent = status.directory ? localize('Storage folder: {path}', { path: status.directory }) : '';
        changeBtn.disabled = speechModelDownloading || speechModelMoving;
        resetBtn.hidden = !status.customDirectory;
        resetBtn.disabled = speechModelDownloading || speechModelMoving;
    }
    document.getElementById('local-speech-model-status').textContent = error ||
        (speechModelMoving ? localize('Moving the speech model to the selected folder...') :
            status.downloading ? localize('Downloading the speech model for {language}. You can keep using Cortana.', { language }) :
                available ? localize('Speech model for {language} installed. Checksums are verified before listening.', { language }) :
                    localize('Voice commands in {language} need a speech model ({size} MB). It downloads once from Hugging Face, then recognition works offline. Typed commands work without it.', { language, size }));
}

async function changeSpeechModelDir(reset = false) {
    if (speechModelDownloading || speechModelMoving) return;
    speechModelMoving = true;
    await refreshSpeechModelStatus(reset
        ? localize('Updating speech model folder...')
        : '');
    let result;
    try {
        result = await ipcRenderer.invoke('select-speech-model-dir', { reset });
    } catch {
        result = { success: false, error: localize('Could not change the speech model folder. Try again.') };
    }
    speechModelMoving = false;
    if (result?.cancelled) {
        await refreshSpeechModelStatus();
        return;
    }
    if (!result?.success) {
        await refreshSpeechModelStatus(result?.error || localize('Could not change the speech model folder. Try again.'));
        return;
    }
    if (result.moved) {
        await refreshSpeechModelStatus(localize('Speech model moved to the new folder.'));
    } else if (result.reused) {
        await refreshSpeechModelStatus(localize('Using the speech model already in that folder.'));
    } else {
        await refreshSpeechModelStatus();
    }
    showSavedToast();
}

async function downloadSpeechModel() {
    if (speechModelDownloading) return;
    speechModelDownloading = true;
    const progress = document.getElementById('speech-model-progress');
    progress.value = 0;
    const pending = ipcRenderer.invoke('download-speech-model', CortanaI18n.current());
    await refreshSpeechModelStatus();
    // The download button hides while it runs; keep keyboard focus on the visible control.
    const cancel = document.getElementById('speech-model-cancel-button');
    if (document.activeElement?.id === 'speech-model-download-button' && !cancel.hidden) cancel.focus();
    let result;
    try { result = await pending; }
    catch (error) { result = { success: false, error: localize('The speech model could not be downloaded. Check your internet connection and free disk space, then try again.') }; }
    speechModelDownloading = false;
    if (result.success) speechModelInvalid = false;
    const refocus = document.activeElement === cancel;
    await refreshSpeechModelStatus(result.success || result.cancelled ? '' : result.error);
    if (refocus && !result.success) document.getElementById('speech-model-download-button').focus();
}

async function refreshLocalSpeechInputs() {
    if (recognitionEngine !== 'sherpa-onnx') return;
    const generation = ++localSpeechInputRefresh;
    const select = document.getElementById('speech-input-select');
    const status = document.getElementById('speech-input-status');
    const model = document.getElementById('local-speech-model-status');
    select.disabled = true;
    status.textContent = localize('Checking microphones...');
    try {
        const result = await ipcRenderer.invoke('get-local-speech-inputs');
        if (generation !== localSpeechInputRefresh || recognitionEngine !== 'sherpa-onnx') return;
        if (!result.success) { status.textContent = result.error; return; }
        localSpeechDevices = result.inputs;
        select.replaceChildren(new Option(isLinux ? localize('System default') : localize('Windows default'), ''));
        for (const [index, device] of localSpeechDevices.entries()) {
            select.add(new Option(device.label || localize('Microphone {number}', { number: index + 1 }), device.id));
        }
        const missing = speechInputDeviceId && !localSpeechDevices.some(device => device.id === speechInputDeviceId);
        if (missing) select.add(new Option(speechInputDeviceLabel ? localize('{device} (unavailable)', { device: speechInputDeviceLabel }) : localize('Saved microphone (unavailable)'), speechInputDeviceId));
        select.value = speechInputDeviceId;
        status.textContent = missing ? localize('Your saved microphone is unavailable. Choose another input or reconnect it.') :
            localSpeechDevices.length ? localize('Microphone selection applies to local speech only.') : isLinux ? localize('No microphones are available. Check your system sound settings.') : localize('No microphones are available. Check Windows Sound settings.');
        if (CortanaI18n.current() === 'en') model.textContent = result.modelAvailable ? (result.wakeModelAvailable ?
            localize('English recognition and wake models installed. Checksums are verified before listening.') :
            localize('English recognition model installed. Run npm run speech:prepare to add the local wake model.')) :
            localize('The English model is missing or incomplete. Source builds: run npm run speech:prepare. Installed copies: repair the installation.');
        select.disabled = false;
        await refreshSpeechDiagnostics();
    } catch (error) {
        if (generation !== localSpeechInputRefresh) return;
        status.textContent = localize('Could not list microphones. Try Refresh microphones again.');
        console.error('[speech] Input inventory failed:', error.message);
    } finally {
        if (generation === localSpeechInputRefresh && recognitionEngine === 'sherpa-onnx') select.disabled = false;
    }
}

async function refreshSpeechDiagnostics() {
    let deviceLabel = localize('Default input device');
    if (recognitionEngine === 'sherpa-onnx') {
        const input = localSpeechDevices.find(device => speechInputDeviceId ? device.id === speechInputDeviceId : device.isDefault);
        deviceLabel = lastSpeechInputLabel || input?.label || (speechInputDeviceId ? localize('Saved local microphone') : isLinux ? localize('System default microphone') : localize('Windows default microphone'));
    } else try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const defaultInput =
            devices.find(d => d.kind === 'audioinput' && d.deviceId === 'default') ||
            devices.find(d => d.kind === 'audioinput');
        if (defaultInput && defaultInput.label) {
            deviceLabel = defaultInput.label.replace(/^default\s*-\s*/i, '');
        }
    } catch (_) {}
    if (speechDeviceEl) {
        speechDeviceEl.textContent = deviceLabel;
        speechDeviceEl.title = deviceLabel;
    }
    if (speechStatusEl) speechStatusEl.textContent = speechStatusLabel(speechDiagnostics.status);
    if (speechLastEventEl) speechLastEventEl.textContent = speechDiagnostics.lastEvent;
    renderSpeechErrors();
}

let speakerDevices = null;
let speakerRefresh = 0;
let listeningSpeakerDeviceLabel = '';

function renderSpeakerOptions() {
    const select = document.getElementById('speaker-select');
    const status = document.getElementById('speaker-status');
    const listeningSelect = document.getElementById('listening-speaker-select');
    const listeningStatus = document.getElementById('listening-speaker-status');
    const devices = speakerDevices || [];
    const selected = speakerOutput.selected;
    const missing = selected && !devices.some(device => device.deviceId === selected);
    select.replaceChildren(new Option(isLinux ? localize('System default') : localize('Windows default'), ''));
    for (const [index, device] of devices.entries()) {
        select.add(new Option(device.label || localize('Speaker {number}', { number: index + 1 }), device.deviceId));
    }
    if (missing) select.add(new Option(localize('{device} (unavailable)', { device: speakerOutput.selectedLabel || localize('Saved speaker') }), selected));
    select.value = selected;
    const resolved = speakerOutput.resolution();
    status.textContent = speakerDevices === null ? '' :
        resolved.match === 'fallback' ? isLinux ? localize('Saved speaker is unavailable. Cortana is using System default.') : localize('Saved speaker is unavailable. Cortana is using Windows default.') :
        resolved.match === 'companion-handsfree' && resolved.device?.label ? localize('Using headset hands-free output ({device}) while listening.').replace('{device}', resolved.device.label) :
        resolved.match === 'companion' && resolved.device?.label ? localize('Using matching headset output ({device}).').replace('{device}', resolved.device.label) : '';
    status.hidden = !status.textContent;

    if (listeningSelect) {
        const listeningSelected = speakerOutput.listeningSelected;
        const listeningMissing = listeningSelected && !devices.some(device => device.deviceId === listeningSelected);
        listeningSelect.replaceChildren(new Option(localize('Automatic (match speaker)'), ''));
        for (const [index, device] of devices.entries()) {
            listeningSelect.add(new Option(device.label || localize('Speaker {number}', { number: index + 1 }), device.deviceId));
        }
        if (listeningMissing) listeningSelect.add(new Option(localize('{device} (unavailable)').replace('{device}', listeningSpeakerDeviceLabel || localize('Saved listening speaker')), listeningSelected));
        listeningSelect.value = listeningSelected;
        listeningStatus.textContent = speakerDevices === null ? '' :
            listeningMissing ? localize('Saved listening speaker is unavailable. Falling back to your primary speaker.') : '';
        listeningStatus.hidden = !listeningStatus.textContent;
    }
}

function applySpeakerDevices(devices) {
    speakerDevices = CortanaAudioDevicePolicy.speakersFrom(devices);
    speakerOutput.updateDevices(devices);
    if (settingsContainer.classList.contains('visible')) renderSpeakerOptions();
}

async function refreshSpeakerDevices() {
    const generation = ++speakerRefresh;
    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (generation === speakerRefresh) applySpeakerDevices(devices);
    } catch (_) {
        if (generation !== speakerRefresh || speakerDevices !== null) return;
        const status = document.getElementById('speaker-status');
        status.textContent = localize('Could not read available speakers. Reopen Settings to try again.');
        status.hidden = false;
    }
}

async function onSpeakerChanged(event) {
    const select = event.target;
    const id = select.value;
    const label = id ? (speakerDevices?.find(device => device.deviceId === id)?.label || '') : '';
    const hadFocus = document.activeElement === select;
    select.disabled = true;
    const result = await saveSettingsPatch({ speakerDeviceId: id, speakerDeviceLabel: label });
    if (result.success) speakerOutput.select(id, label);
    select.disabled = false;
    renderSpeakerOptions();
    if (hadFocus && document.activeElement === document.body && select.getClientRects().length) {
        select.focus({ preventScroll: true });
    }
}

async function onListeningSpeakerChanged(event) {
    const select = event.target;
    const id = select.value;
    const label = id ? (speakerDevices?.find(device => device.deviceId === id)?.label || '') : '';
    const hadFocus = document.activeElement === select;
    select.disabled = true;
    const result = await saveSettingsPatch({ listeningSpeakerDeviceId: id, listeningSpeakerDeviceLabel: label });
    if (result.success) {
        listeningSpeakerDeviceLabel = label;
        speakerOutput.selectListening(id, label);
    }
    select.disabled = false;
    renderSpeakerOptions();
    if (hadFocus && document.activeElement === document.body && select.getClientRects().length) {
        select.focus({ preventScroll: true });
    }
}

function renderHeadsetButtonStatus(status) {
    const el = document.getElementById('headset-button-status');
    if (!el || !status) return;
    if (!status.enabled) {
        el.textContent = status.fallbackKey ?
            localize('Headset button listening is off. Fallback key ({key}) is paused.', { key: formatShortcut(status.fallbackKey) }) :
            localize('Headset assistant button listening is off.');
        return;
    }
    const parts = [];
    if (status.fallbackError) parts.push(status.fallbackError);
    else if (status.fallbackActive) parts.push(localize('Fallback active: {key}', { key: formatShortcut(status.fallbackKey) }));
    if (status.ofonoActive) parts.push(localize('oFono Bluetooth HFP listener active'));
    else parts.push(localize('Listening for the assistant button'));
    if (status.rfcommEnabled) {
        if (status.rfcommDevices?.length) parts.push(localize('Connected to {device}', { device: status.rfcommDevices.join(', ') }));
        else if (status.rfcommState === 'in-use') parts.push(localize('The hands-free profile is in use.'));
        else if (status.rfcommError) parts.push(localize(status.rfcommError));
        else if (status.rfcommActive) parts.push(localize('Waiting for a Bluetooth headset'));
        else parts.push(localize('Bluetooth listener unavailable'));
    }
    el.textContent = parts.join(' • ');
}

async function refreshRfcommUndo() {
    const button = document.getElementById('headset-rfcomm-revert');
    const action = isLinux ? 'linux-status' : 'win32-etw-status';
    const state = await ipcRenderer.invoke('headset-rfcomm-setup', action).catch(() => null);
    button.hidden = !state?.configured;
    if (!isLinux) {
        const etwButton = document.getElementById('headset-etw-setup');
        if (etwButton) etwButton.hidden = Boolean(state?.configured);
    }
}

function rfcommUndoMessage(stereoAvailable) {
    if (stereoAvailable == null) return localize('Setup undone.');
    return stereoAvailable
        ? localize('Setup undone. Stereo playback is available.')
        : localize('Setup undone. If stereo playback or the microphone is missing, disconnect and reconnect your headphones.');
}

async function showSettingsUI() {
    if (firstRun?.saving) return;
    if (isViewingAboutMe() && hasUnsavedAccountChanges()) {
        showUnsavedChangesAlert(() => { void showSettingsUI(); });
        return;
    }
    firstRun?.suspend();
    ++assistantRequestGeneration; searchResultsActive = false;
    const alreadyOpen = settingsContainer.classList.contains('visible');
    closeNotebook({ immediate: true, switching: true });
    _stopSpeechFromOutside?.();
    cancelSpeechOutput();
    resetSearchInput();
    animationContainer.style.display = 'none';
    reminderContainer.classList.remove('visible');
    ipcRenderer.send('set-settings-visibility', true);

    setNavigationPage('settings');
    document.querySelector('.settings-main-content').style.display = 'block';
    customActionFormContainer.classList.remove('visible');
    if (!alreadyOpen) showPane(settingsContainer);
    refreshVisualActivity();

    searchBar.disabled = true;
    searchBar.placeholder = localize('Type here to search');
    isBusy = false;
    document.getElementById('settings-back-btn').focus({ preventScroll: true });
    if (ttsEngine === 'edge') loadEdgeVoices().catch(error => console.warn('Voice list could not be loaded:', error.message));
    // Controls already reflect startup settings and their change handlers.
    // Rebuilding them on navigation changed layout during the entrance.
    const startupRevision = startupChangeRevision;
    renderSpeakerOptions();
    await Promise.all([
        refreshSpeechDiagnostics(),
        refreshSpeakerDevices(),
        refreshLocalSpeechInputs(),
        refreshRfcommUndo(),
        ipcRenderer.invoke('get-headset-button-status').then(renderHeadsetButtonStatus).catch(() => {}),
    ]);
    if (!startupToggle.disabled && startupRevision === startupChangeRevision) {
        try { const state = await ipcRenderer.invoke('get-settings');
            if (!startupToggle.disabled && startupRevision === startupChangeRevision) { startupToggle.checked = state.openAtLogin; startupWarning.textContent = state.startupStatus?.error || localize('Open Cortana yourself to receive reminders when startup is off.'); startupWarning.style.display = state.openAtLogin && !state.startupStatus?.error ? 'none' : 'block'; }
        } catch (_) {}
    }
}

function closeSettings(silent = false, { switching = false, immediate = silent } = {}) {
    resolvePendingConfirm(false);
    if (!settingsContainer.classList.contains('visible')) {
        if (immediate) hidePane(settingsContainer, true);
        return;
    }
    hidePane(settingsContainer, immediate);
    if (!switching) {
        ipcRenderer.send('set-settings-visibility', false);
        setNavigationPage('home');
        searchBar.disabled = false;
        searchBar.placeholder = localize('Type here to search');
    }
    refreshVisualActivity();
    animationContainer.style.display = '';
    if (!silent) {
        setStateIdle({ refreshGreeting: true });
        settingsBtn.focus({ preventScroll: true });
    }
    if (!switching && firstRunNeeded) void openFirstRun({ resume: true });
}

function hexToHsl(H) {
    const shorthandRegex = /^#?([a-f\d])([a-f\d])([a-f\d])$/i;
    H = H.replace(shorthandRegex, (m, r, g, b) => r + r + g + g + b + b);

    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(H);
    if (!result) return { h: 207, s: 82, l: 42 };

    let r = parseInt(result[1], 16);
    let g = parseInt(result[2], 16);
    let b = parseInt(result[3], 16);

    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h, s, l = (max + min) / 2;

    if (max === min) {
        h = s = 0;
    } else {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
            case r: h = (g - b) / d + (g < b ? 6 : 0); break;
            case g: h = (b - r) / d + 2; break;
            case b: h = (r - g) / d + 4; break;
        }
        h /= 6;
    }

    h = Math.round(h * 360);
    s = +(s * 100).toFixed(1);
    l = +(l * 100).toFixed(1);

    return { h, s, l };
}

function updateGreetingUI() {
    const mode = idleGreetingModeSelect.value;
    specificGreetingContainer.style.display = (mode === 'specific') ? 'block' : 'none';
    customGreetingContainer.style.display = (mode === 'custom') ? 'block' : 'none';
}

function updateCloseButton(closeToTray) {
    const button = document.getElementById('close-btn');
    const text = closeToTray ? localize('Dismiss Cortana') : localize('Close Cortana');
    button.title = text;
    button.setAttribute('aria-label', text);
}

function setupAssistantShortcutCapture() {
    const button = document.getElementById('assistant-hotkey');
    const clear = document.getElementById('clear-assistant-hotkey');
    const status = document.getElementById('assistant-hotkey-status');
    let recording = null;

    function stopRecording() {
        if (!recording) return;
        button.textContent = recording.label;
        status.textContent = recording.status;
        button.setAttribute('aria-pressed', 'false');
        recording = null;
        ipcRenderer.send('set-assistant-shortcut-recording', false);
    }

    async function applyShortcut(accelerator) {
        stopRecording();
        button.disabled = clear.disabled = true;
        try {
            const result = await ipcRenderer.invoke('set-assistant-hotkey', accelerator);
            if (!result.success) { status.textContent = result.error; return; }
            const label = formatShortcut(result.accelerator);
            button.textContent = label || localize('Record shortcut');
            status.textContent = label ? localize('Active: {shortcut}', { shortcut: label }) : localize('Shortcut disabled');
            showSavedToast();
        } catch (_) { status.textContent = localize('Could not apply this shortcut. Try again.'); }
        finally { button.disabled = clear.disabled = false; }
    }

    button.onclick = () => {
        if (recording) { stopRecording(); return; }
        recording = { label: button.textContent, status: status.textContent };
        button.setAttribute('aria-pressed', 'true');
        button.textContent = localize('Press shortcut keys');
        status.textContent = localize('Press a combination such as Ctrl+Shift+C, or Esc to cancel.');
        button.focus();
        ipcRenderer.send('set-assistant-shortcut-recording', true);
    };
    button.onblur = stopRecording;
    window.addEventListener('blur', stopRecording);
    ipcRenderer.on('assistant-shortcut-captured', (_event, accelerator) => {
        if (!recording || !accelerator) return;
        void applyShortcut(accelerator);
    });
    ipcRenderer.on('assistant-shortcut-reused', () => {
        if (!recording) return;
        stopRecording();
        showSavedToast();
    });
    button.onkeydown = event => {
        if (!recording || event.key === 'Tab') return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Escape') { stopRecording(); return; }
        const accelerator = CortanaShortcuts.captureShortcut(event);
        if (accelerator) void applyShortcut(accelerator);
    };
    clear.onclick = () => void applyShortcut('');
}

function applyOrbSkin(skin) {
    document.getElementById('orb-skin').value = skin;
    for (const manager of [anim, notebookAnim, collectionAnim]) manager?.setSkin(skin);
}

async function loadAndApplySettings() {
    const settings = await ipcRenderer.invoke('get-settings');
    firstRunNeeded = settings.firstRunComplete === false;
    additionalTour = settings.firstRunRelease === 'tour-v2-pending';
    applyHomeSuggestions(settings.showHomeSuggestions !== false);
    applySidebarAccent(settings.useSidebarAccent === true);
    useListeningLetters = settings.useListeningLetters === true;
    document.getElementById('listening-letters').checked = useListeningLetters;
    applySavedSpeechPreferences(settings);
    document.getElementById('recognition-mode-select').value = recognitionEngine === 'sherpa-onnx' ? 'local' : recognitionMode;
    listeningSounds = settings.listeningSounds !== false;
    document.getElementById('listening-sounds-toggle').checked = listeningSounds;
    document.getElementById('close-to-tray-toggle').checked = settings.closeToTray !== false;
    updateCloseButton(settings.closeToTray !== false);
    document.getElementById('hotkey-listen-toggle').checked = settings.hotkeyStartsListening === true;
    document.getElementById('assistant-hotkey').textContent = formatShortcut(settings.assistantHotkey) || localize('Record shortcut');
    const hotkey = await ipcRenderer.invoke('get-hotkey-status');
    document.getElementById('assistant-hotkey-status').textContent = hotkey.accelerator ? localize('Active: {shortcut}', { shortcut: formatShortcut(hotkey.accelerator) }) : hotkey.configured ? localize('Configured shortcut could not be registered; choose another.') : localize('Shortcut disabled');
    preferredVoiceName = settings.preferredVoice;
    listeningSpeakerDeviceLabel = settings.listeningSpeakerDeviceLabel || '';
    speakerOutput.select(settings.speakerDeviceId || '', settings.speakerDeviceLabel || '');
    speakerOutput.selectListening(settings.listeningSpeakerDeviceId || '', listeningSpeakerDeviceLabel);
    ipcRenderer.invoke('get-speech-capabilities').then(capabilities => {
        if (!capabilities || speechCaptureState.active) return;
        if (capabilities.captureActive) {
            speechCaptureState = {
                active: true,
                kind: capabilities.state || 'wake',
                inputLabel: capabilities.captureInputLabel || '',
            };
        }
        syncSpeakerCaptureState();
    }).catch(() => {});
    document.getElementById('headset-button-toggle').checked = settings.headsetAssistantButton !== false;
    document.getElementById('headset-rfcomm-toggle').checked = settings.headsetRfcommHfp === true;
    document.getElementById('headset-fallback-select').value = settings.headsetFallbackTrigger || '';
    ipcRenderer.invoke('get-headset-button-status').then(renderHeadsetButtonStatus).catch(() => {});
    document.getElementById('ring-until-dismissed').checked = settings.ringUntilDismissed === true;
    useWindowsClock = !isLinux && settings.useWindowsClock !== false;
    const windowsClockToggle = document.getElementById('windows-clock-toggle');
    if (windowsClockToggle) windowsClockToggle.checked = useWindowsClock;

    startupToggle.checked = settings.openAtLogin;
    startupToggle.disabled = settings.startupStatus?.supported === false;
    startupWarning.textContent = settings.startupStatus?.error || settings.startupStatus?.message ||
        localize('Open Cortana yourself to receive reminders when startup is off.');
    startupWarning.style.display = !settings.openAtLogin || startupToggle.disabled || settings.startupStatus?.error ? 'block' : 'none';

    currentSearchEngine = settings.searchEngine;
    searchEngineSelect.value = settings.searchEngine;


    isMovableMode = settings.isMovable;
    movableToggle.checked = settings.isMovable;
    applyMovableModeStyles(settings.isMovable);
    
    themeColor = settings.themeColor || "#0078d7";
    suppressThemeInput = true;
    themeColorPicker.value = themeColor;
    suppressThemeInput = false;
    applyOrbSkin(settings.orbSkin || 'cortana');
    useWindowsAccent = !isLinux && settings.useWindowsAccent === true;
    useAccentToggle.checked = useWindowsAccent;

    if (useWindowsAccent) {
        themeColorPicker.disabled = true;
        const result = await ipcRenderer.invoke('get-accent-color');
        if (result.success) {
            const accentHex = result.color.replace('#', '');
            applyAccentColor('#' + accentHex.slice(0, 6));
            suppressThemeInput = true;
            themeColorPicker.value = themeColor;
            suppressThemeInput = false;
        } else {
            themeColorPicker.disabled = false;
            useAccentToggle.checked = false;
            useWindowsAccent = false;
            applyThemeColor(themeColor);
        }
    } else {
        themeColorPicker.disabled = false;
        applyThemeColor(themeColor);
    }

    pitch = settings.pitch || 1;
    pitchSlider.value = pitch;
    rate = settings.rate || 1;
    rateSlider.value = rate;

    useEverythingSearch = !isLinux && settings.useEverythingSearch === true;
    heyCortanaEnabled = settings.heyCortana === true;
    if (heyCortanaToggle) heyCortanaToggle.checked = heyCortanaEnabled;
    updateSpeechEngineControls();
    everythingPort = settings.everythingPort || 80;
    const everythingToggle = document.getElementById('everything-toggle');
    const everythingPortInput = document.getElementById('everything-port-input');
    if (everythingToggle) everythingToggle.checked = useEverythingSearch;
    if (everythingPortInput) everythingPortInput.value = everythingPort;
    const everythingPortContainer = document.getElementById('everything-port-container');
    if (everythingPortContainer) everythingPortContainer.style.display = useEverythingSearch ? 'block' : 'none';

    ttsEngine = settings.ttsEngine || 'system';
    edgeVoice = settings.edgeVoice || 'en-US-JennyNeural';
    ttsEngineSelect.value = ttsEngine;
    updateTtsEngineUI();

    // Voice inventory is only needed when Settings opens, never on the first-paint path.

    timeFormat = settings.timeFormat || 'auto';
    timeFormatSelect.value = timeFormat;
    document.getElementById('language-select').value = settings.language || 'auto';

    weatherUnits = settings.weatherUnits || 'metric';
    if (weatherUnitsSelect) weatherUnitsSelect.value = weatherUnits;

    idleGreetingMode = settings.idleGreetingMode || 'random';
    specificIdleGreeting = settings.specificIdleGreeting || "What's on your mind?";
    customIdleGreeting = settings.customIdleGreeting || '';
    idleGreetingModeSelect.value = idleGreetingMode;
    specificGreetingSelect.value = specificIdleGreeting;
    customGreetingInput.value = customIdleGreeting;
    updateGreetingUI();

    customActions = settings.customActions || [];
    renderCustomActions();
    
    // Load reminder sound setting
    if (settings.reminderSound) {
        reminderSound = settings.reminderSound;
        if (reminderSoundSettingInput) {
            reminderSoundSettingInput.value = settings.reminderSound;
        }
    } else {
        reminderSound = "notify.wav";
        if (reminderSoundSettingInput) {
            reminderSoundSettingInput.value = "notify.wav";
        }
    }

    aiApiUrl = settings.aiApiUrl || 'https://api.openai.com/v1/chat/completions';
    aiEnabled = settings.aiEnabled === true;
    aiToggle.checked = aiEnabled;
    openaiApiKeyInput.value = settings.openaiApiKey || '';
    aiModelInput.value = settings.aiModel || 'gpt-4o-mini';
    aiApiUrlInput.value = settings.aiApiUrl || 'https://api.openai.com/v1/chat/completions';
    aiSystemPromptInput.value = settings.aiSystemPrompt || '';

    let aiProvider = settings.aiProvider || '';
    if (!aiProvider) {
        const currentUrl = settings.aiApiUrl || '';
        const matchedPreset = Object.keys(AI_PRESETS).find(
            (key) => AI_PRESETS[key].url === currentUrl
        );
        if (matchedPreset) {
            aiProvider = matchedPreset;
        } else if (currentUrl) {
            aiProvider = 'custom';
        } else {
            aiProvider = '';
        }
    }
    aiPresetSelect.value = aiProvider;
    updateAIProviderUI(aiPresetSelect.value);

    updateAIUI();
}

function describeActionStep(step) {
    if (!step) return localize('Action');
    if (step.type === 'wait' && step.value) return localize('Wait {seconds}s', { seconds: step.value });
    if (step.type === 'cortana_command' && step.value) return localize('Command: {command}', { command: step.value });
    if (step.type === 'click_button' && step.value) return localize('Click "{button}"', { button: step.value });
    if (step.type === 'press_key' && step.value) return localize('Press {keys}', { keys: step.value });
    return actionNames[step.type] || localize('Action');
}

async function runCustomAction(item) {
    if (!item || !Array.isArray(item.actions) || item.actions.length === 0) return;
    if (item.condition) {
        const generation = assistantRequestGeneration;
        const [remindersList, notebookState] = await Promise.all([
            ipcRenderer.invoke('get-reminders').catch(() => []),
            ipcRenderer.invoke('get-notebook').catch(() => notebookData || {}),
        ]);
        if (generation !== assistantRequestGeneration) return;
        const matched = CortanaCustomActions.evaluateCondition(item.condition, {
            now: new Date(),
            reminders: remindersList,
            notebook: notebookState,
        });
        if (!matched) {
            if (item.elseSpeak) {
                displayAndSpeak(item.elseSpeak, onActionFinished, {}, false);
            } else {
                displayAndSpeak(localize("That action's condition wasn't met."), onActionFinished, {}, false);
            }
            return;
        }
    }
    executeActionSequence(item.actions);
}

function testCustomAction(item) {
    if (!item || !Array.isArray(item.actions) || item.actions.length === 0) return;
    closeSettings(true);
    ++assistantRequestGeneration;
    isBusy = true;
    setStateActive();
    clearTimeout(blurCleanupTimer);
    hideWebLink();
    resultsDisplay.innerHTML = '';
    playCue(requestSound);
    void runCustomAction(item);
}

function renderCustomActions() {
    customActionsList.innerHTML = '';
    if (customActionsSearchInput) {
        customActionsSearchInput.hidden = customActions.length < 4;
        if (customActions.length < 4) customActionsSearchInput.value = '';
    }
    const filter = (customActionsSearchInput?.value || '').trim().toLowerCase();
    const visibleItems = customActions
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => {
            if (!filter) return true;
            const phrases = CortanaCustomActions.getTriggers(item).join(' ').toLowerCase();
            const steps = (item.actions || []).map(a => `${a.type} ${a.value || ''}`).join(' ').toLowerCase();
            return phrases.includes(filter) || steps.includes(filter);
        });

    if (customActions.length === 0) {
        const emptyMessage = document.createElement('p');
        emptyMessage.className = 'no-items-message';
        emptyMessage.textContent = localize('No custom actions yet.');
        customActionsList.appendChild(emptyMessage);
    } else if (visibleItems.length === 0) {
        const emptyMessage = document.createElement('p');
        emptyMessage.className = 'no-items-message';
        emptyMessage.textContent = localize('No custom actions match your filter.');
        customActionsList.appendChild(emptyMessage);
    } else {
        visibleItems.forEach(({ item, index }) => {
            const isDisabled = item.enabled === false;
            const itemContainer = document.createElement('div');
            itemContainer.className = 'custom-action-list-item' + (isDisabled ? ' is-disabled' : '');

            const textContainer = document.createElement('div');
            textContainer.className = 'custom-action-text-container';

            const headerLine = document.createElement('div');
            headerLine.className = 'custom-action-header-line';

            const triggerSpan = document.createElement('span');
            triggerSpan.className = 'custom-action-trigger';
            triggerSpan.textContent = item.trigger;
            headerLine.appendChild(triggerSpan);

            const summaryParts = [item.actions.map(describeActionStep).join(' → ')];
            if (Array.isArray(item.aliases) && item.aliases.length > 0) {
                summaryParts.push(plural('+{count} alias', '+{count} aliases', item.aliases.length));
            }
            if (item.matchMode === 'exact') {
                summaryParts.push(localize('Exact match'));
            }
            if (item.condition) {
                summaryParts.push(localize('Conditional'));
            }
            if (isDisabled) {
                summaryParts.push(localize('Off'));
            }

            const summarySpan = document.createElement('span');
            summarySpan.className = 'custom-action-summary';
            summarySpan.textContent = summaryParts.join(' · ');
            if (Array.isArray(item.aliases) && item.aliases.length > 0) {
                summarySpan.title = item.aliases.join(', ');
            }

            const actionsContainer = document.createElement('div');
            actionsContainer.className = 'custom-action-item-actions';

            const testBtn = document.createElement('button');
            testBtn.type = 'button';
            testBtn.textContent = localize('Test');
            testBtn.className = 'reminder-action-btn';
            testBtn.setAttribute('aria-label', localize('Test action: {trigger}', { trigger: item.trigger }));
            testBtn.onclick = () => testCustomAction(item);

            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.textContent = localize('Edit');
            editBtn.className = 'reminder-action-btn';
            editBtn.setAttribute('aria-label', localize('Edit action: {trigger}', { trigger: item.trigger }));
            editBtn.onclick = () => showCustomActionForm({ index, data: item });

            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.textContent = localize('Delete');
            deleteBtn.className = 'reminder-action-btn delete';
            deleteBtn.setAttribute('aria-label', localize('Delete action: {trigger}', { trigger: item.trigger }));
            deleteBtn.onclick = async () => {
                deleteBtn.disabled = true;
                const result = await saveCustomActions(customActions.filter(action => action !== item));
                if (result.success) { renderCustomActions(); addCustomActionBtn.focus(); showSavedToast(); }
                else { deleteBtn.disabled = false; showSettingsError(result.error); }
            };

            textContainer.appendChild(headerLine);
            textContainer.appendChild(summarySpan);
            actionsContainer.appendChild(testBtn);
            actionsContainer.appendChild(editBtn);
            actionsContainer.appendChild(deleteBtn);
            itemContainer.appendChild(textContainer);
            itemContainer.appendChild(actionsContainer);
            customActionsList.appendChild(itemContainer);
        });
    }
    addCustomActionBtn.disabled = customActions.length >= CortanaCustomActions.MAX_CUSTOM_ACTIONS;
}

function updateCustomActionConditionUI() {
    if (!customActionConditionType || !customActionConditionFields) return;
    const mode = customActionConditionType.value;
    customActionConditionFields.hidden = !mode;
    if (!mode) return;
    const isDay = mode === 'day_of_week';
    if (customActionConditionDay) customActionConditionDay.hidden = !isDay;
    if (customActionConditionValue) {
        customActionConditionValue.hidden = isDay;
        customActionConditionValue.placeholder = mode === 'time_between'
            ? localize('e.g., 09:00-17:00')
            : localize('e.g., Bob');
    }
}

function readConditionFromForm() {
    const mode = customActionConditionType?.value || '';
    if (!mode) return undefined;
    if (mode === 'reminders_today_not_contain') {
        return { type: 'reminders_today_contain', value: (customActionConditionValue?.value || '').trim(), negate: true };
    }
    if (mode === 'tasks_not_contain') {
        return { type: 'tasks_contain', value: (customActionConditionValue?.value || '').trim(), negate: true };
    }
    if (mode === 'day_of_week') {
        return { type: 'day_of_week', value: customActionConditionDay?.value || 'weekdays' };
    }
    return { type: mode, value: (customActionConditionValue?.value || '').trim() };
}

function applyConditionToForm(condition, elseSpeak = '') {
    if (!customActionConditionType) return;
    if (!condition || !condition.type) {
        customActionConditionType.value = '';
        if (customActionConditionValue) customActionConditionValue.value = '';
        if (customActionConditionDay) customActionConditionDay.value = 'weekdays';
        if (customActionElseSpeak) customActionElseSpeak.value = '';
        updateCustomActionConditionUI();
        return;
    }
    let mode = condition.type;
    if (condition.type === 'reminders_today_contain' && condition.negate) mode = 'reminders_today_not_contain';
    else if (condition.type === 'tasks_contain' && condition.negate) mode = 'tasks_not_contain';
    customActionConditionType.value = mode;
    if (condition.type === 'day_of_week') {
        if (customActionConditionDay) customActionConditionDay.value = condition.value || 'weekdays';
        if (customActionConditionValue) customActionConditionValue.value = '';
    } else {
        if (customActionConditionValue) customActionConditionValue.value = condition.value || '';
    }
    if (customActionElseSpeak) customActionElseSpeak.value = elseSpeak || '';
    updateCustomActionConditionUI();
}

function showCustomActionForm(options = {}) {
    const { index, data } = options;
    document.querySelector('.settings-main-content').style.display = 'none';
    customActionFormContainer.classList.add('visible');

    if (data) {
        editingActionIndex = index;
        if (customActionFormTitle) customActionFormTitle.textContent = localize('Edit custom action');
        customActionTriggerInput.value = data.trigger || '';
        if (customActionAliasesInput) customActionAliasesInput.value = Array.isArray(data.aliases) ? data.aliases.join(', ') : '';
        if (customActionMatchMode) customActionMatchMode.value = data.matchMode === 'exact' ? 'exact' : 'phrase';
        if (customActionEnabledToggle) customActionEnabledToggle.checked = data.enabled !== false;
        applyConditionToForm(data.condition, data.elseSpeak);
        renderActionSequenceUI(data.actions || []);
    } else {
        editingActionIndex = null;
        if (customActionFormTitle) customActionFormTitle.textContent = localize('New custom action');
        customActionTriggerInput.value = '';
        if (customActionAliasesInput) customActionAliasesInput.value = '';
        if (customActionMatchMode) customActionMatchMode.value = 'phrase';
        if (customActionEnabledToggle) customActionEnabledToggle.checked = true;
        applyConditionToForm(null, '');
        renderActionSequenceUI([{ type: 'speak', value: '' }]);
    }
    contentMotion(customActionFormContainer);
    validateAndApplyActionFormState();
    customActionTriggerInput.focus();
}

function hideCustomActionForm() {
    if (customActionFormContainer.inert) return;
    customActionFormContainer.classList.remove('visible');
    const content = document.querySelector('.settings-main-content');
    content.style.display = 'block';
    contentMotion(content, { back: true });
    editingActionIndex = null;
    addCustomActionBtn.focus({ preventScroll: true });
}

function buildCustomActionFromForm() {
    const trigger = customActionTriggerInput.value.trim();
    const aliases = customActionAliasesInput
        ? CortanaCustomActions.parseAliasesInput(customActionAliasesInput.value, trigger)
        : [];
    const matchMode = customActionMatchMode?.value === 'exact' ? 'exact' : 'phrase';
    const enabled = customActionEnabledToggle ? customActionEnabledToggle.checked : true;
    const condition = readConditionFromForm();
    const elseSpeak = customActionElseSpeak ? customActionElseSpeak.value.trim() : '';
    const actions = getCurrentActionsFromForm();
    const draft = { trigger, actions };
    if (aliases.length > 0) draft.aliases = aliases;
    if (matchMode === 'exact') draft.matchMode = 'exact';
    if (!enabled) draft.enabled = false;
    if (condition) {
        draft.condition = condition;
        if (elseSpeak) draft.elseSpeak = elseSpeak;
    }
    return draft;
}

async function onSaveCustomAction() {
    if (customActionSaveBtn.disabled) return;
    const draft = buildCustomActionFromForm();
    const check = CortanaCustomActions.validateAction(draft, localize);
    if (!check.valid) {
        actionSequenceWarning.textContent = check.error;
        actionSequenceWarning.style.display = 'block';
        return;
    }
    const newAction = CortanaCustomActions.sanitizeActionForSave(draft);
    const next = customActions.slice();
    if (editingActionIndex !== null) next[editingActionIndex] = newAction;
    else next.push(newAction);
    // Keep the editable draft until persistence succeeds; prevent duplicate submissions.
    customActionSaveBtn.disabled = true;
    settingsBackBtn.disabled = true;
    customActionSaveBtn.textContent = localize('Saving...');
    customActionFormContainer.inert = true;
    try {
        const result = await saveCustomActions(next);
        if (result.success) { customActionFormContainer.inert = false; renderCustomActions(); hideCustomActionForm(); showSavedToast(); }
        else {
            actionSequenceWarning.textContent = result.error;
            actionSequenceWarning.style.display = 'block';
        }
    } finally {
        customActionFormContainer.inert = false;
        settingsBackBtn.disabled = false;
        customActionSaveBtn.textContent = localize('Save');
        validateAndApplyActionFormState();
    }
}

let savingCustomActions = false;
async function saveCustomActions(next = customActions) {
    if (savingCustomActions) return { success: false, error: localize('Wait for the current action to finish saving, then try again.') };
    savingCustomActions = true; customActionsList.inert = true; addCustomActionBtn.disabled = true;
    try {
        const result = await ipcRenderer.invoke('set-custom-actions', next).catch(() => ({
            success: false, error: localize('Could not save this action. Your draft is still here; try again.')
        }));
        if (result.success) { customActions = next; settingSaveErrors.delete('customActions'); }
        else settingSaveErrors.set('customActions', result.error);
        if (result.success && !settingSaveErrors.size) document.getElementById('settings-save-error').hidden = true;
        return result;
    } finally { savingCustomActions = false; customActionsList.inert = false; addCustomActionBtn.disabled = false; }
}

let savedToastTimer = null;
const settingSaveVersions = new Map();
const settingSaveErrors = new Map();
let pendingSettingSaves = 0;

function showSavedToast(text = localize('Saved'), persistent = false) {
    if (text === localize('Saved') && settingSaveErrors.size) { text = localize('Not saved'); persistent = true; }
    const toast = document.getElementById('settings-saved-toast');
    if (!toast) return;
    toast.textContent = text;
    toast.classList.add('visible');
    clearTimeout(savedToastTimer);
    if (!persistent) savedToastTimer = setTimeout(() => toast.classList.remove('visible'), 1600);
}

function showSettingsError(message) {
    const feedback = document.getElementById('settings-save-error');
    feedback.textContent = message;
    feedback.hidden = false;
    showSavedToast(localize('Not saved'), true);
}

async function saveSettingsPatch(patch) {
    const versions = Object.keys(patch).map(key => {
        const version = (settingSaveVersions.get(key) || 0) + 1;
        settingSaveVersions.set(key, version);
        return [key, version];
    });
    pendingSettingSaves++;
    showSavedToast(localize('Saving...'), true);
    const result = await ipcRenderer.invoke('set-settings', patch).catch(() => ({ success: false,
        error: localize('Could not save your change. Try again.') }));
    for (const [key, version] of versions) if (settingSaveVersions.get(key) === version) {
        if (result.success) settingSaveErrors.delete(key);
        else settingSaveErrors.set(key, result.error);
    }
    pendingSettingSaves--;
    const error = settingSaveErrors.values().next().value;
    if (error) showSettingsError(error);
    else if (!pendingSettingSaves) { document.getElementById('settings-save-error').hidden = true; showSavedToast(); }
    if (!error && result.speechWarning) {
        const feedback = document.getElementById('settings-save-error');
        feedback.textContent = result.speechWarning;
        feedback.hidden = false;
        showSavedToast(localize('Saved; restart Cortana'), true);
    }
    return result;
}

function saveSetting(key, value) { return saveSettingsPatch({ [key]: value }); }

function applyThemeColor(color) {
    themeColor = color;
    document.documentElement.style.setProperty('--primary-color', color);
    anim.setThemeColor(color);
    notebookAnim?.setThemeColor(color);
    collectionAnim?.setThemeColor(color);
    firstRun?.setThemeColor(color);

    const defaultHue = 207;
    const newHsl = hexToHsl(color);
    const hueDifference = newHsl.h - defaultHue;
    document.documentElement.style.setProperty('--hue-rotate-deg', `${hueDifference}deg`);
}

function applyAccentColor(color) {
    applyThemeColor(color);
}

async function fetchAndApplyAccentColor() {
    const result = await ipcRenderer.invoke('get-accent-color');
    if (result.success) {
        const accentHex = result.color.replace('#', '');
        applyAccentColor('#' + accentHex.slice(0, 6));
        suppressThemeInput = true;
        themeColorPicker.value = themeColor;
        suppressThemeInput = false;
    }
}

function onThemeColorChanged(event) {
    if (suppressThemeInput) return;
    themeColor = event.target.value;
    useAccentToggle.checked = false;
    useWindowsAccent = false;
    applyThemeColor(themeColor);
    saveSettingsPatch({ useWindowsAccent: false, themeColor });
}

function onPitchChanged(event) {
    pitch = parseFloat(event.target.value);
    saveSetting('pitch', pitch);
}

function onRateChanged(event) {
    rate = parseFloat(event.target.value);
    saveSetting('rate', rate);
}

function onResetVoiceSettings() {
    ttsEngine = 'system';
    ttsEngineSelect.value = 'system';


    edgeVoice = 'en-US-JennyNeural';
    edgeVoiceSelect.value = CortanaVoicePolicy.edgeVoice(edgeVoice);

    updateTtsEngineUI();

    const defaultVoice = findDefaultVoice(availableVoices);

    if (defaultVoice) {
        preferredVoiceName = defaultVoice.name;
        currentVoice = resolveVoice(availableVoices, preferredVoiceName);
        voiceSelect.value = currentVoice.name;

    }

    pitch = 1;
    rate = 1;
    pitchSlider.value = pitch;
    rateSlider.value = rate;
    saveSettingsPatch({ ttsEngine, edgeVoice, preferredVoice: preferredVoiceName, pitch, rate });
}

function onResetReminderSound() {
    if (reminderSoundSettingInput) {
        reminderSoundSettingInput.value = "notify.wav";
        reminderSound = "notify.wav";
        saveSetting('reminderSound', "notify.wav");
    }
}

function onResetThemeColors() {
    useAccentToggle.checked = false;
    useWindowsAccent = false;
    themeColorPicker.disabled = false;

    const defaultColor = '#0078d7';
    suppressThemeInput = true;
    themeColorPicker.value = defaultColor;
    suppressThemeInput = false;
    applyThemeColor(defaultColor);
    saveSettingsPatch({ useWindowsAccent: false, themeColor: defaultColor });
}

async function onResetAllSettings() {
    const confirmation = await showConfirmAlert({
        title: localize('Reset settings, reminders and custom actions?'),
        message: (isLinux
            ? localize('This resets settings and startup, removes all reminders and custom actions, and restarts Cortana. Saved timers and your Notebook are kept.')
            : localize('This restores settings to their defaults, removes all reminders and custom actions, and restarts Cortana. Saved timers, your Notebook and installed voices are kept.'))
            + ' ' + localize('This cannot be undone.'),
        confirmLabel: localize('Reset'),
        danger: true,
    });
    if (!confirmation) return;
    resetAllBtn.disabled = true;
    const result = await ipcRenderer.invoke('reset-all-settings').catch(() => ({ success: false, error: localize('Could not complete the reset. Try again.') }));
    if (!result.success) { showSettingsError(result.error); resetAllBtn.disabled = false; }
}

async function refreshEvaVoiceStatus() {
    if (isLinux || CortanaI18n.current() !== 'en' || !evaVoiceContainer || !evaVoiceStatus) return;
    const status = await ipcRenderer.invoke('eva-voice-status').catch(() => null);
    if (!status) return;
    evaVoiceAvailable = Boolean(status.bundled);
    if (!status.bundled && status.present === false) {
        evaVoiceContainer.style.display = 'none';
        previewEvaVoiceBtn.disabled = true;
        return;
    }
    evaVoiceContainer.style.display = 'flex';
    previewEvaVoiceBtn.disabled = !status.bundled;
    evaVoiceStatus.textContent = status.recordings
        ? localize('Eva recordings are ready. Select Microsoft Eva Mobile and set pitch to 1 to hear them in matching replies.')
        : localize('Some Eva voice files are missing or damaged. Repair the app to restore them.');
}

function onPreviewEvaVoice() {
    const time = new Date().toLocaleTimeString(CortanaI18n.locale(), formatTimeOptions());
    speak(localize('The time is {time}', { time }), undefined, 'previewEva');
}

function onVoiceChanged() {
    const selectedVoiceName = voiceSelect.value;
    preferredVoiceName = selectedVoiceName;
    currentVoice = availableVoices.find(v => v.name === selectedVoiceName) || null;
    saveSetting('preferredVoice', selectedVoiceName);
}

let startupChangeRevision = 0;
async function onStartupToggleChanged() {
    ++startupChangeRevision;
    const isEnabled = startupToggle.checked;
    startupToggle.disabled = true;
    try {
        const result = await ipcRenderer.invoke('set-startup', isEnabled);
        startupToggle.checked = typeof result.enabled === 'boolean' ? result.enabled : !isEnabled;
        startupWarning.textContent = result.error || result.message || localize('Open Cortana yourself to receive reminders when startup is off.');
        startupWarning.style.display = result.enabled && !result.error ? 'none' : 'block';
        if (result.supported && !result.error && result.enabled === isEnabled)
            showSavedToast();
        startupToggle.disabled = result.supported === false;
    } catch (_) {
        startupToggle.checked = !isEnabled;
        startupToggle.disabled = false;
        startupWarning.textContent = isLinux ? localize('Could not update start at sign-in. Try again.') : localize('Windows could not update startup. Try again.');
        startupWarning.style.display = 'block';
    }
}

function onMovableToggleChanged() {
    const isEnabled = movableToggle.checked;
    saveSetting('isMovable', isEnabled);
}

function onSearchEngineChanged() {
    currentSearchEngine = searchEngineSelect.value;
    saveSetting('searchEngine', currentSearchEngine);
}

function updateTtsEngineUI() {
    const isEdge = ttsEngine === 'edge';
    edgeVoiceContainer.style.display = isEdge ? 'flex' : 'none';
    voiceSelect.parentElement.style.display = isEdge ? 'none' : 'flex';
    // Pitch and rate sliders work for Edge TTS too — don't hide them
}

let edgeVoiceLoad = null;
// FriendlyName is English data ("Tanja (German, DE)"); other languages rebuild it from ShortName (de-DE-TanjaNeural).
function edgeVoiceLabel(voice) {
    const [lang, region, ...rest] = (voice.ShortName || '').split('-');
    if (CortanaI18n.current() !== 'en' && rest.length) {
        try {
            const language = new Intl.DisplayNames([CortanaI18n.locale()], { type: 'language' }).of(lang);
            return `${rest.at(-1).replace(/Neural$/, '')} (${language}, ${region})`;
        } catch {}
    }
    return voice.FriendlyName || voice.ShortName;
}
async function loadEdgeVoices() {
    if (edgeVoices.length > 0) return;
    if (edgeVoiceLoad) return edgeVoiceLoad;
    edgeVoiceLoad = (async () => {
    edgeVoices = await ipcRenderer.invoke('get-edge-voices');
    edgeVoiceSelect.innerHTML = '';
    const sortedVoices = edgeVoices.sort((a, b) => (a.FriendlyName || '').localeCompare(b.FriendlyName || ''));
    sortedVoices.forEach(voice => {
        const option = document.createElement('option');
        option.textContent = edgeVoiceLabel(voice);
        option.value = voice.ShortName;
        edgeVoiceSelect.appendChild(option);
    });
    edgeVoiceSelect.value = CortanaVoicePolicy.edgeVoice(edgeVoice);
    })().finally(() => { edgeVoiceLoad = null; });
    return edgeVoiceLoad;
}

async function onTtsEngineChanged() {
    ttsEngine = ttsEngineSelect.value;
    saveSetting('ttsEngine', ttsEngine);
    updateTtsEngineUI();
    if (ttsEngine === 'edge') {
        await loadEdgeVoices();
    }
}

function onEdgeVoiceChanged() {
    edgeVoice = edgeVoiceSelect.value;
    saveSetting('edgeVoice', edgeVoice);
}

function onTimeFormatChanged() {
    timeFormat = timeFormatSelect.value;
    saveSetting('timeFormat', timeFormat);
}

function formatTimeOptions() {
    return { hour: 'numeric', minute: '2-digit', hour12: timeFormat === 'auto' ? undefined : timeFormat === '12' };
}

function formatDateTimeOptions() {
    return { weekday: 'long', hour: 'numeric', minute: '2-digit', hour12: timeFormat === 'auto' ? undefined : timeFormat === '12' };
}

function formatReminderListOptions() {
    return { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: timeFormat === 'auto' ? undefined : timeFormat === '12' };
}

function onAIChanged() {
    aiEnabled = aiToggle.checked;
    saveSetting('aiEnabled', aiEnabled);
    updateAIUI();
}

const AI_PRESETS = {
  openai:     { url: 'https://api.openai.com/v1/chat/completions',           model: 'gpt-4o-mini',              keyHint: 'sk-...' },
  ollama:     { url: 'http://localhost:11434',                               model: 'phi3:mini',                keyHint: '',        local: true },
  lmstudio:   { url: 'http://localhost:1234/v1/chat/completions',            model: '',                         keyHint: '',        local: true },
  groq:       { url: 'https://api.groq.com/openai/v1/chat/completions',      model: 'llama-3.3-70b-versatile', keyHint: 'gsk_...' },
  together:   { url: 'https://api.together.ai/v1/chat/completions',          model: 'Qwen/Qwen3.5-9B',         keyHint: '...' },
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions',        model: '~openai/gpt-latest',      keyHint: 'sk-or-...' },
  perplexity: { url: 'https://api.perplexity.ai/chat/completions',           model: 'sonar-pro',                keyHint: 'pplx-...' },
  xai:        { url: 'https://api.x.ai/v1/chat/completions',                 model: 'grok-4.5',                 keyHint: 'xai-...' },
  mistral:    { url: 'https://api.mistral.ai/v1/chat/completions',           model: 'mistral-large-latest',     keyHint: '...' },
  'google-gemini': { url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-2.5-flash', keyHint: 'AIza...' },
  deepseek:   { url: 'https://api.deepseek.com/v1/chat/completions',         model: 'deepseek-chat',            keyHint: 'sk-...' },
};

function onPresetChanged() {
    const val = aiPresetSelect.value;
    const patch = { aiProvider: val };

    if (val === 'custom') {
        saveSettingsPatch(patch);
        updateAIProviderUI(val);
        return;
    }

    const preset = AI_PRESETS[val];
    if (preset) {
        aiApiUrlInput.value = preset.url;
        aiApiUrl = preset.url;
        aiModelInput.value = preset.model || aiModelInput.value;
        patch.aiApiUrl = preset.url;
        if (aiModelInput.value) {
            patch.aiModel = aiModelInput.value;
        }
    }
    saveSettingsPatch(patch);
    updateAIProviderUI(val);
}

function updateAIProviderUI(provider) {
    const preset = AI_PRESETS[provider];
    const isCustom = provider === 'custom';
    const showLocalOrCustom = isCustom || preset?.local;

    aiCustomFields.style.display = provider ? 'block' : 'none';
    aiModelItem.style.display = provider ? '' : 'none';
    aiApiUrlItem.style.display = showLocalOrCustom ? '' : 'none';

    const isLocal = isLoopback(aiApiUrlInput.value);
    document.querySelector('label[for="openai-api-key-input"]').textContent = isLocal ? localize('API key (optional)') : localize('API key');
    openaiApiKeyInput.placeholder =
        isLocal ? localize('Leave blank if not needed') : preset?.keyHint || 'sk-...';
}

function onOpenAIKeyChanged() {
    saveSetting('openaiApiKey', openaiApiKeyInput.value);
}

function onAIModelChanged() {
    saveSetting('aiModel', aiModelInput.value);
}

function onAIApiUrlChanged() {
    aiApiUrl = aiApiUrlInput.value;
    updateAIProviderUI(aiPresetSelect.value);
    saveSetting('aiApiUrl', aiApiUrlInput.value);
}

function onAISystemPromptChanged() {
    saveSetting('aiSystemPrompt', aiSystemPromptInput.value);
}

function updateAIUI() {
    openaiApiKeyContainer.style.display = aiEnabled ? 'block' : 'none';
}

function onIdleGreetingModeChanged(event) {
    idleGreetingMode = event.target.value;
    saveSetting('idleGreetingMode', idleGreetingMode);
    updateGreetingUI();
}

function onSpecificIdleGreetingChanged(event) {
    specificIdleGreeting = event.target.value;
    saveSetting('specificIdleGreeting', specificIdleGreeting);
}

function onCustomIdleGreetingChanged(event) {
    customIdleGreeting = event.target.value;
    saveSetting('customIdleGreeting', customIdleGreeting);
}

function displayAndSpeak(text, callback, options = {}, isError = false) {
    const generation = assistantRequestGeneration;
    const output = outputGeneration;
    const current = () => generation === assistantRequestGeneration && output === outputGeneration;
    resultsDisplay.innerHTML = '';
    speakerOutput.stop(requestSound);
    requestSound.currentTime = 0;

    const p = document.createElement('p');
    p.className = 'fade-in-item assistant-reply';
    p.textContent = text;
    resultsDisplay.appendChild(p);

    if (options.showWebLink) {
        showWebLink();
    }

    if (isError) {
        let errorHandled = false;
        const handleErrorEnd = () => {
            if (errorHandled) return;
            errorHandled = true;
            errorSound.onended = null;
            if (!current()) return;

            const currentState = anim.state;
            const wasSpeaking = currentState === AnimationState.SPEAKING || currentState === AnimationState.SPEAKING_BEGIN;

            if (wasSpeaking) {
                anim.goToState(AnimationState.SPEAKING_END, { nextState: AnimationState.ERROR });
            } else {
                anim.goToState(AnimationState.ERROR, { nextState: AnimationState.TRANSITION_TO_IDLE });
            }

            setTimeout(() => {
                if (!current()) return;
                speak(text, () => {
                    isBusy = false;
                    searchBar.disabled = false;
                    searchBar.placeholder = localize('Type here to search');
                    // AnimationManager already advances ERROR through the idle transition.
                    // Restarting it here can replay the transition when speech finishes.
                }, options.evaPrompt);
            }, 500);
        };

        errorSound.onended = handleErrorEnd;
        playCue(errorSound, { rewind: false, isCurrent: current });
        setTimeout(handleErrorEnd, 2500);
    } else {
        if (options.specialAnimation) {
            Promise.resolve(anim.playNamedSpecial(options.specialAnimation)).then(played => {
                if (!played && current()) anim.goToState(options.animationState || AnimationState.SPEAKING_BEGIN);
            });
        } else {
            anim.goToState(options.animationState || AnimationState.SPEAKING_BEGIN);
        }
        speak(text, callback, options.evaPrompt);
    }
}

function setupTTS() {
    function populateAndSetVoices() {
        availableVoices = CortanaVoicePolicy.withEva(window.speechSynthesis.getVoices(), window.cortana?.platform, undefined, typeof evaVoiceAvailable === 'undefined' || evaVoiceAvailable);
        if (availableVoices.length === 0) return;

        voiceSelect.innerHTML = '';
        availableVoices.forEach(voice => {
            const option = document.createElement('option');
            option.textContent = `${voice.name} (${voice.lang})`;
            option.value = voice.name;
            voiceSelect.appendChild(option);
        });

        const ziraIsAvailable = availableVoices.some(v => v.name.includes("Zira"));
        // Zira is a Windows voice; Linux speech-dispatcher voices never include it.
        const languageVoice = CortanaVoicePolicy.languageVoice(availableVoices, preferredVoiceName);
        voiceWarning.style.display = (isLinux || ziraIsAvailable || languageVoice) ? 'none' : 'block';

        const preferredVoiceIsAvailable = availableVoices.some(v => v.name === preferredVoiceName);

        // Resolve the default alias and migrate only an unavailable legacy Zira
        // default. A deliberately selected custom voice remains untouched.
        const regularZira = availableVoices.find(v => /zira/i.test(v.name) && !/desktop/i.test(v.name));
        if (!preferredVoiceIsAvailable && regularZira && /^Microsoft Zira(?: Desktop)?$/i.test(preferredVoiceName)) {
            preferredVoiceName = regularZira.name;
            saveSetting('preferredVoice', preferredVoiceName);
        }

        if (availableVoices.some(v => v.name === preferredVoiceName)) {
            voiceSelect.value = preferredVoiceName;
        } else {
            const defaultVoice = findDefaultVoice(availableVoices);
            if (defaultVoice) {
                voiceSelect.value = defaultVoice.name;
                const missing = document.createElement('option');
                missing.value = preferredVoiceName;
                missing.textContent = localize('{voice} (unavailable; temporary fallback: {fallback})', { voice: preferredVoiceName, fallback: defaultVoice.name });
                voiceSelect.appendChild(missing);
                voiceSelect.value = preferredVoiceName;
            }
        }
        
        currentVoice = resolveVoice(availableVoices, preferredVoiceName);
        if (languageVoice) voiceSelect.value = languageVoice.name;
    }

    window.speechSynthesis.onvoiceschanged = populateAndSetVoices;
    populateAndSetVoices();
}

let currentSpeechAudio = null;
let currentSpeechFilePath = null;
let outputGeneration = 0;
let outputAbort = new AbortController();
function removeSpeechFile(filename) {
    if (filename) ipcRenderer.invoke('release-tts-file', filename).catch(() => {});
}
function cancelSpeechOutput({ keepReplyHold = false } = {}) {
    ++outputGeneration;
    outputAbort.abort();
    outputAbort = new AbortController();
    window.speechSynthesis.cancel();
    if (currentSpeechAudio) {
        currentSpeechAudio.onended = null;
        currentSpeechAudio.onerror = null;
        speakerOutput.stop(currentSpeechAudio);
        currentSpeechAudio = null;
    }
    removeSpeechFile(currentSpeechFilePath);
    currentSpeechFilePath = null;
    if (!keepReplyHold && typeof releaseVoiceReplyHold === 'function') releaseVoiceReplyHold();
    ipcRenderer.send('tts-end');
}

async function speak(text, onSpeechEndCallback, evaPrompt) {
    cancelSpeechOutput({ keepReplyHold: true });
    const feedback = document.getElementById('speech-feedback');
    if (feedback.dataset.settingsTarget === 'tts-engine-select') void hideAlertPanel(feedback, true);
    const generation = outputGeneration;
    let completed = false;
    const finish = (played = false) => {
        if (completed || generation !== outputGeneration) return;
        completed = true;
        if (typeof releaseVoiceReplyHold === 'function') releaseVoiceReplyHold();
        ipcRenderer.send('tts-end');
        if (onSpeechEndCallback) onSpeechEndCallback(played);
    };
    if (!text) { finish(); return; }
    try {
        // Await microphone teardown before synthesis or playback, including Bluetooth devices.
        await ipcRenderer.invoke('tts-begin');
        if (typeof clearVoiceReplyHoldTimer === 'function') clearVoiceReplyHoldTimer();
        if (typeof resetCaptureRouting === 'function') resetCaptureRouting({ keepReplyHold: true });
        else speakerOutput.setMicActive(false);
        if (generation !== outputGeneration) return;
        if (evaPrompt !== 'previewEva' && ttsEngine === 'edge' && navigator.onLine) await speakEdge(text, finish, generation, evaPrompt);
        else await speakSystem(text, finish, generation, evaPrompt);
    } catch (error) {
        console.error('Speech output failed:', error);
        finish();
    }
}

async function speakEdge(text, finish, generation, evaPrompt) {
    const linux = window.cortana?.platform === 'linux';
    let result;
    try { result = await ipcRenderer.invoke('synthesize-edge-tts', { text, voice: CortanaVoicePolicy.edgeVoice(edgeVoice), pitch, rate }); }
    catch (error) { result = { success: false, error: error.message }; }
    if (generation !== outputGeneration) { removeSpeechFile(result.filePath); return; }
    if (!result.success) {
        console.warn('Edge TTS failed; using local voice:', result.error);
        showSpeechOutputError(linux
            ? localize('The selected Edge voice is unavailable. Using your offline system voice for this reply.')
            : localize('The selected Edge voice is unavailable. Using your Windows voice for this reply.'));
        return speakSystem(text, finish, generation, evaPrompt);
    }
    playGeneratedSpeech(result.filePath, finish, generation, () => {
        showSpeechOutputError(linux
            ? localize('The selected Edge voice could not play. Using your offline system voice for this reply.')
            : localize('The selected Edge voice could not play. Using your Windows voice for this reply.'));
        void speakSystem(text, finish, generation, evaPrompt);
    });
}

function playGeneratedSpeech(filename, finish, generation, onFailure, playbackRate = 1) {
    currentSpeechFilePath = filename;
    const audio = new Audio(window.cortana.fileUrl(filename));
    currentSpeechAudio = audio;
    if (playbackRate !== 1) {
        audio.preservesPitch = true;
        audio.playbackRate = playbackRate;
    }
    const cleanup = () => {
        removeSpeechFile(filename);
        if (currentSpeechAudio === audio) { currentSpeechAudio = null; currentSpeechFilePath = null; }
    };
    audio.onended = () => { cleanup(); finish(true); };
    let fallingBack = false;
    const fallback = () => {
        if (fallingBack || generation !== outputGeneration) return;
        fallingBack = true;
        audio.onended = audio.onerror = null;
        speakerOutput.stop(audio);
        cleanup();
        onFailure();
    };
    audio.onerror = fallback;
    speakerOutput.play(audio, { isCurrent: () => generation === outputGeneration }).catch(fallback);
}

function showSpeechOutputError(message) {
    recordSpeechError(message);
    const feedback = document.getElementById('speech-feedback');
    feedback.dataset.settingsTarget = 'tts-engine-select';
    document.getElementById('speech-feedback-message').textContent = message;
    showAlertPanel(feedback);
}

async function speakSystem(text, finish, generation = outputGeneration, evaPrompt) {
    try {
        // Windows can expose its voices after first paint. Wait only for this reply,
        // and release the listener immediately when the reply is cancelled.
        const voices = await CortanaVoicePolicy.waitForVoices(window.speechSynthesis, { signal: outputAbort.signal });
        if (generation !== outputGeneration) return;
        availableVoices = CortanaVoicePolicy.withEva(voices, window.cortana?.platform, undefined, typeof evaVoiceAvailable === 'undefined' || evaVoiceAvailable);
        currentVoice = resolveVoice(availableVoices, preferredVoiceName);
        const voice = evaPrompt === 'previewEva' ? availableVoices.find(v => CortanaVoicePolicy.isEva(v)) : currentVoice;
        if (!voice) {
            showSpeechOutputError(window.cortana?.platform === 'linux'
                ? localize('No offline voice is available. Check that Speech Dispatcher and a voice are installed.')
                : localize('No Windows voice is available for spoken replies. Choose a voice in Settings or check your installed Windows speech languages.'));
            finish();
            return;
        }
        const eva = window.cortana?.platform === 'win32' && CortanaVoicePolicy.isEva(voice);
        if (eva) text = CortanaVoicePolicy.evaPronunciation(text);
        const useDefault = () => speakWindowsDefault(text, voice, finish, generation);
        const needsRoutedOutput = Boolean(speakerOutput.resolution?.().sinkId || speakerOutput.selected || speakerOutput.listeningSelected);
        if (window.cortana?.platform !== 'linux' && (needsRoutedOutput || eva)) {
            const fallback = (result) => {
                if (voice.bundled) {
                    const alternate = result?.evaUnavailable ? findDefaultVoice(voices) : null;
                    if (alternate && !alternate.bundled) {
                        showSpeechOutputError(localize('Eva is unavailable in this build. Using your Windows voice for this reply.'));
                        speakWindowsDefault(text, alternate, finish, generation);
                        return;
                    }
                    showSpeechOutputError(localize('Eva could not play this reply. Check your speaker or choose a different voice.'));
                    finish();
                    return;
                }
                if (needsRoutedOutput) showSpeechOutputError(localize('The Windows voice could not play through the selected speaker. Using Windows default for this reply.'));
                useDefault();
            };
            const result = await ipcRenderer.invoke('synthesize-windows-tts', {
                text, voice: voice.name, language: voice.lang, pitch, rate, routed: needsRoutedOutput, evaPrompt,
            }).catch(() => ({ success: false }));
            if (generation !== outputGeneration) { removeSpeechFile(result.filePath); return; }
            if (result.success) playGeneratedSpeech(result.filePath, finish, generation, () => fallback(result), result.playbackRate);
            else fallback(result);
            return;
        }
        useDefault();
    } catch (_) {
        if (generation !== outputGeneration) return;
        showSpeechOutputError(window.cortana?.platform === 'linux'
            ? localize('Offline spoken replies are unavailable right now. Check your voice in Settings.')
            : localize('Windows spoken replies are unavailable right now. Check your voice in Settings.'));
        finish();
    }
}

function speakWindowsDefault(text, voice, finish, generation) {
    try {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.voice = voice;
        utterance.pitch = pitch;
        utterance.rate = rate;
        utterance.onend = () => { if (generation === outputGeneration) finish(true); };
        utterance.onerror = () => {
            if (generation !== outputGeneration) return;
            showSpeechOutputError(window.cortana?.platform === 'linux'
                ? localize('Offline spoken replies are unavailable right now. Check your voice in Settings.')
                : localize('Windows could not play this spoken reply. Check your voice and sound output in Settings.'));
            finish();
        };
        window.speechSynthesis.speak(utterance);
    } catch (_) {
        if (generation !== outputGeneration) return;
        showSpeechOutputError(window.cortana?.platform === 'linux'
            ? localize('Offline spoken replies are unavailable right now. Check your voice in Settings.')
            : localize('Windows spoken replies are unavailable right now. Check your voice in Settings.'));
        finish();
    }
}

function onActionFinished() {
    if (animationContainer.className === 'idle') {
        isBusy = false;
        return;
    }

    isBusy = false;

    anim.goToState(AnimationState.SPEAKING_END, { nextState: AnimationState.TRANSITION_TO_IDLE });
}

function applySidebarAccent(enabled) {
    document.documentElement.classList.toggle('sidebar-accent', enabled);
    document.getElementById('sidebar-accent').checked = enabled;
}

function applyHomeSuggestions(enabled) {
    document.getElementById('home-suggestions').checked = enabled;
    document.getElementById('home-example').hidden = !enabled;
    document.getElementById('home-tips').hidden = !enabled;
}

const homeQuestions = [localize('What can you do?'), localize('Tell me a joke'), localize('Who are you?'),
    localize('What song is playing?'), localize('What time is it?'), localize('Show me my day'), localize('Drumroll please')];
let suggestionIndex = 0;
function rotateHomeSuggestion() {
    const example = document.getElementById('home-example');
    const tips = document.getElementById('home-tips');
    example.dataset.query = homeQuestions[suggestionIndex++ % homeQuestions.length];
    example.querySelector('span').textContent = example.dataset.query;
    for (const tip of tips.querySelectorAll('button')) tip.hidden = tip.dataset.query === example.dataset.query;
}

function setStateIdle({ refreshGreeting = false } = {}) {
    if (firstRun?.visible) return;
    // Stopping capture while entering the Notebook must not invalidate its page load.
    if (document.getElementById('notebook-sidebar')?.classList.contains('visible')) return;
    ++assistantRequestGeneration;
    resultsDisplay.classList.remove('day-summary');
    searchIcon.src = cortanaIcon;
    if (settingsContainer.classList.contains('visible')) return;
    contentWrapper.scrollTop = 0;
    document.getElementById('home-tips').open = false;
    if (animationContainer.className === 'idle' && document.activeElement === searchBar &&
        anim.state === AnimationState.IDLE && !anim._isPlayingSpecial && resultsDisplay.textContent && !refreshGreeting) return;
    
    if (searchResultsActive) {
        searchResultsActive = false;
    }

    editingReminderId = null;
    editingReminderSound = null;
    reminderContainer.classList.remove('visible');
    animationContainer.style.display = '';
    contentWrapper.style.display = 'block';

    clearTimeout(finishSpeakingTimeout);
    cancelSpeechOutput();
    speakerOutput.stop(requestSound);
    requestSound.currentTime = 0;
    speakerOutput.stop(drumrollSound);
    drumrollSound.currentTime = 0;

    isBusy = false;

    animationContainer.className = 'idle';
    rotateHomeSuggestion();
    if (document.activeElement === searchBar || searchPanel.classList.contains('visible')) {
        searchIcon.src = searchIconPng;
    } else {
        searchIcon.src = cortanaIcon;
    }
    if (![AnimationState.IDLE, AnimationState.TRANSITION_TO_IDLE].includes(anim.state) || anim._isPlayingSpecial)
        anim.goToState(AnimationState.TRANSITION_TO_IDLE);

    if (!isBusy) {
        stopTimerPanelInterval();
        const greeting = resultsDisplay.querySelector('.idle-greeting');
        if (timerEndTime) {
            const timerDisplay = document.createElement('p');
            timerDisplay.className = 'fade-in-item';
            timerDisplay.id = 'timer-display';
            timerDisplay.style.fontSize = '24px';
            timerDisplay.style.textAlign = 'center';
            timerDisplay.style.fontWeight = 'bold';
            const remaining = Math.max(0, timerEndTime - Date.now());
            const mins = Math.floor(remaining / 60000);
            const secs = Math.floor((remaining % 60000) / 1000);
            timerDisplay.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
            resultsDisplay.replaceChildren(timerDisplay);
        } else if (greeting && resultsDisplay.childNodes.length === 1) {
            if (refreshGreeting) renderHomeGreeting(greeting);
        } else {
            const p = document.createElement('p');
            p.className = 'idle-greeting';
            renderHomeGreeting(p);
            resultsDisplay.replaceChildren(p);
        }
    }
    
    hideWebLink();

    searchBar.disabled = false;
    searchBar.placeholder = localize('Type here to search');
}

function setStateActive() {
    if (searchFilter) hideSearchPanel();
    animationContainer.className = 'active';
    contentWrapper.scrollTop = 0;
}

function getSearchUrl(query) {
    const encodedQuery = encodeURIComponent(query);
    // English keeps the historical URLs; other languages ask the engine for that language.
    const language = CortanaI18n.current(), english = language === 'en';
    switch (currentSearchEngine) {
        case 'google':
            return `https://www.google.com/search?q=${encodedQuery}` + (english ? '' : `&hl=${language}`);
        case 'duckduckgo':
            return `https://duckduckgo.com/?q=${encodedQuery}` + (english ? '' : `&kl=${language}-${language}`);
        case 'brave':
            return `https://search.brave.com/search?q=${encodedQuery}`;
        case 'ecosia':
            return `https://www.ecosia.org/search?q=${encodedQuery}`;
        case 'bing':
        default:
            return `https://www.bing.com/search?q=${encodedQuery}` + (english ? '' : `&setlang=${language}`);
    }
}

async function performWebSearch(query) {
    const generation = ++assistantRequestGeneration;
    if (!navigator.onLine) {
        displayAndSpeak(localize('I need an internet connection to search the web. You can still open apps, set reminders and timers, or check your Notebook.'), onActionFinished, { evaPrompt: 'offline' });
        return;
    }
    searchResultsActive = true;
    if (document.activeElement === searchBar) {
        searchIcon.src = searchIconPng;
    }
    anim.goToState(AnimationState.THINKING);
    resultsDisplay.innerHTML = '';

    // Plain Cortana dialogue line (same class/markup as every other spoken
    // line elsewhere in the app). No white backdrop while just searching.
    // The white card only wraps the actual results list, once there is one.
    const loadingP = document.createElement('p');
    loadingP.className = 'fade-in-item';
    loadingP.textContent = localize('Searching the web for "{query}"...', { query });
    resultsDisplay.appendChild(loadingP);
    searchBar.disabled = false;
    clearSearchBar();
    searchBar.placeholder = query.replace(/\s+/g, ' ').trim();

    let result;
    try { result = await ipcRenderer.invoke('search-web', query); }
    catch (_) { result = { success: false }; }
    if (!searchResultsActive || generation !== assistantRequestGeneration) return;

    resultsDisplay.innerHTML = '';
    if (result.success && result.results.length > 0) {
        // White backdrop card that separates the results list from the rest
        // of the UI, matching the look of the app/file search panel.
        const resultsPanel = document.createElement('div');
        resultsPanel.className = 'search-results-panel fade-in-item';
        resultsDisplay.appendChild(resultsPanel);

        result.results.forEach(r => {
            const item = document.createElement('div');
            item.className = 'search-result-item';
            const title = document.createElement('a');
            title.className = 'search-result-title';
            title.textContent = r.title;
            title.href = '#';
            title.addEventListener('click', (e) => {
                e.preventDefault();
                ipcRenderer.send('open-external-link', r.url);
            });
            const snippet = document.createElement('p');
            snippet.className = 'search-result-snippet';
            snippet.textContent = r.snippet;
            const url = document.createElement('span');
            url.className = 'search-result-url';
            url.textContent = r.url;
            item.appendChild(title);
            item.appendChild(url);
            if (r.snippet) item.appendChild(snippet);
            resultsPanel.appendChild(item);
        });

        showWebLink();

        anim.goToState(AnimationState.SPEAKING_BEGIN);
        speakerOutput.stop(requestSound);
        requestSound.currentTime = 0;
        speak(localize('I found results for {query}.', { query }), () => {
            onActionFinished();
        }, 'results');
    } else {
        const p = document.createElement('p');
        p.className = 'fade-in-item';
        p.textContent = result.success ? localize('No results found. Try a different spelling or search term.') : localize("I couldn't load web results. Check your connection, try again, or open the search in your browser.");
        resultsDisplay.appendChild(p);
        showWebLink();
        anim.goToState(AnimationState.SPEAKING_BEGIN);
        setTimeout(() => {
            if (generation !== assistantRequestGeneration) return;
            isBusy = false;
            anim.goToState(AnimationState.TRANSITION_TO_IDLE);
        }, 1000);
    }
}

function hideSearchResults() {
    if (!searchResultsActive) return;
    searchResultsActive = false;
    searchBar.placeholder = localize('Type here to search');
    clearSearchBar();
    searchIcon.src = cortanaIcon;
    setStateIdle();
}

function hideWebLink() {
    if (!webLinkContainer) return;
    webLinkContainer.classList.remove('visible');
    webLinkContainer.style.display = '';
    webLinkContainer.style.opacity = '';
    webLinkContainer.style.animation = '';
}

function showWebLink() {
    const webLinkSpan = webLink.querySelector('span');

    if (currentSearchEngine === 'bing') {
        webIcon.src = bingPng;
        webLinkSpan.textContent = localize('See more results on {engine}', { engine: 'Bing.com' });
    } else if (currentSearchEngine === 'duckduckgo') {
        webIcon.src = searchIconPng;
        webLinkSpan.textContent = localize('See more results on {engine}', { engine: 'DuckDuckGo' });
    } else if (currentSearchEngine === 'google') {
        webIcon.src = searchIconPng;
        webLinkSpan.textContent = localize('See more results on {engine}', { engine: 'Google' });
    } else if (currentSearchEngine === 'brave') {
        webIcon.src = searchIconPng;
        webLinkSpan.textContent = localize('See more results on {engine}', { engine: 'Brave' });
    } else if (currentSearchEngine === 'ecosia') {
        webIcon.src = searchIconPng;
        webLinkSpan.textContent = localize('See more results on {engine}', { engine: 'Ecosia' });
    }

    webLinkContainer.style.display = '';
    webLinkContainer.style.opacity = '';
    webLinkContainer.style.animation = '';
    webLinkContainer.classList.remove('visible');
    void webLinkContainer.offsetWidth;
    webLinkContainer.classList.add('visible');
}

function isNonEmptyString(value) {
    return typeof value === 'string' && value.trim().length > 0;
}

function createAssistantResponse(text, { isError = false, showWebLink = false, choices } = {}) {
    if (!isNonEmptyString(text)) throw new Error('Assistant response requires text');
    const response = { text, isError: isError === true, showWebLink: showWebLink === true };
    if (!response.isError && Array.isArray(choices)) {
        const validChoices = choices
            .filter(choice => choice && isNonEmptyString(choice.label) && isNonEmptyString(choice.query))
            .map(({ label, query }) => ({ label, query }));
        if (validChoices.length > 0) response.choices = validChoices;
    }
    return response;
}

function presentAssistantResponse(response) {
    const { text, isError, showWebLink, choices = [] } = createAssistantResponse(response.text, response);
    const buttons = [];
    let finished = false;
    // TTS can finish synchronously when no system voice is available.
    const onFinished = () => {
        if (finished) return;
        finished = true;
        onActionFinished();
        buttons.forEach(button => { button.disabled = false; });
    };
    displayAndSpeak(text, onFinished, response.evaPrompt ? { showWebLink, evaPrompt: response.evaPrompt } : { showWebLink }, isError);
    if (choices.length > 0) resultsDisplay.firstChild.style.marginBottom = '10px';
    choices.forEach(choice => {
        const button = document.createElement('button');
        button.textContent = choice.label;
        button.className = 'choice-button fade-in-item';
        button.disabled = !finished;
        button.onclick = () => {
            if (button.disabled || !button.isConnected) return;
            buttons.forEach(item => { item.disabled = true; });
            lastQuery = choice.query;
            isBusy = true;
            setStateActive();
            processQuery(choice.query);
        };
        buttons.push(button);
        resultsDisplay.appendChild(button);
    });
}

function matchCalculation(query) {
    const explicit = /^(?:calculate|compute|how much is)\s/i.test(query.trim());
    const expression = query.trim().replace(/^(?:what(?:'s| is)|calculate|compute|how much is)\s+/i, '').replace(/\?$/, '');
    // Unspaced three-part dates with a real month and day (2024-12-13, 12/25/24, 25-12-2024) and dashed phone
    // numbers are not sums unless the user asked to calculate; "9/11" stays a fraction and "1500-20-10" a subtraction.
    const month = '(?:0?[1-9]|1[0-2])', day = '(?:0?[1-9]|[12]\\d|3[01])';
    const date = String.raw`(?:19|20)\d\d[-/]${month}[-/]${day}|(?:${month}[-/]${day}|${day}[-/]${month})[-/](?:19|20)?\d\d`;
    if (!explicit && new RegExp(String.raw`^(?:${date}|(?:\+?1[- ])?\d{3}-\d{3}-\d{4})[\s!.]*$`).test(expression)) return null;
    if (/^[\d\s.+\-*/(),]+$/.test(expression)) {
        // Require an operator between operands; commas and spaces only group thousands, so lone numbers are not sums.
        const operand = String.raw`[\s(+-]*(?:\d{1,3}(?:[, ]\d{3})+(?:\.[\d.]*)?|[\d.]+)[\s)]*`;
        return new RegExp(`^${operand}(?:[+\\-*/]${operand})+$`).test(expression) ? expression : null;
    }
    if (expression.length > 200) return null;

    const operators = { plus: '+', minus: '-', negative: '-', times: '*', 'multiplied by': '*', 'divided by': '/' };
    const words = temporalNumberWords;
    const normalized = expression.toLowerCase().replace(/[!.]+$/, '')
        .replace(/\b(?:multiplied by|divided by|plus|minus|negative|times)\b/g, operator => operators[operator])
        .replace(/\b[a-z]+(?:[ -][a-z]+)*\b/g, phrase => {
            const parts = phrase.split(/[ -]/);
            const [first, second] = parts.map(word => Object.hasOwn(words, word) ? words[word] : NaN);
            if (parts.length === 1 && Number.isInteger(first)) return first;
            if (parts.length === 2 && first >= 20 && first % 10 === 0 && second >= 1 && second <= 9) return first + second;
            return phrase;
        });
    // The whole phrase must be arithmetic. Leave ordinary numbers and sentences to other commands.
    return /^\s*[+-]?\s*\d+(?:\.\d+)?(?:\s*[+\-*/]\s*[+-]?\s*\d+(?:\.\d+)?)+\s*$/.test(normalized)
        ? normalized : null;
}

const assistantSkills = [
    {
        match(query) {
            const locationMatch = query.match(/^(?:(?:what's|what is|tell me) the time|what time is it) (?:in|for|at) (.+)/i);
            if (locationMatch) return { kind: 'location', location: locationMatch[1] };
            if (/^(?:(?:what's|what is|tell me) the time|what time is it)(?: (?:right )?now)?[?!.]*$/i.test(query)) return { kind: 'local' };
            return null;
        },
        execute(context) {
            return context.kind === 'location' ? getLocationTimeResponse(context.location) : getLocalTimeResponse();
        }
    },
    {
        match(query) {
            const expression = matchCalculation(query);
            return expression ? { expression } : null;
        },
        execute({ expression }) {
            return calculateResponse(expression);
        }
    }
];

function matchAssistantSkill(query) {
    // Leave explicit productivity and weather requests to their dedicated handlers.
    if (priorityCommands.some(command => command.regex.test(query))) return null;
    for (const skill of assistantSkills) {
        const context = skill.match(query);
        if (context) return { skill, context };
    }
    return null;
}

async function executeAssistantSkill({ skill, context }) {
    const generation = assistantRequestGeneration;
    try {
        const response = skill.execute(context);
        // Keep synchronous skills synchronous, including their presentation.
        if (response instanceof Promise) anim.goToState(AnimationState.THINKING);
        const resolved = response instanceof Promise ? await response : response;
        if (generation !== assistantRequestGeneration) return;
        presentAssistantResponse(resolved);
    } catch (error) {
        if (generation !== assistantRequestGeneration) return;
        console.error('Assistant skill failed:', error);
        presentAssistantResponse(createAssistantResponse(localize("Sorry, something went wrong. Try again in a little bit."), { isError: true }));
    }
}

function calculateResponse(query) {
    let responseText;
    try {
        // Remove any spaces and validate the expression only contains numbers, operators, parentheses, and decimals
        const cleanQuery = query.replace(/,/g, '').replace(/\s+/g, '');
        
        // Validate that the query only contains safe mathematical characters
        if (!/^[\d+\-*/().]+$/.test(cleanQuery)) {
            throw new Error('Invalid characters in calculation');
        }
        
        // Check for potential issues like very long expressions that could cause DoS
        if (cleanQuery.length > 100) {
            throw new Error('Expression too complex');
        }
        
        // Safe mathematical expression evaluator using recursive descent parser
        let index = 0;
        let recursionDepth = 0;
        const MAX_RECURSION_DEPTH = 50; // Prevent stack overflow from deeply nested expressions
        
        function parseExpression() {
            recursionDepth++;
            if (recursionDepth > MAX_RECURSION_DEPTH) {
                throw new Error('Expression too deeply nested');
            }
            
            let result = parseTerm();
            
            while (index < cleanQuery.length && (cleanQuery[index] === '+' || cleanQuery[index] === '-')) {
                const op = cleanQuery[index];
                index++;
                const right = parseTerm();
                result = op === '+' ? result + right : result - right;
            }
            
            recursionDepth--;
            return result;
        }
        
        function parseTerm() {
            let result = parseFactor();
            
            while (index < cleanQuery.length && (cleanQuery[index] === '*' || cleanQuery[index] === '/')) {
                const op = cleanQuery[index];
                index++;
                const right = parseFactor();
                if (op === '*') {
                    result = result * right;
                } else {
                    if (right === 0) throw new Error('Division by zero');
                    result = result / right;
                }
            }
            
            return result;
        }
        
        function parseFactor() {
            if (cleanQuery[index] === '+' || cleanQuery[index] === '-') {
                const op = cleanQuery[index];
                index++;
                const result = parseFactor();
                return op === '-' ? -result : result;
            }
            if (cleanQuery[index] === '(') {
                index++;
                const result = parseExpression();
                if (cleanQuery[index] !== ')') throw new Error('Mismatched parentheses');
                index++;
                return result;
            } else {
                return parseNumber();
            }
        }
        
        function parseNumber() {
            let numStr = '';
            while (index < cleanQuery.length && 
                   (/\d/.test(cleanQuery[index]) || cleanQuery[index] === '.')) {
                numStr += cleanQuery[index];
                index++;
            }
            
            if (numStr === '') throw new Error('Expected number');
            
            if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(numStr)) throw new Error('Invalid number');
            const num = Number(numStr);
            if (isNaN(num)) throw new Error('Invalid number');
            
            return num;
        }
        
        const result = parseExpression();
        
        if (index !== cleanQuery.length) {
            throw new Error('Unexpected characters');
        }
        
        if (isNaN(result) || !isFinite(result)) {
            throw new Error('Invalid calculation');
        }
        
        // Round away binary floating-point noise such as 0.1 + 0.2 = 0.30000000000000004; integers are already exact.
        const answer = Number.isInteger(result) ? result : Number(result.toPrecision(15));
        // English keeps the dot-decimal result; other languages get their decimal separator.
        responseText = localize('The answer is {result}.', { result: CortanaI18n.current() === 'en' ? answer : (answer + 0).toLocaleString(CortanaI18n.locale(), { maximumFractionDigits: 10 }) });
        return createAssistantResponse(responseText, { showWebLink: true });
    } catch (error) {
        responseText = localize("That doesn't look like a valid calculation.");
        return createAssistantResponse(responseText, { showWebLink: true, isError: true });
    }
}

const unclearPlaceReply = localize("I'm not sure which place you mean. Try “weather in Chicago tomorrow”, or “weather tomorrow” for your saved city.");
// Forecast day labels come from CortanaWeather in English.
const WEATHER_DAY_LABELS = { Today: localize('Today'), Tonight: localize('Tonight'), Tomorrow: localize('Tomorrow'), Monday: localize('Monday'), Tuesday: localize('Tuesday'), Wednesday: localize('Wednesday'), Thursday: localize('Thursday'), Friday: localize('Friday'), Saturday: localize('Saturday'), Sunday: localize('Sunday') };

async function getWeather(location, period, exact) {
    const generation = assistantRequestGeneration;
    location = location.trim().replace(/[?!.]+$/, '');
    if (!navigator.onLine) {
        displayAndSpeak(localize('Weather needs an internet connection. Local commands and your Notebook still work offline.'), onActionFinished, { evaPrompt: 'offline' });
        return;
    }
    let responseText;
    try {
        const place = await findWeatherPlace(location, generation);
        if (!place || generation !== assistantRequestGeneration) return;
        if (exact && !CortanaWeather.sameName(location, place.found)) {
            displayAndSpeak(unclearPlaceReply, onActionFinished, {}, false);
            return;
        }
        const { latitude, longitude, name: locationNameForSpeech } = place;

        const isImperial = weatherUnits === 'imperial';
        // English keeps the raw API number ("0", not toLocaleString's "-0" or grouped "1,234.5").
        const number = value => CortanaI18n.current() === 'en' ? value : (value + 0).toLocaleString(CortanaI18n.locale());
        const tempUnit = isImperial ? 'fahrenheit' : 'celsius';
        const windUnit = isImperial ? 'mph' : 'kmh';

        const weatherResponse = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&${period ? CortanaWeather.forecastQuery(period) : 'current_weather=true'}&temperature_unit=${tempUnit}&wind_speed_unit=${windUnit}`, { signal: AbortSignal.timeout(10000) });
        if (generation !== assistantRequestGeneration) return;
        if (!weatherResponse.ok) {
            responseText = localize("Sorry, I couldn't get the weather for {place}.", { place: locationNameForSpeech });
            displayAndSpeak(responseText, onActionFinished, { showWebLink: true }, true);
            return;
        }

        const weatherData = await weatherResponse.json();
        if (generation !== assistantRequestGeneration) return;
        if (period) {
            const days = CortanaWeather.forecast(period, weatherData);
            if (!days.length) {
                responseText = localize("Sorry, I couldn't get that forecast for {place}.", { place: locationNameForSpeech });
                displayAndSpeak(responseText, onActionFinished, { showWebLink: true }, true);
                return;
            }
            // + 0 turns -0 into 0, which toLocaleString would print as "-0".
            const degrees = value => number(Math.round(value) + 0) + (isImperial ? '°F' : '°C');
            const describe = day => {
                const values = { conditions: getWeatherDescription(day.code), high: day.high === undefined ? '' : degrees(day.high), low: degrees(day.low), rain: day.rain };
                if (day.high === undefined) return day.rain === null ? localize('{conditions}, with a low of {low}', values)
                    : localize('{conditions}, with a low of {low}, and a {rain}% chance of precipitation', values);
                return day.rain === null ? localize('{conditions}, with a high of {high} and a low of {low}', values)
                    : localize('{conditions}, with a high of {high} and a low of {low}, and a {rain}% chance of precipitation', values);
            };
            const label = day => WEATHER_DAY_LABELS[day.label] || day.label;
            lastQuery = `weather in ${location} ${period === 'weekend' ? 'this weekend' : period}`;
            responseText = days.length === 1 && period !== 'weekend'
                ? localize('{day} in {place}: {forecast}.', { day: label(days[0]), place: locationNameForSpeech, forecast: describe(days[0]) })
                : localize('This weekend in {place}.', { place: locationNameForSpeech }) + ' ' + days.map(day => localize('{day}: {forecast}.', { day: label(day), forecast: describe(day) })).join(' ');
            displayAndSpeak(responseText, onActionFinished, { showWebLink: true }, false);
            return;
        }
        const { temperature, windspeed, weathercode } = weatherData.current_weather;
        const conditions = getWeatherDescription(weathercode);

        lastQuery = `weather in ${location}`;
        const values = { place: locationNameForSpeech, temperature: number(temperature), conditions, windspeed: number(windspeed) };
        responseText = isImperial
            ? localize('Currently in {place}: {temperature}°F, {conditions}. Wind speed is {windspeed} miles per hour.', values)
            : localize('Currently in {place}: {temperature}°C, {conditions}. Wind speed is {windspeed} kilometers per hour.', values);

        displayAndSpeak(responseText, onActionFinished, { showWebLink: true }, false);

    } catch (error) {
        if (generation !== assistantRequestGeneration) return;
        responseText = localize("Sorry, something went wrong. Try again in a little bit.");
        displayAndSpeak(responseText, onActionFinished, { showWebLink: true }, true);
    }
}

function getWeatherDescription(code) {
    const descriptions = {
        0: localize('clear sky'),
        1: localize('mainly clear'),
        2: localize('partly cloudy'),
        3: localize('overcast'),
        45: localize('foggy'),
        48: localize('depositing rime fog'),
        51: localize('light drizzle'),
        53: localize('moderate drizzle'),
        55: localize('dense drizzle'),
        56: localize('light freezing drizzle'),
        57: localize('dense freezing drizzle'),
        61: localize('slight rain'),
        63: localize('moderate rain'),
        65: localize('heavy rain'),
        66: localize('light freezing rain'),
        67: localize('heavy freezing rain'),
        71: localize('slight snow'),
        73: localize('moderate snow'),
        75: localize('heavy snow'),
        77: localize('snow grains'),
        80: localize('slight rain showers'),
        81: localize('moderate rain showers'),
        82: localize('violent rain showers'),
        85: localize('slight snow showers'),
        86: localize('heavy snow showers'),
        95: localize('thunderstorm'),
        96: localize('thunderstorm with slight hail'),
        99: localize('thunderstorm with heavy hail')
    };
    return descriptions[code] || localize('unknown conditions');
}

// Resolves a spoken place through Open-Meteo. Reports its own failure and returns null when there is nothing to use.
async function findWeatherPlace(location, generation) {
    anim.goToState(AnimationState.THINKING);
    const geoResponse = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1${CortanaI18n.current() === 'en' ? '' : `&language=${CortanaI18n.current()}`}`, { signal: AbortSignal.timeout(10000) });
    if (generation !== assistantRequestGeneration) return null;
    if (!geoResponse.ok) {
        displayAndSpeak(localize('Sorry, I had trouble connecting to the location service.'), onActionFinished, { showWebLink: true }, true);
        return null;
    }

    const geoData = await geoResponse.json();
    if (generation !== assistantRequestGeneration) return null;
    if (!geoData.results || geoData.results.length === 0) {
        displayAndSpeak(localize("Sorry, I couldn't find a location named {location}.", { location }), onActionFinished, { showWebLink: true }, true);
        return null;
    }

    const { name, admin1, country, latitude, longitude } = geoData.results[0];
    return { latitude, longitude, found: name, name: (admin1 && admin1.toLowerCase() !== name.toLowerCase()) ? `${name}, ${admin1}` : `${name}, ${country}` };
}

async function getAirQuality(location, exact = false) {
    const generation = assistantRequestGeneration;
    if (!navigator.onLine) {
        displayAndSpeak(localize('Air quality needs an internet connection. Local commands and your Notebook still work offline.'), onActionFinished, { evaPrompt: 'offline' });
        return;
    }
    try {
        const place = await findWeatherPlace(location, generation);
        if (!place) return;
        if (exact && !CortanaAirQuality.sameName(location, place.found)) {
            displayAndSpeak(localize("Sorry, I'm not sure which place you mean by {location}. Try “air quality in” and the city, like “air quality in Chicago”.", { location }), onActionFinished, { showWebLink: true }, true);
            return;
        }
        const response = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${place.latitude}&longitude=${place.longitude}&current=us_aqi`, { signal: AbortSignal.timeout(10000) });
        if (generation !== assistantRequestGeneration) return;
        const index = response.ok ? (await response.json()).current?.us_aqi : null;
        if (generation !== assistantRequestGeneration) return;
        // The service answers with an empty reading where its air quality model has no coverage.
        if (!Number.isFinite(index)) {
            displayAndSpeak(localize("Sorry, I couldn't get the air quality for {place}.", { place: place.name }), onActionFinished, { showWebLink: true }, true);
            return;
        }
        lastQuery = `air quality in ${location}`;
        const category = { good: localize('good'), moderate: localize('moderate'), 'unhealthy for sensitive groups': localize('unhealthy for sensitive groups'), unhealthy: localize('unhealthy'), 'very unhealthy': localize('very unhealthy'), hazardous: localize('hazardous') }[CortanaAirQuality.category(index)];
        displayAndSpeak(localize('The air quality in {place} is {category} right now, with a US AQI of {index}.', { place: place.name, category, index }), onActionFinished, { showWebLink: true }, false);
    } catch (error) {
        if (generation !== assistantRequestGeneration) return;
        displayAndSpeak(localize("Sorry, something went wrong. Try again in a little bit."), onActionFinished, { showWebLink: true }, true);
    }
}

async function getLocationTimeResponse(rawInput) {
    try {
        const result = await ipcRenderer.invoke('get-time-for-location', rawInput.trim(), timeFormat);
        if (result.ambiguous) {
            const choices = (Array.isArray(result.options) ? result.options : [])
                .filter(option => option &&
                    [option.city, option.country, option.fullQuery].every(isNonEmptyString) &&
                    (option.province == null || typeof option.province === 'string'))
                .map(option => ({
                    label: option.province ? `${option.city}, ${option.province}, ${option.country}` : `${option.city}, ${option.country}`,
                    query: `what is the time in ${option.fullQuery}`
                }));
            if (choices.length === 0) throw new Error('No usable location choices');
            return createAssistantResponse(localize("I found a few places with that name. Which one did you mean?"), {
                showWebLink: true,
                choices
            });
        }
        return createAssistantResponse(localize('The time in {city}, {country} is {time}.', { city: result.city, country: result.country, time: result.time }), { showWebLink: true });
    } catch (error) {
        return createAssistantResponse(localize("Sorry, I couldn't find the time for '{place}'. Please try a more specific city name.", { place: rawInput.trim() }), {
            showWebLink: true,
            isError: true
        });
    }
}

function getLocalTimeResponse() {
    const now = new Date();
    const response = createAssistantResponse(localize('The local time is {time}', { time: now.toLocaleTimeString(CortanaI18n.locale(), formatTimeOptions()) }), { showWebLink: true });
    response.evaPrompt = 'clock';
    return response;
}

function getDate() {
    const now = new Date();
    const text = localize("Today's date is {date}", { date: now.toLocaleDateString(CortanaI18n.locale(), { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) });
    displayAndSpeak(text, onActionFinished, { showWebLink: true }, false);
}

async function getAppVersion() {
    const version = await ipcRenderer.invoke('get-app-version');
    const responseText = localize("I'm running on version {version}.", { version });
    displayAndSpeak(responseText, onActionFinished, {}, false);
}

function updateSaveButtonState() {
    const reminderText = reminderTextInput.value.trim();
    const timeText = reminderTimeInput.value.trim();
    reminderSaveBtn.disabled = !(reminderText && timeText);
}

let reminderFormMode = 'reminder';
function showReminderUI(options = {}) {
    ++reminderFormRevision;
    const { initialText = '', initialTime = '', initialSound = '', initialRecurrence = null, id = null, mode = 'reminder' } = options;
    reminderFormMode = mode === 'calendar' ? 'calendar' : 'reminder';
    const isCalendar = reminderFormMode === 'calendar';
    editingReminderId = isCalendar ? null : id;
    reminderCollectionItem = isCalendar ? undefined : options.collectionItem;
    editingReminderSound = isCalendar ? '' : initialSound;
    const titleEl = reminderContainer.querySelector('.reminder-title');
    const textLabel = reminderContainer.querySelector('label[for="reminder-text-input"]');
    const repeatLabel = reminderContainer.querySelector('label[for="reminder-repeat"]');
    const repeatSelect = document.getElementById('reminder-repeat');
    if (titleEl) titleEl.textContent = isCalendar ? localize('Schedule an event') : localize('What do you want to be reminded about?');
    if (textLabel) textLabel.textContent = isCalendar ? localize('Event') : localize('Remind me to...');
    if (repeatLabel) repeatLabel.hidden = isCalendar;
    if (repeatSelect) {
        repeatSelect.hidden = isCalendar;
        repeatSelect.value = isCalendar ? '' : (initialRecurrence || '');
    }
    document.getElementById('reminder-save-error').hidden = true;

    animationContainer.style.display = '';
    contentWrapper.style.display = 'none';
    setStateActive();
    anim.goToState(AnimationState.IDLE);
    reminderContainer.classList.add('visible');
    contentMotion(reminderContainer);

    reminderTextInput.value = initialText;
    reminderTimeInput.value = initialTime;

    updateSaveButtonState();

    isBusy = false;
    searchBar.disabled = true;
    searchBar.placeholder = isCalendar ? localize('Schedule your event...') : localize('Set your reminder...');

    if (!initialText) {
        reminderTextInput.focus();
    } else {
        reminderTimeInput.focus();
    }
}

const temporalNumberWords = {
    'zero': 0,
    'one': 1,
    'two': 2,
    'three': 3,
    'four': 4,
    'five': 5,
    'six': 6,
    'seven': 7,
    'eight': 8,
    'nine': 9,
    'ten': 10,
    'eleven': 11,
    'twelve': 12,
    'thirteen': 13,
    'fourteen': 14,
    'fifteen': 15,
    'sixteen': 16,
    'seventeen': 17,
    'eighteen': 18,
    'nineteen': 19,
    'twenty': 20,
    'thirty': 30,
    'forty': 40,
    'fifty': 50,
    'sixty': 60,
    'seventy': 70,
    'eighty': 80,
    'ninety': 90
};

function parseTemporalNumberWords(sequence) {
    if (/^-|-$|--/.test(sequence)) return null;
    const words = sequence.toLowerCase().split(/[\s-]+/).filter(Boolean);
    if (!words.length) return null;
    const [first, second] = words.map(word => Object.hasOwn(temporalNumberWords, word) ? temporalNumberWords[word] : null);
    if (words.length === 1) return first;
    return words.length === 2 && first >= 20 && first % 10 === 0 && second >= 1 && second <= 9 ? first + second : null;
}

// "One on one" is not 1:00; a bare number is only a clock after "at".
function isLoneNumber(text) {
    return /^\d+$/.test(text.trim()) || Object.hasOwn(temporalNumberWords, text.trim().toLowerCase());
}

function normalizeTemporalNumberWords(text) {
    const wordPattern = Object.keys(temporalNumberWords).join('|');
    const pattern = new RegExp(
        `\\b((?:${wordPattern})(?:[\\s-](?:${wordPattern}))*)\\s+(seconds?|minutes?|hours?|days?)\\b`,
        'gi'
    );
    return text.replace(pattern, (match, value, unit) => {
        const parsed = parseTemporalNumberWords(value);
        return parsed === null ? match : `${parsed} ${unit.toLowerCase()}`;
    });
}

function parseReminderRequest(fullText) {
    const text = fullText.trim();

    const timeFirst = text.match(
        /^(?:(?:in|at|on)\s+)?(.+?)\s+to\s+(.+)$/i
    );

    // "One to one with Sam": a bare number before "to" is text unless it follows "at".
    if (timeFirst && !(isLoneNumber(timeFirst[1]) && !/^at\s/i.test(text))) {
        const parsedDate = parseDateTime(timeFirst[1].trim());
        if (parsedDate) {
            // "tomorrow to call mom at 3 pm": a trailing clock belongs to the day in front.
            const clock = timeFirst[2].match(/^(.+)\s+at\s+(.+)$/i);
            const withClock = clock && parseDateTime(`${timeFirst[1].trim()} at ${clock[2]}`);
            return {
                reminderText: (withClock ? clock[1] : timeFirst[2]).trim(),
                timeText: formatDateTimeForInput(withClock || parsedDate),
            };
        }
    }

    const dayTime = text.match(
        /^(.*?)\s*\b(tomorrow|tonight|today|(?:next\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b\s+(?:at|on|in)\s+(.+)$/i
    );

    const dayTimeText = dayTime?.[1].replace(/(?:^|\s+)(?:on|at)$/i, '').trim();
    if (dayTimeText) {
        const parsedDate = parseDateTime(
            `${dayTime[2]} ${dayTime[3].trim()}`.trim()
        );
        if (parsedDate) {
            return {
                reminderText: dayTimeText,
                timeText: formatDateTimeForInput(parsedDate),
            };
        }
    }

    const timeOnly = !isLoneNumber(text) && parseDateTime(text);
    if (timeOnly) {
        return {
            reminderText: '',
            timeText: formatDateTimeForInput(timeOnly),
        };
    }

    // The reminder itself may contain in/at/on, so use the first split whose
    // remainder is entirely a time.
    for (const textFirst of text.matchAll(/\s(?:in|at|on)(?=\s)/gi)) {
        const reminderText = text.slice(0, textFirst.index).trim();
        const rest = text.slice(textFirst.index + textFirst[0].length).trim();
        if (!/at$/i.test(textFirst[0]) && isLoneNumber(rest)) continue;
        // "check in at 3 pm": let the later "at" split so the particle stays.
        if (/^(?:in|at|on)\s/i.test(rest)) continue;
        const parsedDate = reminderText && parseDateTime(rest);
        if (parsedDate) {
            return {
                reminderText,
                timeText: formatDateTimeForInput(parsedDate),
            };
        }
    }

    return {
        reminderText: text,
        timeText: '',
    };
}

function parseDateTime(text) {
    const now = new Date();
    text = normalizeTemporalNumberWords(text.toLowerCase().trim().replace(/[!.?]+$/, ''));
    // Parse durations before clock times, and consume the entire input. Date's
    // setHours silently normalizes invalid clocks such as 25:00 or 12:75.
    text = text.replace(/^(?:in )?an? (hour|minute|second|day)$/, '1 $1')
        .replace(/^(in )?half (?:an? )?hour$/, '30 minutes');
    const relative = text.match(/^(?:in\s+)?(\d+)\s*(second|minute|hour|day)s?$/);
    if (relative) {
        const ms = Number(relative[1]) * { second: 1000, minute: 60000, hour: 3600000, day: 86400000 }[relative[2]];
        const result = new Date(now.getTime() + ms);
        return ms > 0 && Number.isSafeInteger(ms) && Number.isFinite(result.getTime()) ? result : null;
    }

    const date = new Date(now);
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    text = text.replace(/^on\s+/, '');
    const day = text.match(/(?:\bon\s+)?\b(today|tonight|tomorrow|(?:next\s+)?sunday|(?:next\s+)?monday|(?:next\s+)?tuesday|(?:next\s+)?wednesday|(?:next\s+)?thursday|(?:next\s+)?friday|(?:next\s+)?saturday)\b/);
    if (day) {
        if (day[1] === 'tomorrow') date.setDate(date.getDate() + 1);
        const index = days.indexOf(day[1].replace(/^next\s+/, ''));
        if (index >= 0) date.setDate(date.getDate() + ((index - now.getDay() + 7) % 7 || 7));
        text = text.replace(day[0], '').trim();
    }
    text = text.replace(/^at\s+/, '').trim();
    if (!text) {
        if (!day) return null;
        date.setHours(day[1] === 'tonight' ? 21 : 9, 0, 0, 0);
        return date;
    }

    // Local dictation can return "seven thirty p m" instead of "7:30 PM".
    text = text.replace(/\s*o['’]?clock\b/, '').replace(/\b([ap])\.?\s*m\.?$/, '$1m').replace(/^noon$/, '12 pm').replace(/^midnight$/, '12 am');
    const spokenClock = text.match(/^([a-z]+|\d{1,2})(?: (?!am$|pm$)(?:oh )?([a-z -]+?|\d{2}))?(?: (am|pm))?$/);
    if (spokenClock) {
        const number = value => /^\d+$/.test(value) ? Number(value) : parseTemporalNumberWords(value);
        const hour = number(spokenClock[1]), minutes = spokenClock[2] ? number(spokenClock[2]) : 0;
        if (hour !== null && minutes !== null) text = hour + ':' + String(minutes).padStart(2, '0') + (spokenClock[3] || '');
    }
    const clock = text.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
    if (!clock) return null;
    let hour = Number(clock[1]);
    const minute = Number(clock[2] || 0);
    const ampm = clock[3];
    if (minute > 59 || (ampm ? hour < 1 || hour > 12 : hour > 23)) return null;
    if (ampm) hour = hour % 12 + (ampm === 'pm' ? 12 : 0);
    else if (day?.[1] === 'tonight' && hour >= 1 && hour <= 11) hour += 12;
    date.setHours(hour, minute, 0, 0);
    // A clock without an explicit day means its next occurrence.
    if (!day && date <= now) date.setDate(date.getDate() + 1);
    return date;
}

function formatDateTimeForInput(date) {
    const pad = (num) => num.toString().padStart(2, '0');
    const year = date.getFullYear();
    const month = pad(date.getMonth() + 1);
    const day = pad(date.getDate());
    const hours = pad(date.getHours());
    const minutes = pad(date.getMinutes());
    return `${year}-${month}-${day}T${hours}:${minutes}`;
}

let savingReminder = false;
let reminderFormRevision = 0;
async function deleteReminder(id, button, status) {
    button.disabled = true; status.hidden = true;
    try {
        const result = await ipcRenderer.invoke('remove-reminder', id);
        if (!result.success) { status.textContent = result.error; status.hidden = false; }
        return result.success;
    } catch (_) { status.textContent = localize('Could not delete this reminder. It is still scheduled; try again.'); status.hidden = false; return false; }
    finally { button.disabled = false; }
}
async function onSaveReminder() {
    if (savingReminder) return;
    const formRevision = reminderFormRevision;
    const reminder = reminderTextInput.value.trim();
    const reminderDate = new Date(reminderTimeInput.value);
    const status = document.getElementById('reminder-save-error');
    const showError = message => { status.textContent = message; status.hidden = false; };
    if (!reminder || !Number.isFinite(reminderDate.getTime())) {
        showError(localize('Enter a reminder and a valid date and time.')); return;
    }
    if (reminderDate.getTime() <= Date.now()) {
        showError(localize('Choose a time in the future.')); reminderTimeInput.focus(); return;
    }
    const isCalendar = reminderFormMode === 'calendar';
    const wasEditing = !isCalendar && !!editingReminderId;
    const reminderPayload = { reminder, collectionItem: reminderCollectionItem, reminderTime: reminderDate.toISOString(),
        sound: editingReminderSound || reminderSoundSettingInput.value || 'notify.wav',
        recurrence: document.getElementById('reminder-repeat').value || null };
    savingReminder = true; reminderSaveBtn.disabled = true; reminderSaveBtn.textContent = localize('Saving...');
    document.getElementById('reminder-repeat').disabled = true;
    reminderCancelBtn.disabled = true; reminderTextInput.disabled = true; reminderTimeInput.disabled = true; status.hidden = true;
    let result;
    try {
        result = isCalendar
            ? await ipcRenderer.invoke('create-calendar-event', { title: reminder, dateTime: reminderDate.toISOString() })
            : await ipcRenderer.invoke(wasEditing ? 'update-reminder' : 'set-reminder',
                wasEditing ? { id: editingReminderId, ...reminderPayload } : reminderPayload);
    } catch (_) {
        result = { success: false, error: isCalendar ? localize("I couldn't prepare that calendar event. Try again.") : localize('Could not save this reminder. Your draft is still here; try again.') };
    }
    finally {
        savingReminder = false; reminderSaveBtn.textContent = localize('Save');
        document.getElementById('reminder-repeat').disabled = false;
        reminderCancelBtn.disabled = false; reminderTextInput.disabled = false; reminderTimeInput.disabled = false;
        updateSaveButtonState();
    }
    if (formRevision !== reminderFormRevision) return;
    if (!result.success) { showError(result.error || (isCalendar ? localize("I couldn't prepare that calendar event. Try again.") : localize('Could not save this reminder. Your draft is still here; try again.'))); return; }
    // Navigation during the write must not reopen a form or interrupt another page.
    if (!reminderContainer.classList.contains('visible')) return;
    editingReminderId = null; editingReminderSound = null; reminderFormMode = 'reminder';
    reminderContainer.classList.remove('visible'); animationContainer.style.display = ''; contentWrapper.style.display = 'block';
    searchBar.disabled = false; searchBar.placeholder = localize('Type here to search'); clearSearchBar(); setStateActive();
    const friendlyTime = reminderDate.toLocaleString(CortanaI18n.locale(), formatDateTimeOptions());
    const text = isCalendar
        ? (result.provider === 'google'
            ? localize('I\'ve added "{title}" to your Google Calendar for {time}.', { title: reminder, time: friendlyTime })
            : localize('I\'ve opened "{title}" for {time} in your calendar app. Save it there to add it to your calendar.', { title: reminder, time: friendlyTime }))
        : (wasEditing ? localize("Done. I've updated your reminder.") :
            localize('OK. I\'ll remind you to "{reminder}" on {time}.', { reminder, time: friendlyTime }));
    displayAndSpeak(text, onActionFinished, { evaPrompt: wasEditing ? 'updateReminder' : undefined }, false);
}

async function handleOpenApplication(appName, silent = false) {
    const generation = assistantRequestGeneration;
    // Handle special Windows commands
    const specialCommands = {
        ...(isLinux && { 'system settings': 'settings', 'terminal': 'terminal', 'file manager': 'explorer',
            'system monitor': 'taskmgr', 'text editor': 'notepad', 'screenshot': 'snippingtool' }),
        'settings': 'ms-settings:',
        'windows settings': 'ms-settings:',
        'windows update': 'ms-settings:windowsupdate',
        'update & security': 'ms-settings:windowsupdate',
        'update and security': 'ms-settings:windowsupdate',
        'control panel': 'control',
        'task manager': 'taskmgr',
        'command prompt': 'cmd',
        'cmd': 'cmd',
        'powershell': 'powershell',
        'notepad': 'notepad',
        'calculator': 'calc',
        'paint': 'mspaint',
        'snipping tool': 'snippingtool',
        'file explorer': 'explorer',
        'explorer': 'explorer'
    };
    
    const appNameLower = appName.toLowerCase();
    if (specialCommands[appNameLower]) {
        const command = specialCommands[appNameLower];
        ipcRenderer.send('run-special-command', command);
        if (!silent) displayAndSpeak(localize('Opening {app}...', { app: appName }), onActionFinished, {}, false);
        else { isBusy = false; setStateIdle(); }
        return;
    }
    
    let searching = true;
    if (silent) anim.goToState(AnimationState.WORKING);
    else displayAndSpeak(localize('Looking for {app}...', { app: appName }), () => {
        if (generation === assistantRequestGeneration && searching) anim.goToState(AnimationState.WORKING);
    }, {}, false);

    const apps = await ipcRenderer.invoke('find-application', appName);
    searching = false;
    if (generation !== assistantRequestGeneration) return;

    if (apps.length === 0) {
        anim.goToState(AnimationState.THINKING);
        const fallbackResult = await ipcRenderer.invoke('open-application-fallback', appName);
        if (generation !== assistantRequestGeneration) return;
        if (fallbackResult.success) {
            if (!silent) {
                const responseText = localize('I couldn\'t find "{app}" in your Start Menu, but I\'m opening it directly.', { app: appName });
                displayAndSpeak(responseText, onActionFinished, {}, false);
            } else { isBusy = false; setStateIdle(); }
        } else {
            if (!silent) {
                const responseText = localize('I couldn\'t open "{app}". Check that it\'s installed.', { app: appName });
                displayAndSpeak(responseText, onActionFinished, {}, true);
            } else { isBusy = false; setStateIdle(); }
        }
    } else if (apps.length === 1) {
        ipcRenderer.send('open-path', apps[0].path, 'open-application');
        if (!silent) {
            const responseText = localize('Opening {app}...', { app: apps[0].name });
            displayAndSpeak(responseText, onActionFinished, {}, false);
        } else { isBusy = false; setStateIdle(); }
    } else if (silent) {
        ipcRenderer.send('open-path', apps[0].path, 'open-application');
        isBusy = false;
        setStateIdle();
    } else {
        let responseText = localize("I found a few options. Which one did you mean?");
        
        resultsDisplay.innerHTML = '';
        const p = document.createElement('p');
        p.className = 'fade-in-item';
        p.style.marginBottom = '10px';
        p.textContent = responseText;
        resultsDisplay.appendChild(p);

        apps.slice(0, 5).forEach((app, index) => {
            const btn = document.createElement('button');
            btn.textContent = app.name;
            btn.className = 'choice-button fade-in-item';
            btn.onclick = () => {
                ipcRenderer.send('open-path', app.path, 'open-application');
                displayAndSpeak(localize('Opening {app}...', { app: app.name }), onActionFinished, {}, false);
            };
            resultsDisplay.appendChild(btn);
        });

        anim.goToState(AnimationState.SPEAKING_BEGIN);
        speak(responseText, onActionFinished);
        showWebLink();
    }
}

// Alarms are saved with the English text 'Alarm'; translate it only when shown.
const reminderDisplayText = text => text === 'Alarm' ? localize('Alarm') : text;
function reminderSchedule(reminder) {
    const recurrence = { daily: localize('daily'), weekdays: localize('weekdays'), weekly: localize('weekly') }[reminder.recurrence] || reminder.recurrence;
    const date = new Date(reminder.time).toLocaleString(CortanaI18n.locale(), formatReminderListOptions());
    return recurrence ? `${date} · ${recurrence}` : date;
}
async function showReminders() {
    const reminders = await ipcRenderer.invoke('get-reminders');
    resultsDisplay.innerHTML = '';

    let responseText;
    if (reminders.length === 0) {
        responseText = localize("You don't have any reminders set.");
        const p = document.createElement('p');
        p.className = 'fade-in-item';
        p.textContent = responseText;
        resultsDisplay.appendChild(p);
    } else {
        responseText = localize("Here are your reminders.");
        const p = document.createElement('p');
        p.className = 'fade-in-item reminder-list-title';
        p.textContent = responseText;
        resultsDisplay.appendChild(p);

        const list = document.createElement('div');
        list.className = 'reminder-list';
        resultsDisplay.appendChild(list);

        reminders.sort((a, b) => new Date(a.time) - new Date(b.time));

        reminders.forEach(reminder => {
            const item = document.createElement('div');
            item.className = 'reminder-list-item fade-in-item';

            const textContainer = document.createElement('div');
            textContainer.className = 'reminder-text-container';

            const text = document.createElement('span');
            text.textContent = reminderDisplayText(reminder.text);
            text.className = 'reminder-text';

            const time = document.createElement('span');
            const reminderDate = new Date(reminder.time);
            time.textContent = reminderSchedule(reminder);
            time.className = 'reminder-time';

            textContainer.appendChild(text);
            textContainer.appendChild(time);

            const actions = document.createElement('div');
            actions.className = 'reminder-item-actions';

            const editBtn = document.createElement('button');
            editBtn.textContent = localize('Edit');
            editBtn.className = 'reminder-action-btn';
            editBtn.onclick = () => {
                setStateActive();
                showReminderUI({
                    initialText: reminder.text,
                    initialTime: formatDateTimeForInput(reminderDate),
                    // Use the sound property if available, otherwise default to settings
                    initialSound: reminder.sound || reminderSound || "notify.wav", initialRecurrence: reminder.recurrence,
                    id: reminder.id
                });
            };

            const deleteBtn = document.createElement('button');
            deleteBtn.textContent = localize('Delete');
            deleteBtn.className = 'reminder-action-btn delete';
            deleteBtn.setAttribute('aria-label', localize('Delete {reminder}', { reminder: reminderDisplayText(reminder.text) }));
            const deletionStatus = document.createElement('p'); deletionStatus.setAttribute('role','status'); deletionStatus.hidden = true; item.appendChild(deletionStatus);
            deleteBtn.onclick = async () => { if (await deleteReminder(reminder.id, deleteBtn, deletionStatus)) await showReminders(); };

            actions.appendChild(editBtn);
            actions.appendChild(deleteBtn);
            item.appendChild(textContainer);
            item.appendChild(actions);
            list.appendChild(item);
        });
    }

    // For interactive lists like reminders, speak but keep the UI active for interaction
    anim.goToState(AnimationState.SPEAKING_BEGIN);
    speak(responseText, () => {
        isBusy = false;
        searchBar.disabled = false;
        searchBar.placeholder = localize('Type here to search');
        anim.goToState(AnimationState.SPEAKING_END, { nextState: AnimationState.TRANSITION_TO_IDLE });
    });
}

function stopTimerPanelInterval() {
    if (timerPanelInterval) {
        clearInterval(timerPanelInterval);
        timerPanelInterval = null;
    }
}

async function cancelActiveTimer(id = activeTimerId) {
    if (id === null) return false;
    const result = await ipcRenderer.invoke('cancel-timer',id);
    if (!result.success) { displayAndSpeak(result.error,onActionFinished,{},true);return false; }
    if(id===activeTimerId) { activeTimerId=null; timerEndTime=null; timerDuration=null; activeTimerLabel=null; clearInterval(timerCountdownInterval);timerCountdownInterval=null; }
    return true;
}
async function cancelNamedTimer(name) {
    const generation=assistantRequestGeneration;
    const timers=await ipcRenderer.invoke('get-timers');
    if(generation!==assistantRequestGeneration)return;
    const matches=name?timers.filter(t=>t.label.toLowerCase()===name.toLowerCase().trim()):timers;
    if(matches.length!==1) { if(!matches.length)displayAndSpeak(localize("I couldn't find that timer."),onActionFinished);else await showTimersPanel();return; }
    if(await cancelActiveTimer(matches[0].id) && generation===assistantRequestGeneration)displayAndSpeak(localize('Timer cancelled.'),onActionFinished,{ evaPrompt: 'cancelTimer' });
}
async function showTimersPanel({announce=true,includeClock=false} = {}) {
    const generation=assistantRequestGeneration;
    stopTimerPanelInterval();
    const [timers, ringing] = await Promise.all([
        ipcRenderer.invoke('get-timers'), includeClock ? ringingTimerSummary() : '',
    ]);
    if(generation!==assistantRequestGeneration)return;
    resultsDisplay.replaceChildren();
    const title=document.createElement('p');title.className='reminder-list-title';title.textContent=ringing || (timers.length?localize('Your timers'):localize("You don't have any timers running."));resultsDisplay.append(title);
    const list=document.createElement('div');list.id='timer-list';list.className='reminder-list';resultsDisplay.append(list);
    const labels=[];
    for(const timer of timers) {
      const row=document.createElement('div');row.className='reminder-list-item';
      const body=document.createElement('div');body.className='reminder-text-container';
      const name=document.createElement('span');name.className='reminder-text';name.textContent=timer.label||localize('Timer');
      const time=document.createElement('span');time.className='reminder-time';body.append(name,time);
      const cancel=document.createElement('button');cancel.className='reminder-action-btn delete';cancel.textContent=localize('Cancel');cancel.setAttribute('aria-label',localize('Cancel {timer}',{timer:name.textContent}));
      cancel.onclick=async()=>{cancel.disabled=true;if(await cancelActiveTimer(timer.id))await showTimersPanel();else cancel.disabled=false;};
      row.append(body,cancel);list.append(row);labels.push({time,endTime:timer.endTime});
    }
    const update=()=>{for(const {time,endTime} of labels){const seconds=Math.max(0,Math.ceil((endTime-Date.now())/1000));time.textContent=localize('{time} remaining',{time:`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`}); } if(!list.isConnected)stopTimerPanelInterval();};
    update();if(timers.length)timerPanelInterval=setInterval(update,500);
    if(announce) {
        const count = timers.length ? plural('You have {count} timer running.','You have {count} timers running.',timers.length) : '';
        anim.goToState(AnimationState.SPEAKING_BEGIN);
        speak([ringing, count].filter(Boolean).join(' ') || title.textContent, onActionFinished);
    }
}

// Local productivity commands share the same deterministic routing for typing and speech.
async function handleListCommand(query) {
    const generation=assistantRequestGeneration;
    const command=CortanaLists.parse(query);if(!command)return;
    const previous=structuredClone(notebookData);
    const result=CortanaLists.apply(notebookData,command,()=>crypto.randomUUID());
    if(result.changed && !await persistNotebook()) { notebookData=previous;renderTodos();displayAndSpeak(localize("I couldn't save that list change. Please try again."),onActionFinished,{},true);return; }
    if(generation!==assistantRequestGeneration)return;
    if(result.listId)selectedListId=result.listId;
    renderTodos();
    displayAndSpeak(result.message,onActionFinished,{},!result.success);
    if(result.listId) {
      const button=document.createElement('button');button.className='choice-button neutral';button.textContent=localize('Open list');button.onclick=()=>openNotebook('todos');resultsDisplay.append(button);
    }
}
async function handleCollectionCommand(query) {
    const generation = assistantRequestGeneration;
    const command = CortanaCollections.parse(query); if (!command) return;
    const result = await updateCollections(data => CortanaCollections.apply(data, command, () => crypto.randomUUID()));
    if (generation !== assistantRequestGeneration) return;
    selectedCollectionId = result.collectionId || null;
    renderCollections();
    displayAndSpeak(result.message, onActionFinished, {}, !result.success);
    if (result.collectionId || command.action === 'open') {
        const button = document.createElement('button'); button.className = 'choice-button neutral'; button.textContent = result.collectionId ? localize('Open collection') : localize('Open collections');
        button.onclick = () => openNotebook('collections'); resultsDisplay.append(button);
    }
}
function parseRecurringRequest(text) {
    const match=text.trim().match(/^(.+?) (?:every (day|weekday|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|daily|on weekdays) at (.+)$/i);
    if(!match)return null;
    const frequency=(match[2]||(/on weekdays/i.test(match[0])?'weekday':'day')).toLowerCase();
    let date=parseDateTime((['day','weekday'].includes(frequency)?'':frequency+' at ')+match[3]);
    if(!date)return null;
    if(frequency==='weekday')while([0,6].includes(date.getDay()))date.setDate(date.getDate()+1);
    return {reminderText:match[1],timeText:formatDateTimeForInput(date),recurrence:frequency==='day'?'daily':frequency==='weekday'?'weekdays':'weekly'};
}
async function showMyDay() {
    openNotebook('day');
    isBusy = false;
    return renderMyDay({ announce: true });
}
let myDayGeneration = 0;
async function renderMyDay({ announce = false } = {}) {
    const generation = ++myDayGeneration;
    const request = assistantRequestGeneration;
    const current = () => generation === myDayGeneration && request === assistantRequestGeneration &&
        notebookPage === 'day' && document.getElementById('notebook-sidebar').classList.contains('visible');
    const content = document.getElementById('notebook-day-content');
    const status = document.getElementById('notebook-day-status');
    const name = notebookData.profile?.name.trim();
    document.getElementById('notebook-day-greeting').textContent = name ? localize("Here's your day, {name}", { name }) : localize("Here's your day");
    document.getElementById('notebook-day-date').textContent = new Date().toLocaleDateString(CortanaI18n.locale(), { weekday: 'long', month: 'long', day: 'numeric' });
    content.replaceChildren();
    status.textContent = localize('Getting your day ready...');
    try {
        const [reminders, timers, calendar] = await Promise.all([
            ipcRenderer.invoke('get-reminders'),
            ipcRenderer.invoke('get-timers'),
            ipcRenderer.invoke('get-calendar-events', { days: 7, refresh: true }).catch(() => ({ success: true, connected: false, events: [], dueTasks: [] })),
        ]);
        if (!current()) return;
        const end = new Date(); end.setHours(23, 59, 59, 999);
        const due = reminders.filter(r => Date.parse(r.time) <= end.getTime()).sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
        const pending = CortanaLists.all(notebookData).flatMap(list => list.items.filter(item => !item.done).map(item => ({ list: list.name, text: item.text })));
        const allCalendarEvents = Array.isArray(calendar?.events) ? calendar.events : [];
        const calendarEvents = allCalendarEvents.filter(ev => Date.parse(ev.start) <= end.getTime());
        const upcomingEvents = allCalendarEvents.filter(ev => Date.parse(ev.start) > end.getTime()).slice(0, 6);
        status.textContent = '';
        const formatUpcomingDate = ev => {
            const d = new Date(ev.start);
            const dayPart = d.toLocaleDateString(CortanaI18n.locale(), { weekday: 'short', month: 'short', day: 'numeric' });
            return ev.allDay ? dayPart : `${dayPart} · ${d.toLocaleTimeString(CortanaI18n.locale(), formatTimeOptions())}`;
        };
        const sections = [
            ...(calendar?.connected ? [[
                localize('Today’s calendar'),
                calendarEvents.map(ev => ({
                    text: ev.title,
                    detail: ev.allDay
                        ? localize('All day')
                        : new Date(ev.start).toLocaleTimeString(CortanaI18n.locale(), formatTimeOptions()),
                })),
                localize('No calendar events today.'),
            ]] : []),
            ...(calendar?.connected && upcomingEvents.length ? [[
                localize('Coming up this week'),
                upcomingEvents.map(ev => ({
                    text: ev.title,
                    detail: formatUpcomingDate(ev),
                })),
                '',
            ]] : []),
            [localize('Today’s reminders'), due.map(r => ({ text: reminderDisplayText(r.text), detail: new Date(r.time).toLocaleTimeString(CortanaI18n.locale(), formatTimeOptions()) })), localize('No reminders today.')],
            [localize('Things to do'), pending.map(item => ({ text: item.text, detail: item.list })), localize('All clear.')],
            [localize('Timers'), timers.map(t => ({ text: t.label || localize('Timer'), detail: plural('{count} min remaining', '{count} min remaining', Math.ceil(t.remaining / 60000)) })), localize('No timers running.')]
        ];
        for (const [title, items, empty] of sections) {
            const section = document.createElement('section'); section.className = 'notebook-summary-section';
            const heading = document.createElement('h2'); heading.textContent = title; section.append(heading);
            for (const item of items) {
                const row = document.createElement('div'); row.className = 'notebook-summary-row';
                const text = document.createElement('span'); text.textContent = item.text;
                const detail = document.createElement('span'); detail.className = 'notebook-secondary'; detail.textContent = item.detail;
                row.append(text, detail); section.append(row);
            }
            if (!items.length) { const text = document.createElement('p'); text.className = 'notebook-secondary'; text.textContent = empty; section.append(text); }
            content.append(section);
        }
        if (announce) {
            const counts = { name, reminders: plural('{count} reminder', '{count} reminders', due.length), items: plural('{count} item', '{count} items', pending.length), timers: plural('{count} running timer', '{count} running timers', timers.length) };
            const calendarPrefix = calendar?.connected && calendarEvents.length > 0
                ? plural('{count} calendar event today, ', '{count} calendar events today, ', calendarEvents.length)
                : '';
            const emptyDay = due.length === 0 && pending.length === 0 && timers.length === 0 && calendarEvents.length === 0;
            speak(
                calendarPrefix + (name ? localize("{name}'s day: {reminders} today, {items} to do, and {timers}.", counts) : localize('Your day: {reminders} today, {items} to do, and {timers}.', counts)),
                undefined,
                emptyDay ? 'myDayEmpty' : 'myDay'
            );
        }
    } catch (_) {
        if (current()) status.textContent = localize("I couldn't load your day. Open My day again to try once more.");
    }
}
async function rememberName(name) {
    const previous=notebookData.profile.name;
    notebookData.profile.name=name.trim();
    if(await persistNotebook()){document.getElementById('notebook-name').value=notebookData.profile.name;displayAndSpeak(localize("I'll call you {name}. Try “my day” for your personal summary.",{name:notebookData.profile.name}),onActionFinished);}
    else {notebookData.profile.name=previous;displayAndSpeak(localize("I couldn't save your name. Please try again."),onActionFinished,{},true);}
}

const priorityCommands = [
    {regex:/^(?:create|make)(?: a| my)? .+ list[.!?]*$|^add .+ to (?:my |the )?.+ list[.!?]*$|^(?:show|read|open)(?: me)? (?:my |the )?.+ list[.!?]*$|^(?:mark|check off) .+ (?:on|in|from) (?:my |the )?.+ list[.!?]*$|^remove .+ from (?:my |the )?.+ list[.!?]*$/i,handler:(match,original)=>handleListCommand(original||match[0])},
    {regex:CortanaCollections.commandPattern,handler:(match,original)=>handleCollectionCommand(original||match[0])},
    {regex:/^(?:my day|show my day|what(?:'s| is) on my (?:day|agenda)|daily (?:summary|briefing))[.!?]*$/i,handler:showMyDay},
    {regex:/^(?:what(?:'s| is) my name|who am i)[?!.]*$/i,handler:()=>displayAndSpeak(notebookData.profile?.name.trim()?localize("You're {name}.",{name:notebookData.profile.name.trim()}):localize("You haven't told me your name yet. Say “call me” followed by your name."),onActionFinished)},
    // shortcut: a word list cannot tell every adjective ("call me irresponsible") from a name; widen it when a phrase is reported.
    {regex:/^call me (?!(?:a|an|the|back|later|maybe|now|right|up|again|sometime|soon|when|once|as|if|at|on|in|by|for|to|via|with|after|before|during|every|this|next|first|directly|home|tomorrow|tonight|please|around|anytime|whenever|whatever|what|anything|something|asap|crazy|old)(?=[\s,.!?]|$))(?!.*\s(?:when|once|if|after|before|at|tomorrow|tonight|lyrics|song|meaning|movie)(?=[\s,.!?]|$))(\p{L}[\p{L}'. -]{0,79}?)(?:,? (?:please|right now|now|from now on|cortana))*[.!?]*$/iu,handler:match=>rememberName(match[1])},
    { regex: /^(?:open|show)(?: my)? (desktop|documents|downloads|pictures|music|videos|home)(?: folder)?$/i,
      handler: async match => {
        const generation = assistantRequestGeneration;
        anim.goToState(AnimationState.WORKING);
        const result = await ipcRenderer.invoke('open-local-folder', match[1].toLowerCase());
        if (generation !== assistantRequestGeneration) return;
        const id = match[1].toLowerCase();
        const folder = { desktop: localize('desktop'), documents: localize('documents'), downloads: localize('downloads'), pictures: localize('pictures'), music: localize('music'), videos: localize('videos'), home: localize('home') }[id];
        // Untranslated names keep the user's own wording, as before.
        displayAndSpeak(result.success ? localize('Opening {folder}.', { folder: folder === id ? match[1] : folder }) : result.error, onActionFinished, {}, !result.success);
      } },
    { regex: /^(?:open |show |my )?(?:notebook|to[ -]?do(?: list)?)$/i,
      handler: () => { isBusy = false; openNotebook(); } },
    { regex: /^(?:open|show)(?: my)? (notes|lists)$/i,
      handler: match => { isBusy = false; openNotebook(); selectNotebookPage(match[1].toLowerCase() === 'notes' ? 'notes' : 'todos'); } },
    {
        regex: /^(drum ?roll)(,)?( please)?(!|\.|\?)?$/i,
        handler: () => {
            const generation = assistantRequestGeneration;
            const current = () => generation === assistantRequestGeneration;
            const playDrumroll = () => {
                playCue(drumrollSound, { rewind: false, isCurrent: current });
                drumrollSound.onended = () => { if (current()) onActionFinished(); };
            };
            displayAndSpeak(localize("Here goes nothing!"), playDrumroll, {}, false);
        }
    },
    {
        regex: /^(?:show|what are|list|do i have any|my|what are my) reminders[?!.]*$/i,
        handler: () => {
            showReminders();
        }
    },
    {
        regex: /^(?:remind me(?: to)?|create a reminder(?: for)?)\s(.+)/i,
        handler: (match, originalQuery) => {
            const source = (originalQuery || match[0]).trim();
            const stripped = source.replace(
                /^(?:remind me(?: to)?|create a reminder(?: for)?)\s+/i,
                ''
            );
            const recurring = parseRecurringRequest(stripped);
            const { reminderText, timeText } = recurring || parseReminderRequest(stripped);
            const item = reminderText.match(/^(?:about )?(.+?) (?:in|from) my (.+?) collection[.!?]*$/i);
            if (item) return requestItemReminder(item[1], item[2], timeText, recurring?.recurrence);
            showReminderUI({ initialText: reminderText, initialTime: timeText, initialRecurrence: recurring?.recurrence });
        }
    },
    {
        regex: /^(set a reminder|create a reminder|remind me)$/i,
        handler: () => {
            displayAndSpeak(localize("Sure, what would you like me to remind you about?"), () => {
                showReminderUI({});
            }, { evaPrompt: 'reminder' }, false);
        }
    },
    {
        regex: CortanaAirQuality.commandPattern,
        handler: (_match, originalQuery) => {
            const request = CortanaAirQuality.parse(originalQuery || _match[0]);
            const location = request?.location === null ? notebookData.profile?.weatherCity?.trim() : request?.location;
            if (location) { getAirQuality(location, request.exact); return; }
            displayAndSpeak(localize("Which city should I check? Try “air quality in Chicago”. You can save a city in Settings > Search for “my air quality”."), onActionFinished, {}, false);
        }
    },
    {
        regex: CortanaWeather.commandPattern,
        handler: (_match, originalQuery) => {
            const request = CortanaWeather.parse(originalQuery || _match[0]);
            if (request?.unclearPlace) {
                displayAndSpeak(unclearPlaceReply, onActionFinished, {}, false);
                return;
            }
            if (request?.unsupportedPeriod) {
                displayAndSpeak(localize("I can check the weather up to a week ahead. Try “weather tomorrow” or “weather in Chicago on Friday”."), onActionFinished, {}, false);
                return;
            }
            const location = request?.location === null ? notebookData.profile?.weatherCity?.trim() : request?.location;
            if (location) { getWeather(location, request.period, request.exact); return; }
            displayAndSpeak(localize("Which city should I check? Try “weather in Chicago”. You can save a city in Settings > Search for “my weather”."), onActionFinished, {}, false);
        }
    },
];

function safeArtworkUrl(url) {
    if (typeof url !== 'string') return null;
    const trimmed = url.trim();
    if (/^https:\/\//i.test(trimmed)) return trimmed;
    if (/^data:image\/(?:png|jpeg|jpg|gif|webp|bmp|avif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) return trimmed;
    return null;
}

function formatPlayerName(player) {
    if (typeof player !== 'string' || !player.trim()) return '';
    const appId = player.trim().split(/[\\/]/).pop().split('!').pop().replace(/\.exe$/i, '');
    const cleaned = appId.split('.')[0].toLowerCase() === 'chrome' ? 'Chrome' : appId.split('.').pop();
    if (!cleaned || /^(?:app|application|instance\d+|[0-9a-f-]{12,})$/i.test(cleaned)) return '';
    if (/^msedge$/i.test(cleaned)) return 'Microsoft Edge';
    if (/^vlc$/i.test(cleaned)) return 'VLC';
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function formatNowPlayingSpeech(state, mode = 'status', fallback = '') {
    const track = state?.track;
    const title = track?.title || '';
    const artist = track?.artist || '';
    const paused = state?.playbackStatus === 5;
    const stopped = state?.playbackStatus === 3;
    const label = title && artist ? localize('{title} by {artist}', { title, artist }) : title || artist;
    if (!label) return fallback || localize('The player didn’t share a track name.');
    if (paused) return localize('{track} is paused.', { track: label });
    if (stopped) return localize('{track} is stopped.', { track: label });
    return localize('Now playing {track}.', { track: label });
}

function renderNowPlayingCard(state) {
    const track = state?.track || {};
    const card = document.createElement('div');
    card.className = 'now-playing-card fade-in-item';

    const artWrap = document.createElement('div');
    artWrap.className = 'now-playing-art-wrap';
    const makePlaceholder = () => {
        const placeholder = document.createElement('div');
        placeholder.className = 'now-playing-art-placeholder';
        placeholder.setAttribute('aria-hidden', 'true');
        placeholder.textContent = '♪';
        return placeholder;
    };
    const artworkUrl = safeArtworkUrl(track.artwork);
    if (artworkUrl) {
        const img = document.createElement('img');
        img.className = 'now-playing-art';
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        img.onload = () => img.classList.add('loaded');
        img.onerror = () => artWrap.replaceChildren(makePlaceholder());
        img.src = artworkUrl;
        artWrap.appendChild(img);
    } else {
        artWrap.appendChild(makePlaceholder());
    }

    const meta = document.createElement('div');
    meta.className = 'now-playing-meta';

    const status = document.createElement('div');
    status.className = 'now-playing-status';
    const stateLabel = state?.playbackStatus === 5 ? localize('Paused') : state?.playbackStatus === 3 ? localize('Stopped') : localize('Now playing');
    const playerName = state?.playerName || formatPlayerName(state?.player);
    status.textContent = playerName ? `${stateLabel} · ${playerName}` : stateLabel;
    card.appendChild(status);

    const titleEl = document.createElement('div');
    titleEl.className = 'now-playing-title';
    titleEl.textContent = track.title || localize('Unknown track');
    titleEl.title = titleEl.textContent;
    meta.appendChild(titleEl);

    if (track.album && track.album !== track.title) {
        const albumEl = document.createElement('div');
        albumEl.className = 'now-playing-album';
        albumEl.textContent = localize('on {album}', { album: track.album });
        albumEl.title = track.album;
        meta.appendChild(albumEl);
    }
    if (track.artist) {
        const artistEl = document.createElement('div');
        artistEl.className = 'now-playing-artist';
        artistEl.textContent = localize('by {artist}', { artist: track.artist });
        artistEl.title = track.artist;
        meta.appendChild(artistEl);
    }

    const controls = document.createElement('div');
    controls.className = 'track-controls';
    const playing = state.playbackStatus === 4;
    for (const [action, icon, caption, message] of [
        ['prev', '\uE892', localize('Previous track'), localize('Going back.')],
        playing ? ['pause', '\uE769', localize('Pause'), localize('Paused.')] : ['play', '\uE768', localize('Play'), localize('Playing.')],
        ['next', '\uE893', localize('Next track'), localize('Skipping ahead.')],
    ]) {
        const button = document.createElement('button');
        button.type = 'button'; button.title = caption; button.setAttribute('aria-label', caption);
        button.textContent = icon;
        button.onclick = () => {
            if (!card.isConnected || button.disabled) return;
            clearTimeout(blurCleanupTimer);
            for (const sibling of controls.children) sibling.disabled = true;
            ++assistantRequestGeneration;
            cancelSpeechOutput(); isBusy = true;
            void controlMedia(action, message, undefined, true);
        };
        controls.append(button);
    }
    card.append(artWrap, meta, controls, musicAction(localize('Find another song')));
    return card;
}

function musicAction(label, cancel = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'music-action';
    button.textContent = label;
    button.onclick = () => {
        if (!button.isConnected) return;
        clearTimeout(blurCleanupTimer);
        ++assistantRequestGeneration;
        cancelSpeechOutput();
        if (cancel) {
            setStateIdle();
            searchBar.focus();
        } else {
            isBusy = true;
            void showNowPlaying();
        }
    };
    return button;
}

async function showNowPlaying() {
    const generation = assistantRequestGeneration;
    anim.goToState(AnimationState.AUDIO);
    const progress = document.createElement('p');
    progress.className = 'now-playing-status';
    progress.textContent = localize('Checking what’s playing…');
    resultsDisplay.replaceChildren(progress, musicAction(localize('Cancel'), true));
    const unavailable = (message, error, evaPrompt) => {
        displayAndSpeak(message, onActionFinished, evaPrompt ? { evaPrompt } : {}, error);
        resultsDisplay.appendChild(musicAction(localize('Try again')));
    };
    try {
        const state = await ipcRenderer.invoke('media-now-playing');
        if (generation !== assistantRequestGeneration) return;
        if (!state || !state.success) {
            unavailable(state?.error || localize("I couldn't check what's playing right now."), true);
            return;
        }
        if (!state.hasSession) {
            unavailable(localize('Nothing is playing right now. Start a song or video in a supported player first.'), false, 'noMusic');
            return;
        }
        const spoken = formatNowPlayingSpeech(state, 'status');
        displayAndSpeak(spoken, onActionFinished, {}, false);
        if (state.player || state.track) {
            resultsDisplay.appendChild(renderNowPlayingCard(state));
        }
    } catch (_) {
        if (generation !== assistantRequestGeneration) return;
        unavailable(localize("I couldn't check what's playing right now."), true);
    }
}

async function controlMedia(action, confirmation, level, fromCard = false) {
    anim.goToState(AnimationState.WORKING);
    const generation = assistantRequestGeneration;
    try {
        const result = await ipcRenderer.invoke('media-control', level===undefined?action:{action,level});
        if (generation !== assistantRequestGeneration) return;
        if (result.success && ['play', 'pause', 'next', 'prev'].includes(action)) {
            if (!result.already) {
                await new Promise(resolve => setTimeout(resolve, 250));
                if (generation !== assistantRequestGeneration) return;
            }
            const nowPlaying = await ipcRenderer.invoke('media-now-playing').catch(() => null);
            if (generation !== assistantRequestGeneration) return;
            if (nowPlaying?.success && nowPlaying.hasSession && (nowPlaying.track?.title || nowPlaying.track?.artist || nowPlaying.track?.artwork)) {
                const card = renderNowPlayingCard(nowPlaying);
                if (fromCard) {
                    card.classList.remove('fade-in-item');
                    resultsDisplay.replaceChildren(card);
                    card.querySelectorAll('button')[action === 'prev' ? 0 : action === 'next' ? 2 : 1].focus();
                    isBusy = false;
                    anim.goToState(AnimationState.IDLE);
                } else {
                    displayAndSpeak(formatNowPlayingSpeech(nowPlaying, action, confirmation), onActionFinished);
                    resultsDisplay.appendChild(card);
                }
                return;
            }
        }
        const evaPrompt = result.success ? { play: 'playMusic', next: 'next', prev: 'prev', mute: 'mute', setvolume: 'volume' }[action] : undefined;
        displayAndSpeak(result.success ? confirmation : (result.error || localize("I couldn't control your media or volume. Try again.")), onActionFinished, { evaPrompt }, !result.success);
    } catch (_) {
        if (generation !== assistantRequestGeneration) return;
        displayAndSpeak(localize("I couldn't control your media or volume. Try again."), onActionFinished, {}, true);
    }
}

const timerNumberPattern = `\\d+|(?:${Object.keys(temporalNumberWords).join('|')})(?:[\\s-](?:${Object.keys(temporalNumberWords).join('|')}))*`;
const timerUnitPattern = 'minute|min|second|sec|hour|hr';
function clockConfirmation(item) {
    if (item.kind === 'alarm') {
        const time = new Date(item.at).toLocaleString(CortanaI18n.locale(), formatDateTimeOptions());
        return localize('Your alarm is set for {time}.', { time });
    }
    const seconds = item.ms / 1000;
    const parts = [];
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    if (hours) parts.push(plural('{count} hour', '{count} hours', hours));
    if (minutes) parts.push(plural('{count} minute', '{count} minutes', minutes));
    if (seconds % 60) parts.push(plural('{count} second', '{count} seconds', seconds % 60));
    const duration = new Intl.ListFormat(CortanaI18n.locale() || CortanaI18n.current()).format(parts);
    return localize('Your timer is running for {duration}.', { duration });
}

async function createClockItem(item, fallback) {
    const generation = assistantRequestGeneration;
    anim.goToState(AnimationState.THINKING);
    const status = await ipcRenderer.invoke('create-clock-item', item).catch(() => 'failed');
    if (generation !== assistantRequestGeneration) return;
    // Only fall back when we know Clock has not attempted a save.
    if (status === 'missing' || status === 'local') return fallback();
    if (status === 'created') {
        displayAndSpeak(clockConfirmation(item), (played) => {
            if (generation !== assistantRequestGeneration) return;
            onActionFinished();
            if (played && !isMovableMode) ipcRenderer.send('close-app');
        }, { evaPrompt: item.kind === 'timer' ? 'timer' : undefined });
        return;
    }
    const message = status === 'duplicate' ? localize('That name is already in use in Windows Clock.') :
        status === 'busy' ? localize('Windows Clock is busy. Try again in a moment.') :
        localize("I couldn't confirm the result. Check Windows Clock before trying again.");
    displayAndSpeak(message, onActionFinished, {}, true);
}

async function dismissClockAlert(kind, label, fallback) {
    const generation = assistantRequestGeneration;
    const args = label === undefined ? [kind] : [kind, label];
    const status = await ipcRenderer.invoke('dismiss-clock-alert', ...args).catch(() => 'failed');
    if (generation !== assistantRequestGeneration) return;
    if (status === 'none' && fallback) return fallback();
    if (status === 'cancelled') {
        displayAndSpeak(localize('Timer cancelled.'), onActionFinished, { evaPrompt: 'cancelTimer' });
        return;
    }
    const message = status === 'alarm' ? localize('Alarm dismissed.') :
        status === 'timer' ? localize('Timer dismissed.') :
        status === 'none' ? localize("I can't see a matching Windows Clock alert.") :
        status === 'unsupported' ? localize('This command requires Windows Clock on Windows.') :
        localize("I couldn't dismiss the Windows Clock alert.");
    displayAndSpeak(message, onActionFinished, {}, !['alarm', 'timer', 'none'].includes(status));
}

async function ringingTimerSummary() {
    const names = isLinux ? [] : await ipcRenderer.invoke('get-ringing-clock-timers').catch(() => null);
    if (!names) return localize("I couldn't check Windows Clock.");
    const ringing = activeAlert?.kind === 'timer' && !activeAlert.played ? [activeAlert.label, ...names] : names;
    return ringing.map(name => localize('{timer} is ringing.', { timer: name || localize('Timer') })).join(' ');
}

const timerCommand = {
    clockCreation: true,
    // Accept both "a timer for 15 min" and "a 15 min timer" without changing routing.
    regex: new RegExp(
        `^\\s*(?:set|start)\\s+(?:(?:a|the)\\s+)?(?:timer\\s+(?:for\\s+)?(?:about\\s+)?(${timerNumberPattern}|an?(?=\\s))[\\s-]*(${timerUnitPattern})s?|(?:about\\s+)?(${timerNumberPattern}|an?(?=\\s))[\\s-]*(${timerUnitPattern})s?\\s+timer)(?:\\s+(?:named|called)\\s+(.{1,128})|[.!]?)\\s*$`,
        'i'
    ),
    handler: (match, text, useClock) => {
        const amount = match[1] || match[3];
        const value = /^\d+$/.test(amount) ? Number(amount) : /^an?$/i.test(amount) ? 1 : parseTemporalNumberWords(amount);
        const unit = (match[2] || match[4]).toLowerCase();
        const multiplier = unit.startsWith('min') ? 60000 : unit.startsWith('sec') ? 1000 : 3600000;
        const ms = value * multiplier;
        const label = match[5] || '';
        const local = () => startTimer(value, unit, ms, label);
        return useClock && ms > 0 && ms <= 30 * 86400000 ? createClockItem({ kind: 'timer', ms, label }, local) : local();
    }
};

const commands = [
    {regex:/^(?:set|turn)(?: the)? volume (?:to )?(\d{1,3})(?: ?%| percent)?[.!]*$/i,handler:match=>controlMedia('setvolume',localize('Volume set to {volume} percent.',{volume:match[1]}),Number(match[1]))},
    {regex:/^(?:what(?:'s| is)(?: the| my)? volume|volume status)[?!.]*$/i,handler:async()=>{const generation=assistantRequestGeneration;anim.goToState(AnimationState.WORKING);const state=await ipcRenderer.invoke('media-state');if(generation!==assistantRequestGeneration)return;displayAndSpeak(state.success?(state.muted?localize('Volume is {volume} percent, muted.',{volume:Math.round(state.volume)}):localize('Volume is {volume} percent.',{volume:Math.round(state.volume)})):state.error,onActionFinished,{},!state.success);}},
    {
        // Explicit search wording must reach the web even when AI answers other questions.
        // "google" keeps the whole phrase so "google maps" still finds Google Maps.
        // A bare Google desktop app name is left to the Apps results, AI and web search as before.
        regex: /^(?:search(?: the web| the internet| online)? for|look up) (.+)$|^google (?!(?:chrome|drive|earth(?: pro)?|play games)[?!.]*$).+$/i,
        handler: (match) => {
            const term = (match[1] || match[0]).trim().replace(/[?!.]+$/, '');
            performWebSearch(term || match[0]);
        }
    },
    ...priorityCommands,
    {
        regex: /^(?:what(?:'s| is) (?:the date|today's date)(?: and time)?(?: today)?|what day is it(?: today)?|what's today)(?: (?:right )?now)?(?:,? cortana)?[?!.]*$/i,
        handler: () => {
            getDate();
        }
    },
    {
        regex: /(tell me a|give me a|say a) joke|make me laugh/i,
        handler: () => {
            const joke = getJoke();
            displayAndSpeak(joke, onActionFinished, { showWebLink: true }, false);
        }
    },
    {
        regex: /^(?:(?:what(?:'s| is)|tell me about|do you know(?: about)?|have you heard (?:of|about)|what do you think (?:of|about)) )?retiled(?:,? cortana)?[?!.]*$/i,
        handler: () => {
            const response = localize("Retiled? You mean that one project that gives discontinued services like me a second life? Noble work.");
            displayAndSpeak(response, onActionFinished, { showWebLink: true }, false);
        }
    },
    {
        regex: /^(?:what(?:'s| is) (?:your(?: app)?|the app) version(?: number)?|what(?: app)? version(?: number)?(?: of (?:cortana|the app))?(?: (?:are you|you are)(?: on| running)?| do you have| is (?:this|cortana)| am i running)?|(?:check |show )?app version)(?:,? cortana)?[?!.]*$/i,
        handler: () => {
            getAppVersion();
        }
    },
    {
        regex: /^(?:so |tell me )?who (?:are you|made you|created you|built you)(?: really| anyway| exactly| again)?(?:,? cortana)?[?!.]*$/i,
        handler: () => {
            const response = localize("I'm Cortana. BlueySoft brought me back with the look and feel of Cortana from Windows 10.");
            displayAndSpeak(response, onActionFinished, {}, false);
        }
    },
    {
        regex: /are you official\??/i,
        handler: () => {
            const response = localize("No — I'm a third-party remake by BlueySoft, not affiliated with Microsoft. I'm here because someone had fond memories of me.");
            displayAndSpeak(response, onActionFinished, {}, false);
        }
    },
    {
        regex: /^(?:what can you do|what are your skills|help|what can i ask you)[!.?]*$/i,
        handler: () => {
            const response = localize("Try “show me my day”, “schedule a meeting for tomorrow at 3 pm”, “create a recipes collection”, “put milk on my shopping list” or “timer for half an hour”. I can also check your calendar, set reminders and alarms, open apps, check the weather, do math, play music and search the web.");
            displayAndSpeak(response, onActionFinished, {}, false);
        }
    },
    {
        regex: /^(?:(?:will|would|can) (?:you|u) |do you want to )?marry me(?:,? cortana)?[?!.]*$/i,
        handler: () => {
            const responses = [
                localize("OK, we'll need a plan. I'll work on being more human, you work on being more digital."),
                localize("I'm flattered, but I don't think that's in the cards for us."),
            ];
            const response = responses[Math.floor(Math.random() * responses.length)];
            displayAndSpeak(response, () => {
                isBusy = false;
                searchBar.disabled = false;
                searchBar.placeholder = localize('Type here to search');
            }, { specialAnimation: 'Marriage' }, false);
        }
    },
    {
        regex: /(hide|dispose of) a body\??/i,
        handler: () => {
            const response = localize("I'm afraid I can't help with that.");
            displayAndSpeak(response, onActionFinished, {}, true);
        }
    },
    {
        regex: CortanaEasterEggs.commandPattern,
        handler: (_match, text) => {
            const found = CortanaEasterEggs.matchEasterEgg(text);
            if (!found) { onActionFinished(); return; }
            const resolved = CortanaEasterEggs.resolveEasterEgg(found, localize);
            const options = {};
            if (resolved.specialAnimation) options.specialAnimation = resolved.specialAnimation;
            else if (resolved.animationState) options.animationState = resolved.animationState;
            const done = (resolved.specialAnimation || resolved.animationState)
                ? () => {
                    isBusy = false;
                    searchBar.disabled = false;
                    searchBar.placeholder = localize('Type here to search');
                }
                : onActionFinished;
            displayAndSpeak(resolved.text, done, options, false);
        }
    },
    timerCommand,
    {
        windowsOnly: true,
        regex: new RegExp(`^(?:stop|cancel|dismiss|silence)(?: the| my)? (?:windows clock )?timer (?:number )?(\\(\\d+\\)|${timerNumberPattern})$`, 'i'),
        handler: match => {
            const value = match[1].replace(/[()]/g, '');
            const number = /^\d+$/.test(value) ? Number(value) : parseTemporalNumberWords(value);
            if (!Number.isSafeInteger(number)) return displayAndSpeak(localize("I couldn't find that timer."), onActionFinished);
            return dismissClockAlert('timer', `Timer (${number})`);
        },
    },
    {
        regex: /^(?:cancel|stop|delete)(?: the| my)? (?:(.+?) )?timer$/i,
        handler: match => {
            const local = () => cancelNamedTimer(match[1] || '');
            if (isLinux || /^delete /i.test(match[0])) return local();
            if (/^(?:windows clock|this)$/i.test(match[1])) return dismissClockAlert('timer');
            return dismissClockAlert('timer', match[1], local);
        },
    },
    {
        regex: /^(?:which|what) timers? (?:(?:is|are) (?:ringing|going off)|(?:just )?(?:went off|finished))$/i,
        handler: async () => {
            const generation = assistantRequestGeneration;
            const summary = await ringingTimerSummary();
            if (generation === assistantRequestGeneration) displayAndSpeak(summary || localize("I don't see a ringing timer."), onActionFinished);
        },
    },
    {
        regex: /^\s*(?:(?:what|which)\s+timers?\s+do\s+i\s+have|what\s+(?:are|is)\s+my\s+timers?|what'?s\s+my\s+timers?|my\s+timers?|show\s+(?:my\s+)?timers?|list\s+(?:my\s+)?timers?|(?:active|current)\s+timers?|check\s+(?:my\s+)?timers?|how\s+long\s+is\s+left(?:\s+on\s+(?:the\s+|my\s+)?timers?)?|how\s+much\s+time\s+(?:is\s+)?left|timers?\s+status)\s*[!.?]*\s*$/i,
        handler: () => {
            return isLinux ? showTimersPanel() : showTimersPanel({ includeClock: true });
        }
    },
    {
        regex: /^how much time (?:is )?left(?: on the timer)?\??$/i,
        handler: () => {
            if (activeTimerId === null) {
                displayAndSpeak(localize("There's no timer running."), onActionFinished, {}, false);
                return;
            }
            ipcRenderer.invoke('get-timer-remaining', activeTimerId).then(({ remaining }) => {
                const mins = Math.floor(remaining / 60000);
                const secs = Math.floor((remaining % 60000) / 1000);
                displayAndSpeak(
                    localize('{minutes} and {seconds} remaining.', { minutes: plural('{count} minute', '{count} minutes', mins), seconds: plural('{count} second', '{count} seconds', secs) }),
                    onActionFinished, {}, false
                );
            });
        }
    },
    {
        // Translated alert shortcuts can mean “quiet” or “OK” outside an active alert.
        englishOnly: true,
        windowsOnly: true,
        regex: /^(?:dismiss|(?:dismiss|deactivate|stop|silence) (?:(?:the|my|this) )?(?:windows clock )?(alarm|timer))$/i,
        handler: match => dismissClockAlert(match[1]?.toLowerCase() || 'either')
    },
    {
        clockCreation: true,
        regex: /^(?:set|create) an? alarm (?:for |at )?(.+)/i,
        handler: (match, text, useClock) => {
            const alarmText = match[1].trim().replace(/[!.?]+$/, '');
            const parsedDate = parseDateTime(alarmText);
            if (!parsedDate) {
                displayAndSpeak(localize('Sorry, I couldn\'t understand "{text}". Try something like "set an alarm for 7 am".', { text: alarmText }), onActionFinished, {}, true);
                return;
            }
            const local = () => {
                const friendlyTime = parsedDate.toLocaleString(CortanaI18n.locale(), formatDateTimeOptions());
                anim.goToState(AnimationState.THINKING);
                return ipcRenderer.invoke('set-reminder', {
                    reminder: 'Alarm',
                    reminderTime: parsedDate.toISOString(),
                    sound: 'notify.wav'
                }).then(result => {
                    if (result && result.success) {
                        displayAndSpeak(localize('Alarm set for {time}.', { time: friendlyTime }), onActionFinished, { evaPrompt: 'alarmSet' }, false);
                    } else {
                        displayAndSpeak(
                            (result && result.error) || localize("Sorry, I couldn't set that alarm."),
                            onActionFinished,
                            {},
                            true
                        );
                    }
                }).catch((error) => {
                    console.error('Failed to set alarm:', error);
                    displayAndSpeak(localize("Sorry, I couldn't set that alarm."), onActionFinished, {}, true);
                });
            };
            return useClock ? createClockItem({ kind: 'alarm', at: parsedDate.getTime() }, local) : local();
        }
    },
    {
        regex: /^(mute|unmute)( volume| sound| system)?(!|\.)?$/i,
        handler: match => {
            return controlMedia(match[1].toLowerCase(),match[1].toLowerCase()==='mute'?localize('Sound muted.'):localize('Sound unmuted.'));
        }
    },
    {
        regex: /^(volume|turn(?: the)? volume) (up|increase|raise|louder)( please)?(!|\.)?$/i,
        handler: () => {
            return controlMedia('volup', localize('Got it.'));
        }
    },
    {
        regex: /^(volume|turn(?: the)? volume) (down|decrease|lower|quieter)( please)?(!|\.)?$/i,
        handler: () => {
            return controlMedia('voldown', localize('Sure thing.'));
        }
    },
    {
        regex: /^(?:what(?:'s| is)(?: the)? (?:song|track) (?:that(?:'s| is) )?playing|what song is playing|now playing)[?!.]*$/i,
        handler: () => showNowPlaying()
    },
    {
        regex: /^(play|pause|unpause|resume)(?: music| media| audio| song| track)?[?!.]*$/i,
        handler: match => {
            const action=match[1].toLowerCase()==='pause'?'pause':'play';return controlMedia(action,action==='pause'?localize('Paused.'):localize('Playing.'));
        }
    },
    {
        regex: /^(?:next|skip)(?: track| song| music)?[?!.]*$/i,
        handler: () => {
            return controlMedia('next', localize('Skipping ahead.'));
        }
    },
    {
        regex: /^(?:previous|prev)(?: track| song| music)?[?!.]*$/i,
        handler: () => {
            return controlMedia('prev', localize('Going back.'));
        }
    },
    {
        regex: /^stop(?: media| music| audio| track| song)?[?!.]*$/i,
        handler: () => {
            return controlMedia('stop', localize('Stopped.'));
        }
    },
    {
        regex: /^(?:lock|lock my|lock the) (?:computer|pc|screen|laptop|device)$/i,
        handler: () => {
            ipcRenderer.send('run-command', 'rundll32.exe user32.dll,LockWorkStation');
            displayAndSpeak(localize("Locking your PC."), onActionFinished, {}, false);
        }
    },
    {
        regex: /^(?:shut ?down|turn off)(?: my| the)? (?:computer|pc|laptop|device)$/i,
        handler: () => {
            displayAndSpeak(localize("Are you sure you want to shut down? Say 'yes, shut down' to confirm."), onActionFinished, { evaPrompt: 'confirmShutdown' }, false);
        }
    },
    {
        regex: /^yes[,.]?\s+shut\s*down$/i,
        handler: () => {
            ipcRenderer.send('run-command', 'shutdown /s /t 10');
            displayAndSpeak(localize("Shutting down in 10 seconds."), onActionFinished, {}, false);
        }
    },
    {
        regex: /^(?:restart|reboot)(?: my| the)? (?:computer|pc|laptop|device)$/i,
        handler: () => {
            displayAndSpeak(localize("Are you sure you want to restart? Say 'yes, restart' to confirm."), onActionFinished, {}, false);
        }
    },
    {
        regex: /^yes[,.]?\s+restart$/i,
        handler: () => {
            ipcRenderer.send('run-command', 'shutdown /r /t 10');
            displayAndSpeak(localize("Restarting in 10 seconds."), onActionFinished, { evaPrompt: 'restarting' }, false);
        }
    },
    {
        regex: /^(?:sign|log) ?out$/i,
        handler: () => {
            ipcRenderer.send('run-command', 'shutdown /l');
            displayAndSpeak(localize("Signing out."), onActionFinished, {}, false);
        }
    },
    {
        regex: /^(?:convert )?([+-]?\d+(?:\.\d+)?)\s*(celsius|c|fahrenheit|f|kelvin|k)\s+(?:to|in)\s+(celsius|c|fahrenheit|f|kelvin|k)\s*$/i,
        handler: (match) => {
            const value = parseFloat(match[1]);
            const from = match[2].toLowerCase();
            const to = match[3].toLowerCase();
            let result;
            const f = from[0];
            const t = to[0];
            if (f === t) { result = value; }
            else if (f === 'c' && t === 'f') { result = value * 9/5 + 32; }
            else if (f === 'f' && t === 'c') { result = (value - 32) * 5/9; }
            else if (f === 'c' && t === 'k') { result = value + 273.15; }
            else if (f === 'k' && t === 'c') { result = value - 273.15; }
            else if (f === 'f' && t === 'k') { result = (value - 32) * 5/9 + 273.15; }
            else if (f === 'k' && t === 'f') { result = (value - 273.15) * 9/5 + 32; }
            else { displayAndSpeak(localize("Sorry, I can't convert between those units."), onActionFinished, {}, true); return; }
            const fromLabel = f === 'k' ? 'K' : `°${f.toUpperCase()}`;
            const toLabel = t === 'k' ? 'K' : `°${t.toUpperCase()}`;
            displayAndSpeak(localize('{from} is {to}.', { from: `${formatNumber(value)}${fromLabel}`, to: `${formatNumber(result, 1)}${toLabel}` }), onActionFinished, { showWebLink: true }, false);
        }
    },
    {
        regex: /^(?:convert |how many )?(\d+(?:\.\d+)?)\s*(millimeters|millimeter|mm|centimeters|centimeter|cm|meters|meter|m|kilometers|kilometer|km|inches|inch|in|feet|foot|ft|yards|yard|yd|miles|mile|mi|milligrams|milligram|mg|grams|gram|g|kilograms|kilogram|kg|ounces|ounce|oz|pounds|pound|lb|lbs|milliliters|milliliter|ml|liters|liter|litre|l|gallons|gallon|gal)\s+(?:to|in|into)\s+(millimeters|millimeter|mm|centimeters|centimeter|cm|meters|meter|m|kilometers|kilometer|km|inches|inch|in|feet|foot|ft|yards|yard|yd|miles|mile|mi|milligrams|milligram|mg|grams|gram|g|kilograms|kilogram|kg|ounces|ounce|oz|pounds|pound|lb|lbs|milliliters|milliliter|ml|liters|liter|litre|l|gallons|gallon|gal)\s*$/i,
        handler: (match) => {
            const value = parseFloat(match[1]);
            const from = normalizeUnit(match[2]);
            const to = normalizeUnit(match[3]);
            const result = convertUnit(value, from, to);
            if (result === null) {
                displayAndSpeak(localize("Sorry, I can't convert between those units."), onActionFinished, {}, true);
                return;
            }
            displayAndSpeak(localize('{from} is {to}.', { from: `${formatNumber(value)} ${formatUnitLabel(value, from)}`, to: `${formatNumber(result, 2)} ${formatUnitLabel(result, to)}` }), onActionFinished, { showWebLink: true }, false);
        }
    },
    {
        regex: /^show my (?:(next) calendar event|calendar(?: (tomorrow|this week|next week))?)$/i,
        handler: (match) => {
            const mode = match[1] ? 'next' : (match[2] ? match[2].toLowerCase() : 'upcoming');
            if (typeof showCalendarEvents === 'function') void showCalendarEvents(mode);
        }
    },
    {
        regex: /^remove calendar event (.+)$/i,
        handler: (match) => {
            if (typeof removeCalendarEventCommand === 'function') void removeCalendarEventCommand(match[1].trim());
        }
    },
    {
        regex: /^sync my google account$/i,
        handler: () => {
            if (typeof runGoogleSyncCommand === 'function') void runGoogleSyncCommand();
        }
    },
    {
        regex: /^back up my settings$/i,
        handler: () => {
            if (typeof runGoogleBackupCommand === 'function') void runGoogleBackupCommand();
        }
    },
    {
        regex: /^(?:schedule|create|add|make) (?:an? |a )?(event|appointment|calendar event|meeting|reminder|call)(?: for| about|:)?\s+(.+)/i,
        handler: (match) => {
            const generation = assistantRequestGeneration;
            const full = match[2].trim();
            const reminderRequest = parseReminderRequest(full);
            const timeMatch = full.match(/(.+?)\s+(?:for|at|on)\s+(.+)/i);
            const bareDayMatch = !reminderRequest.timeText && !timeMatch
                ? full.match(/^(.+?)\s+(today|tonight|tomorrow|(?:next\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))$/i)
                : null;
            let title, timeText, parsedDate;
            if (reminderRequest.timeText) {
                title = reminderRequest.reminderText.replace(/(?:^|\s+)(?:for|at|on)$/i, '') || match[1];
                parsedDate = new Date(reminderRequest.timeText);
            } else if (timeMatch && !isLoneNumber(timeMatch[2])) {
                title = timeMatch[1].trim();
                timeText = timeMatch[2].trim();
            } else if (bareDayMatch) {
                title = bareDayMatch[1].trim();
                timeText = bareDayMatch[2].trim();
            } else {
                title = full;
                timeText = null;
            }
            if (!parsedDate && !timeText) {
                displayAndSpeak(localize("What time should I schedule that for?"), () => {
                    if (typeof showReminderUI === 'function') showReminderUI({ mode: 'calendar', initialText: title });
                }, {}, false);
                return;
            }
            parsedDate = parsedDate || parseDateTime(timeText);
            if (!parsedDate) {
                displayAndSpeak(localize('Sorry, I couldn\'t understand "{text}". Try "schedule meeting for tomorrow at 3 pm".', { text: timeText }), onActionFinished, {}, true);
                return;
            }
            ipcRenderer.invoke('create-calendar-event', { title, dateTime: parsedDate.toISOString() }).then(result => {
                if (generation !== assistantRequestGeneration) return;
                if (result.success) {
                    const friendlyTime = parsedDate.toLocaleString(CortanaI18n.locale(), formatDateTimeOptions());
                    if (result.provider === 'google') {
                        displayAndSpeak(localize('I\'ve added "{title}" to your Google Calendar for {time}.', { title, time: friendlyTime }), onActionFinished, {}, false);
                    } else {
                        displayAndSpeak(localize('I\'ve opened "{title}" for {time} in your calendar app. Save it there to add it to your calendar.', { title, time: friendlyTime }), onActionFinished, {}, false);
                    }
                } else {
                    displayAndSpeak(result.error || localize("I couldn't prepare that calendar event. Try again."), onActionFinished, {}, true);
                }
            }).catch(() => {
                if (generation === assistantRequestGeneration) displayAndSpeak(localize("I couldn't prepare that calendar event. Try again."), onActionFinished, {}, true);
            });
        }
    },
    {
        regex: /^(open|launch|start|run) (.+)/i,
        handler: (match) => {
            handleOpenApplication(match[2].trim());
        }
    },
    {
        regex: /^(?:what is |tell me about |who (?:is|was) |define )(.+)$|^what does (.+) mean\??$/i,
        handler: (match) => {
            const generation = assistantRequestGeneration;
            const topic = (match[1] || match[2] || '').trim().replace(/[?!.]+$/, '');
            if (!navigator.onLine) {
                displayAndSpeak(localize('Wikipedia needs an internet connection. You can still use local commands and your Notebook.'), onActionFinished, { evaPrompt: 'offline' });
                return;
            }
            anim.goToState(AnimationState.THINKING);
            resultsDisplay.innerHTML = '';
            const p = document.createElement('p');
            p.className = 'fade-in-item';
            p.textContent = localize('Looking up "{topic}"...', { topic });
            resultsDisplay.appendChild(p);
            ipcRenderer.invoke('wikipedia-lookup', topic).then(result => {
                if (generation !== assistantRequestGeneration) return;
                if (result.success) {
                    resultsDisplay.innerHTML = '';
                    const header = document.createElement('p');
                    header.className = 'fade-in-item assistant-reply';
                    header.style.fontWeight = 'bold';
                    header.textContent = result.title;
                    resultsDisplay.appendChild(header);
                    const body = document.createElement('p');
                    body.className = 'fade-in-item assistant-reply';
                    body.textContent = result.extract;
                    resultsDisplay.appendChild(body);
                    const link = document.createElement('a');
                    link.className = 'search-result-title fade-in-item';
                    link.textContent = localize('Read more on Wikipedia');
                    link.href = '#';
                    link.addEventListener('click', (e) => { e.preventDefault(); ipcRenderer.send('open-external-link', result.url); });
                    resultsDisplay.appendChild(link);
                    showWebLink();
                    anim.goToState(AnimationState.SPEAKING_BEGIN);
                    speak(result.extract, onActionFinished);
                } else {
                    displayAndSpeak(result.error || localize("Sorry, something went wrong. Try again in a little bit."), onActionFinished, {}, true);
                }
            }).catch(() => {
                if (generation !== assistantRequestGeneration) return;
                performWebSearch(topic);
            });
        }
    },
    {
        regex: /^(what's up|sup|how's it going|how are you)\??$/i,
        handler: () => {
            const responses = [
                localize("Not much. What can I do for you?"),
                localize("Doing well. What's on your mind?"),
                localize("All good here. What can I help with?")
            ];
            const response = responses[Math.floor(Math.random() * responses.length)];
            displayAndSpeak(response, onActionFinished, {}, false);
        }
    },
    {
        regex: /^(?:thanks|thank you|thx|ty)\b(?:[ ,]+(?:so|very|much|a lot|a bunch|a ton|a million|heaps|loads|again|anyways?|indeed|kindly|man|mate|dude|bro|buddy|pal|love|you(?: too)?|friend|my friend|bud|hun|sweetie|girl|to you|ok|okay|great|awesome|perfect|never ?mind|guys|all|everyone|honey|darling|dear|babe|boss|sir|ma'am|cortana|in advance|btw|though|thanks|thank you|cheers|lol|appreciate it|appreciated|(?:good ?)?bye|good ?night|night|see (?:you|ya)(?: later)?))*(?:\s*[,!.;:].*|[ ,]+(?:for|that|that's|thats|it|you're|i|im)\b.*)?[?!.]*$/i,
        handler: () => {
            const responses = [localize("You're welcome."), localize("Happy to help."), localize("Of course.")];
            const response = responses[Math.floor(Math.random() * responses.length)];
            displayAndSpeak(response, () => {
                isBusy = false;
            }, { animationState: AnimationState.HOP }, false);
        }
    },
    {
        regex: /^(bye|goodbye|see ya|later|cya|see you later)(!|\.)?$/i,
        handler: () => {
            const responses = [localize("Goodbye."), localize("See you later."), localize("Talk to you later.")];
            const response = responses[Math.floor(Math.random() * responses.length)];
            displayAndSpeak(response, onActionFinished, {}, false);
        }
    },
    {
        regex: /^(?:hello|hi|hey),?\s+world\s*[!.?]*$/i,
        handler: () => {
            const response = localize("Hello world.");
            displayAndSpeak(response, onActionFinished, {}, false);
        }
    },
    {
        regex: /^(hello|hi|hey|yo|heya|hey there)(!|\.)?$/i,
        handler: () => {
            const hour = new Date().getHours();
            const responses = [
                localize("Hello there. What can I do for you?"),
                localize("Hi. What's on your mind?"),
                localize("Hey. What can I do for you?"),
            ];
            if (hour < 12) responses.push(localize("Good morning!"));
            else if (hour < 17) responses.push(localize("Hello there."));
            else responses.push(localize("Good evening."));
            const response = responses[Math.floor(Math.random() * responses.length)];
            displayAndSpeak(response, onActionFinished, {}, false);
        }
    }
];

// Direct queries and explicit built-in search results must agree. Only built-ins
// see the normalized phrase. Custom actions, AI and web search use the original.
function matchBuiltIn(query) {
    const english = CortanaCommandLanguage.toEnglish(query);
    const unwrapped = CortanaPhrases.unwrap(english);
    if (/ in Cortana$/i.test(unwrapped)) {
        const text = CortanaPhrases.normalize(unwrapped.replace(/ in Cortana$/i, ''), parseTemporalNumberWords);
        const matchedCommand = commands.find(c => c.clockCreation && c.regex.test(text));
        if (matchedCommand) return { text, matchedCommand, localClock: true };
    }
    const text = CortanaPhrases.normalize(english, parseTemporalNumberWords);
    const matchedSkill = matchAssistantSkill(text);
    return { text, matchedSkill, matchedCommand: matchedSkill ? null : commands.find(c =>
        c.regex.test(text) && (!c.windowsOnly || !isLinux) && (!c.englishOnly || c.regex.test(CortanaPhrases.unwrap(query)))) };
}

// Helper function to check if a command text would match any command handler
function wouldCommandMatch(text) {
    if (CortanaCustomActions.matchCustomAction(customActions, text)) return true;

    const { matchedSkill, matchedCommand } = matchBuiltIn(text);
    return !!(matchedSkill || matchedCommand);
}

async function startTimer(value, unit, ms, name = '') {
    if (!Number.isFinite(ms) || !Number.isSafeInteger(ms) || ms <= 0) {
      displayAndSpeak(
        localize('Please choose a valid timer duration.'),
        onActionFinished,
        {},
        true
      );
      return;
    }
    if (ms > 30 * 24 * 60 * 60 * 1000) {
      displayAndSpeak(localize('Timers can be set for up to 30 days.'), onActionFinished, {}, true);
      return;
    }

    if (timerCountdownInterval) {
      clearInterval(timerCountdownInterval);
      timerCountdownInterval = null;
    }
    stopTimerPanelInterval();

    const label = name.trim();
    
    anim.goToState(AnimationState.THINKING);
    const result = await ipcRenderer.invoke('start-timer', { ms, label });

    if (!result.success) {
      displayAndSpeak(
        result.error || localize('Failed to start timer.'),
        onActionFinished,
        {},
        true
      );
      return;
    }

    activeTimerId = result.id;
    timerEndTime = result.endTime;
    timerDuration = ms;
    // shortcut: unknown unit words (only test callers pass them) keep the old English suffixing.
    const amount = { minute: plural('{count} minute', '{count} minutes', value), min: plural('{count} min', '{count} mins', value), second: plural('{count} second', '{count} seconds', value), sec: plural('{count} sec', '{count} secs', value), hour: plural('{count} hour', '{count} hours', value), hr: plural('{count} hr', '{count} hrs', value) }[unit] || `${value} ${unit}${value !== 1 ? 's' : ''}`;
    activeTimerLabel = name || amount;

    anim.goToState(AnimationState.SPEAKING_BEGIN);
    speak(name ? localize('{name}: Timer set for {duration}.', { name, duration: amount }) : localize('Timer set for {duration}.', { duration: amount }), () => {
      onActionFinished();
    }, 'timer');

    resultsDisplay.innerHTML = '';
    const timerDisplay = document.createElement('p');
    timerDisplay.className = 'fade-in-item';
    timerDisplay.id = 'timer-display';
    timerDisplay.style.fontSize = '24px';
    timerDisplay.style.textAlign = 'center';
    timerDisplay.style.fontWeight = 'bold';
    resultsDisplay.appendChild(timerDisplay);

    const updateDisplay = async () => {
      if (document.hidden || !windowVisible) return;
      if (activeTimerId === null) return;
      const { remaining, active } =
        await ipcRenderer.invoke('get-timer-remaining', activeTimerId);
      if (!active || remaining <= 0) {
        if (timerCountdownInterval) {
          clearInterval(timerCountdownInterval);
          timerCountdownInterval = null;
        }
        return;
      }
      const mins = Math.floor(remaining / 60000);
      const secs = Math.floor((remaining % 60000) / 1000);
      const display = document.getElementById('timer-display');
      if (display) display.textContent =
        `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    updateDisplay();
    timerCountdownInterval = setInterval(updateDisplay, 500);

    isBusy = false;
    searchBar.disabled = false;
    searchBar.placeholder = localize('Type here to search');
  }

const UNIT_CONVERSIONS = {
    mm: 0.001, cm: 0.01, m: 1, km: 1000,
    inch: 0.0254, foot: 0.3048, yard: 0.9144, mile: 1609.344,
    mg: 0.001, g: 1, kg: 1000,
    oz: 28.3495, lb: 453.592,
    ml: 1, l: 1000, gal: 3785.41,
};

function normalizeUnit(unit) {
    const u = unit.toLowerCase();
    const map = {
        mm: 'mm', millimeter: 'mm', millimeters: 'mm',
        cm: 'cm', centimeter: 'cm', centimeters: 'cm',
        m: 'm', meter: 'm', meters: 'm',
        km: 'km', kilometer: 'km', kilometers: 'km',
        in: 'inch', inch: 'inch', inches: 'inch',
        ft: 'foot', feet: 'foot', foot: 'foot',
        yd: 'yard', yard: 'yard', yards: 'yard',
        mi: 'mile', mile: 'mile', miles: 'mile',
        mg: 'mg', milligram: 'mg', milligrams: 'mg',
        g: 'g', gram: 'g', grams: 'g',
        kg: 'kg', kilogram: 'kg', kilograms: 'kg',
        oz: 'oz', ounce: 'oz', ounces: 'oz',
        lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
        ml: 'ml', milliliter: 'ml', milliliters: 'ml',
        l: 'l', liter: 'l', liters: 'l', litre: 'l', litres: 'l',
        gal: 'gal', gallon: 'gal', gallons: 'gal',
    };
    return map[u] || u;
}

function convertUnit(value, from, to) {
    const fromBase = UNIT_CONVERSIONS[from];
    const toBase = UNIT_CONVERSIONS[to];
    if (fromBase === undefined || toBase === undefined) return null;

    const LENGTH = new Set(['mm', 'cm', 'm', 'km', 'inch', 'foot', 'yard', 'mile']);
    const WEIGHT = new Set(['mg', 'g', 'kg', 'oz', 'lb']);
    const VOLUME = new Set(['ml', 'l', 'gal']);

    const sameCategory =
        (LENGTH.has(from) && LENGTH.has(to)) ||
        (WEIGHT.has(from) && WEIGHT.has(to)) ||
        (VOLUME.has(from) && VOLUME.has(to));

    if (!sameCategory) return null;

    return (value * fromBase) / toBase;
}

// English keeps the historical dot-decimal output; other languages get their decimal separator.
function formatNumber(value, digits) {
    if (CortanaI18n.current() === 'en') return digits === undefined ? String(value) : value.toFixed(digits);
    return value.toLocaleString(CortanaI18n.locale(), digits === undefined ? { maximumFractionDigits: 10 } : { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function formatUnitLabel(rawResult, unit) {
    // Abbreviations do not take a plural suffix: "ms" means milliseconds.
    if (['mm', 'cm', 'm', 'km', 'mg', 'g', 'kg', 'oz', 'lb', 'ml', 'l', 'gal'].includes(unit)) return unit;
    const displayed = Number(Number(rawResult).toFixed(2));
    const labels = {
        inch: plural('inch', 'inches', displayed),
        foot: plural('foot', 'feet', displayed),
        yard: plural('yard', 'yards', displayed),
        mile: plural('mile', 'miles', displayed),
    };
    return labels[unit] || (Math.abs(displayed) === 1 ? unit : `${unit}s`);
}

let assistantRequestGeneration = 0;

async function showCalendarEvents(mode = 'upcoming') {
    const generation = assistantRequestGeneration;
    anim.goToState(AnimationState.THINKING);
    const days = mode === 'next week' || mode === 'this week' || mode === 'next' ? 14 : 7;
    try {
        const result = await ipcRenderer.invoke('get-calendar-events', { days, refresh: true });
        if (generation !== assistantRequestGeneration) return;
        if (!result?.connected) {
            displayAndSpeak(localize("Your Google Calendar isn't connected yet. Connect your Google account in About me to see your events here."), onActionFinished, {}, false);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'choice-button neutral';
            btn.textContent = localize('Open About me');
            btn.onclick = () => openNotebook('about');
            resultsDisplay.append(btn);
            return;
        }
        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        let events = Array.isArray(result.events) ? result.events : [];
        let headingText = localize('Upcoming calendar events');
        if (mode === 'tomorrow') {
            const start = new Date(startOfToday.getTime() + 86400000);
            const end = new Date(start.getTime() + 86400000 - 1);
            events = events.filter(ev => { const t = Date.parse(ev.start); return t >= start.getTime() && t <= end.getTime(); });
            headingText = localize('Tomorrow’s calendar');
        } else if (mode === 'this week') {
            const end = new Date(startOfToday.getTime() + 7 * 86400000 - 1);
            events = events.filter(ev => { const t = Date.parse(ev.start); return t >= now.getTime() - 3600000 && t <= end.getTime(); });
            headingText = localize('This week’s calendar');
        } else if (mode === 'next week') {
            const start = new Date(startOfToday.getTime() + 7 * 86400000);
            const end = new Date(startOfToday.getTime() + 14 * 86400000 - 1);
            events = events.filter(ev => { const t = Date.parse(ev.start); return t >= start.getTime() && t <= end.getTime(); });
            headingText = localize('Next week’s calendar');
        } else if (mode === 'next') {
            events = events.filter(ev => Date.parse(ev.start) >= now.getTime()).slice(0, 1);
            headingText = localize('Your next event');
        } else {
            events = events.filter(ev => Date.parse(ev.start) >= startOfToday.getTime()).slice(0, 8);
        }

        const formatEventWhen = ev => {
            const d = new Date(ev.start);
            const dayPart = d.toLocaleDateString(CortanaI18n.locale(), { weekday: 'short', month: 'short', day: 'numeric' });
            return ev.allDay ? `${dayPart} · ${localize('All day')}` : `${dayPart} · ${d.toLocaleTimeString(CortanaI18n.locale(), formatTimeOptions())}`;
        };

        let spoken;
        if (!events.length) {
            spoken = mode === 'tomorrow'
                ? localize('You have no Google Calendar events tomorrow.')
                : mode === 'next'
                    ? localize('You have no upcoming Google Calendar events in the next two weeks.')
                    : localize('You have no upcoming Google Calendar events.');
        } else if (mode === 'next') {
            const ev = events[0];
            spoken = localize('Your next event is {title}, {when}.', { title: ev.title, when: formatEventWhen(ev) });
        } else {
            const first = events[0];
            spoken = plural('You have {count} event: {first}.', 'You have {count} upcoming events. Next is {first}.', events.length, {
                first: `${first.title} (${formatEventWhen(first)})`,
            });
        }

        displayAndSpeak(spoken, onActionFinished, {}, false);
        if (events.length) {
            const list = document.createElement('div');
            list.className = 'calendar-results-list fade-in-item';
            const titleEl = document.createElement('p');
            titleEl.className = 'reminder-list-title';
            titleEl.textContent = headingText;
            list.append(titleEl);
            for (const ev of events) {
                const row = document.createElement('div');
                row.className = 'reminder-list-item';
                const body = document.createElement('div');
                body.className = 'reminder-text-container';
                const name = document.createElement('span');
                name.className = 'reminder-text';
                name.textContent = ev.title;
                const time = document.createElement('span');
                time.className = 'reminder-time';
                time.textContent = ev.location ? `${formatEventWhen(ev)} · ${ev.location}` : formatEventWhen(ev);
                body.append(name, time);
                row.append(body);
                list.append(row);
            }
            resultsDisplay.append(list);
        }
    } catch (_) {
        if (generation === assistantRequestGeneration) {
            displayAndSpeak(localize("I couldn't check your Google Calendar right now. Try again."), onActionFinished, {}, true);
        }
    }
}

async function removeCalendarEventCommand(rawQuery) {
    const generation = assistantRequestGeneration;
    const query = String(rawQuery || '').trim();
    if (!query) return;
    anim.goToState(AnimationState.THINKING);
    try {
        const result = await ipcRenderer.invoke('get-calendar-events', { days: 30, refresh: true });
        if (generation !== assistantRequestGeneration) return;
        if (!result?.connected) {
            displayAndSpeak(localize("Your Google Calendar isn't connected yet. Connect your Google account in About me to manage calendar events."), onActionFinished, {}, false);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'choice-button neutral';
            btn.textContent = localize('Open About me');
            btn.onclick = () => openNotebook('about');
            resultsDisplay.append(btn);
            return;
        }
        const events = Array.isArray(result.events) ? result.events : [];
        const needle = query.toLowerCase();
        const exact = events.filter(ev => String(ev.title || '').trim().toLowerCase() === needle);
        const matches = exact.length ? exact : events.filter(ev => {
            const title = String(ev.title || '').trim().toLowerCase();
            return title.includes(needle) || (title.length >= 3 && needle.includes(title));
        });
        if (!matches.length) {
            displayAndSpeak(localize('I couldn\'t find "{title}" on your upcoming Google Calendar.', { title: query }), onActionFinished, {}, false);
            return;
        }
        if (matches.length === 1) {
            const ev = matches[0];
            const del = await ipcRenderer.invoke('delete-calendar-event', { eventId: ev.id });
            if (generation !== assistantRequestGeneration) return;
            if (del?.success) {
                displayAndSpeak(localize('I\'ve removed "{title}" from your Google Calendar.', { title: ev.title }), onActionFinished, {}, false);
            } else {
                displayAndSpeak(del?.error || localize('Could not remove that event from Google Calendar.'), onActionFinished, {}, true);
            }
            return;
        }
        const formatEventWhen = ev => {
            const d = new Date(ev.start);
            const dayPart = d.toLocaleDateString(CortanaI18n.locale(), { weekday: 'short', month: 'short', day: 'numeric' });
            return ev.allDay ? `${dayPart} · ${localize('All day')}` : `${dayPart} · ${d.toLocaleTimeString(CortanaI18n.locale(), formatTimeOptions())}`;
        };
        displayAndSpeak(localize('I found more than one matching event. Choose the one you want to remove.'), onActionFinished, {}, false);
        const list = document.createElement('div');
        list.className = 'calendar-results-list fade-in-item';
        for (const ev of matches.slice(0, 8)) {
            const row = document.createElement('div');
            row.className = 'reminder-list-item';
            const body = document.createElement('div');
            body.className = 'reminder-text-container';
            const name = document.createElement('span');
            name.className = 'reminder-text';
            name.textContent = ev.title;
            const time = document.createElement('span');
            time.className = 'reminder-time';
            time.textContent = formatEventWhen(ev);
            body.append(name, time);
            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'choice-button neutral';
            removeBtn.textContent = localize('Remove');
            removeBtn.onclick = async () => {
                removeBtn.disabled = true;
                const del = await ipcRenderer.invoke('delete-calendar-event', { eventId: ev.id });
                if (del?.success) {
                    row.remove();
                    if (!list.querySelector('.reminder-list-item')) list.remove();
                    displayAndSpeak(localize('I\'ve removed "{title}" from your Google Calendar.', { title: ev.title }), onActionFinished, {}, false);
                } else {
                    removeBtn.disabled = false;
                    displayAndSpeak(del?.error || localize('Could not remove that event from Google Calendar.'), onActionFinished, {}, true);
                }
            };
            row.append(body, removeBtn);
            list.append(row);
        }
        resultsDisplay.append(list);
    } catch (_) {
        if (generation === assistantRequestGeneration) {
            displayAndSpeak(localize('Could not remove that event from Google Calendar.'), onActionFinished, {}, true);
        }
    }
}

async function runGoogleSyncCommand() {
    const generation = assistantRequestGeneration;
    if (!accountsStatus?.providers?.google?.connected) {
        displayAndSpeak(localize("No Google account is connected yet. Connect one in About me to sync your calendar and tasks."), onActionFinished, {}, false);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-button neutral';
        btn.textContent = localize('Open About me');
        btn.onclick = () => openNotebook('about');
        resultsDisplay.append(btn);
        return;
    }
    anim.goToState(AnimationState.WORKING);
    const res = await ipcRenderer.invoke('sync-accounts', { provider: 'google' }).catch(() => ({ success: false, error: localize('Sync failed. Try again.') }));
    if (generation !== assistantRequestGeneration) return;
    if (res.notebook) {
        notebookData = res.notebook;
        renderTodos();
    }
    if (res.status) {
        accountsStatus = res.status;
        updateAccountChrome(accountsStatus);
    }
    displayAndSpeak(res.success ? localize('Your Google Calendar and tasks are up to date.') : (res.error || localize('Sync failed. Try again.')), onActionFinished, {}, !res.success);
}

async function runGoogleBackupCommand() {
    const generation = assistantRequestGeneration;
    const google = accountsStatus?.providers?.google;
    const hasBackupEnabled = Boolean(google?.connected && (google.features?.cloudBackup || google.features?.collectionsBackup));
    if (!hasBackupEnabled) {
        displayAndSpeak(localize("Cloud backup isn't turned on. You can enable it in About me."), onActionFinished, {}, false);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'settings-button';
        btn.textContent = localize('Open About me');
        btn.onclick = () => openNotebook('about');
        resultsDisplay.append(btn);
        return;
    }
    anim.goToState(AnimationState.WORKING);
    const res = await ipcRenderer.invoke('backup-settings-cloud', { provider: 'google' }).catch(() => ({ success: false, error: localize('Could not complete backup.') }));
    if (generation !== assistantRequestGeneration) return;
    if (res.status) accountsStatus = res.status;
    let spoken = res.error || localize('Could not complete backup.');
    if (res.success) {
        if (res.backedUpSettings && res.backedUpCollections) {
            spoken = localize("I've backed up your Cortana settings and collections to Google Drive.");
        } else if (res.backedUpCollections) {
            spoken = localize("I've backed up your collections to Google Drive.");
        } else {
            spoken = localize("I've backed up your Cortana settings to Google Drive.");
        }
    }
    displayAndSpeak(spoken, onActionFinished, {}, !res.success);
}

function processQuery(query) {
    if (handleAlertQuery(query)) return;
    ++assistantRequestGeneration;
    hideWebLink();
    resultsDisplay.innerHTML = '';
    const customAction = CortanaCustomActions.matchCustomAction(customActions, query);
    if (customAction && customAction.actions.length > 0) {
        if (customAction.condition) void runCustomAction(customAction);
        else executeActionSequence(customAction.actions);
        return;
    }

    const { matchedSkill, matchedCommand, text, localClock } = matchBuiltIn(query);
    if (matchedSkill) {
        executeAssistantSkill(matchedSkill);
        return;
    }
    if (matchedCommand) {
        matchedCommand.handler(text.match(matchedCommand.regex), text, matchedCommand.clockCreation && useWindowsClock && !localClock && !isLinux);
        return;
    }

    if (aiEnabled && (navigator.onLine || isLoopback(aiApiUrl))) {
        anim.goToState(AnimationState.THINKING);
        resultsDisplay.innerHTML = '';
        const p = document.createElement('p');
        p.className = 'fade-in-item';
        p.textContent = localize('Thinking...');
        resultsDisplay.appendChild(p);
        requestAIAnswer(query);
        return;
    }

    performWebSearch(query);
}

function requestAIAnswer(query) {
    const generation = ++assistantRequestGeneration;
    return ipcRenderer.invoke('ask-openai', query).then(result => {
        if (generation !== assistantRequestGeneration) return;
        displayAndSpeak(result.success ? result.text : result.error || localize("I couldn't get an answer from your AI provider. Try again."), onActionFinished, {}, !result.success);
    }).catch(() => {
        if (generation !== assistantRequestGeneration) return;
        displayAndSpeak(localize("I couldn't get an answer from your AI provider. Try again."), onActionFinished, {}, true);
    });
}

function onSearch() {
    const query = searchBar.value.trim();
    if (!query) return;
    if (handleAlertQuery(query)) {
        clearSearchBar();
        setStateIdle();
        return;
    }
    if (isBusy) return;

    isBusy = true;
    lastQuery = query;

    setStateActive();
    searchBar.blur();
    clearTimeout(blurCleanupTimer);
    clearSearchBar();
    resultsDisplay.innerHTML = '';

    playCue(requestSound);
    processQuery(query);
}

async function executeActionSequence(actions) {
    const generation = assistantRequestGeneration;
    let builtInHandledCompletion = false;
    for (let i = 0; i < actions.length; i++) {
        const action = actions[i];
        if (generation !== assistantRequestGeneration) return;
        if (!action || !action.type || !action.value) {
            console.warn('Skipping invalid action:', action);
            continue;
        }
        try {
            switch (action.type) {
                case 'speak':
                    builtInHandledCompletion = false;
                    await new Promise(resolve => {
                        displayAndSpeak(action.value, resolve, {}, false);
                    });
                    break;
                case 'open_app':
                    if (!(await ipcRenderer.invoke('open-action-path', action.value)).success) throw new Error('Could not open action path');
                    break;
                case 'open_url':
                    if (!(await ipcRenderer.invoke('open-action-url', action.value)).success) throw new Error('Could not open action website');
                    break;
                case 'play_sound':
                    await new Promise((resolve, reject) => {
                        const soundPath = path.isAbsolute(action.value) ? action.value : path.join(appRoot, action.value);
                        const audio = new Audio(window.cortana.fileUrl(soundPath));
                        const cleanup = () => {
                            audio.onended = null;
                            audio.onerror = null;
                        };
                        audio.onended = () => {
                            cleanup();
                            resolve();
                        };
                        audio.onerror = (error) => {
                            cleanup();
                            reject(error);
                        };
                        speakerOutput.play(audio, { isCurrent: () => generation === assistantRequestGeneration })
                            .then(played => { if (!played) { cleanup(); resolve(); } })
                            .catch(error => { cleanup(); reject(error); });
                    });
                    break;
                case 'run_command': {
                    const result = await ipcRenderer.invoke('run-action-command', action.value);
                    if (!result?.success) throw new Error(result?.error || 'Could not run action command');
                    break;
                }
                case 'wait': {
                    const seconds = CortanaCustomActions.parseWaitSeconds(action.value);
                    if (seconds === null) throw new Error('Invalid wait duration');
                    await new Promise(resolve => {
                        const started = Date.now();
                        const durationMs = Math.round(seconds * 1000);
                        const tick = () => {
                            if (generation !== assistantRequestGeneration || Date.now() - started >= durationMs) {
                                resolve();
                                return;
                            }
                            setTimeout(tick, Math.min(100, durationMs - (Date.now() - started)));
                        };
                        setTimeout(tick, Math.min(100, durationMs));
                    });
                    break;
                }
                case 'click_button':
                case 'press_key': {
                    const result = await ipcRenderer.invoke('run-ui-action', { type: action.type, value: action.value });
                    if (!result?.success) throw new Error(result?.error || 'Could not complete desktop action');
                    break;
                }
                case 'cortana_command': {
                    const { matchedSkill, matchedCommand, text, localClock } = matchBuiltIn(action.value);
                    const isFinal = i === actions.length - 1;
                    if (matchedSkill) {
                        builtInHandledCompletion = isFinal;
                        await executeAssistantSkill(matchedSkill);
                    } else if (matchedCommand) {
                        builtInHandledCompletion = isFinal;
                        await matchedCommand.handler(
                            text.match(matchedCommand.regex),
                            text,
                            matchedCommand.clockCreation && useWindowsClock && !localClock && !isLinux
                        );
                    } else {
                        throw new Error('Built-in command not recognized');
                    }
                    if (!isFinal && generation === assistantRequestGeneration) isBusy = true;
                    break;
                }
            }
        } catch (error) {
            if (generation !== assistantRequestGeneration) return;
            console.error(`Error executing action ${action.type}:`, error);
            const step = i + 1;
            displayAndSpeak(actionNames[action.type]
                ? localize("I couldn't finish step {step}: {action}. Check this action in Settings.", { step, action: actionNames[action.type] })
                : localize("I couldn't finish step {step}: the action. Check this action in Settings.", { step }), onActionFinished, {}, true);
            return;
        }
    }
    if (generation !== assistantRequestGeneration) return;
    if (!builtInHandledCompletion) onActionFinished();
}

const actionNames = {
    speak: localize('Say something'),
    open_app: localize('Open an app or file'),
    open_url: localize('Open a website'),
    play_sound: localize('Play a sound'),
    run_command: localize('Run a command'),
    wait: localize('Wait'),
    cortana_command: localize('Run a Cortana command'),
    click_button: localize('Click a button'),
    press_key: localize('Press a key'),
};

function renderActionSequenceUI(actions, focus) {
    // Rebuilding removes the focused control; restore focus to its replacement.
    const hadFocus = actionSequenceList.contains(document.activeElement);
    actionSequenceList.innerHTML = '';

    actions.forEach((action, index) => {
        const isLastItem = index === actions.length - 1;
        const actionItem = createActionItemUI(action, index, isLastItem);
        actionSequenceList.appendChild(actionItem);
    });

    validateAndApplyActionFormState();
    if (focus && hadFocus) (actionSequenceList.children[focus.index]?.querySelector(focus.selector) || document.getElementById('add-action-to-sequence-btn'))?.focus();
}

function createActionItemUI(action, index, isLastItem) {
    const itemDiv = document.createElement('div');
    itemDiv.className = 'action-item';
    itemDiv.dataset.index = index;

    const header = document.createElement('div');
    header.className = 'action-item-header';

    const label = document.createElement('span');
    label.className = 'action-item-label';
    label.textContent = localize('Step {step}', { step: index + 1 });

    const controls = document.createElement('div');
    controls.className = 'action-item-controls';

    if (index > 0) {
        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.innerHTML = '&#xE70E;';
        upBtn.className = 'action-move-up';
        upBtn.setAttribute('aria-label', localize('Move step {step} up', { step: index + 1 }));
        upBtn.onclick = () => moveAction(index, -1);
        controls.appendChild(upBtn);
    }

    if (!isLastItem) {
        const downBtn = document.createElement('button');
        downBtn.type = 'button';
        downBtn.innerHTML = '&#xE70D;';
        downBtn.className = 'action-move-down';
        downBtn.setAttribute('aria-label', localize('Move step {step} down', { step: index + 1 }));
        downBtn.onclick = () => moveAction(index, 1);
        controls.appendChild(downBtn);
    }

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.innerHTML = '&#xE74D;';
    deleteBtn.setAttribute('aria-label', localize('Delete step {step}', { step: index + 1 }));
    deleteBtn.className = 'delete';
    deleteBtn.onclick = () => removeAction(index);
    controls.appendChild(deleteBtn);

    header.appendChild(label);
    header.appendChild(controls);

    const body = document.createElement('div');
    body.className = 'action-item-body';

    const primaryRow = document.createElement('div');
    primaryRow.className = 'action-item-primary-row';

    const typeSelect = document.createElement('select');
    typeSelect.className = 'action-item-type-select';
    for (const [value, text] of Object.entries(actionNames)) {
        if (isLinux && ['click_button', 'press_key'].includes(value) && value !== action.type) continue;
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        if (value === action.type) option.selected = true;
        typeSelect.appendChild(option);
    }
    typeSelect.setAttribute('aria-label', localize('Action for step {step}', { step: index + 1 }));
    typeSelect.onchange = () => {
        const actions = getCurrentActionsFromForm();
        if (actions[index].type === 'wait' && !actions[index].value) actions[index].value = '2';
        renderActionSequenceUI(actions, { index, selector: '.action-item-type-select' });
    };
    primaryRow.appendChild(typeSelect);

    const valueInput = document.createElement('input');
    valueInput.type = action.type === 'wait' ? 'number' : 'text';
    if (action.type === 'wait') {
        valueInput.min = '0.5';
        valueInput.max = '60';
        valueInput.step = '0.5';
    }
    valueInput.className = 'action-item-value-input';
    valueInput.value = action.value || '';
    valueInput.placeholder = ({
        speak: localize('What should Cortana say?'),
        open_app: localize('Choose an app or file...'),
        open_url: 'https://example.com',
        play_sound: localize('Choose a sound file...'),
        run_command: localize('Command to run'),
        wait: '2',
        cortana_command: localize('e.g., set timer for 25 minutes'),
        click_button: localize('Button name (or Window | Button)'),
        press_key: localize('e.g., Space, Enter, or Ctrl+S'),
    })[action.type] || '';
    valueInput.setAttribute('aria-label', localize('Step {step}: {action}', { step: index + 1, action: actionNames[action.type] || localize('Action') }));
    valueInput.oninput = validateAndApplyActionFormState;
    primaryRow.appendChild(valueInput);

    if (action.type === 'wait') {
        const unit = document.createElement('span');
        unit.className = 'action-wait-unit';
        unit.textContent = localize('sec');
        primaryRow.appendChild(unit);
    }

    if (action.type === 'open_app' || action.type === 'play_sound') {
        const browseBtn = document.createElement('button');
        browseBtn.type = 'button';
        browseBtn.textContent = '...';
        browseBtn.setAttribute('aria-label', action.type === 'play_sound'
            ? localize('Browse for a sound for step {step}', { step: index + 1 })
            : localize('Browse for an app or file for step {step}', { step: index + 1 }));
        browseBtn.className = 'action-item-browse-btn';
        browseBtn.onclick = async () => {
            let filters = [];
            if (action.type === 'open_app') {
                filters = isLinux
                    ? [{ name: localize('All Files'), extensions: ['*'] }]
                    : [
                        { name: localize('Applications'), extensions: ['exe', 'lnk', 'bat', 'cmd', 'ps1'] },
                        { name: localize('All Files'), extensions: ['*'] },
                    ];
            } else if (action.type === 'play_sound') {
                filters = [
                    { name: localize('Audio Files'), extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac'] },
                    { name: localize('All Files'), extensions: ['*'] },
                ];
            }
            const result = await ipcRenderer.invoke('show-open-dialog', {
                properties: ['openFile'],
                filters,
            });
            if (!result.canceled && result.filePaths.length > 0) {
                valueInput.value = result.filePaths[0];
                validateAndApplyActionFormState();
            }
        };
        primaryRow.appendChild(browseBtn);
    }

    body.appendChild(primaryRow);

    if (action.type === 'run_command') {
        const runCommandWarning = document.createElement('span');
        runCommandWarning.className = 'action-step-warning';
        runCommandWarning.textContent = localize('This command will run with your user account permissions.');
        body.appendChild(runCommandWarning);
    }

    const stepHint = document.createElement('p');
    stepHint.className = 'action-step-hint';
    stepHint.hidden = true;
    body.appendChild(stepHint);

    const stepError = document.createElement('p');
    stepError.className = 'action-step-error';
    stepError.hidden = true;
    body.appendChild(stepError);

    itemDiv.appendChild(header);
    itemDiv.appendChild(body);
    return itemDiv;
}

function getCurrentActionsFromForm() {
    const actionItems = actionSequenceList.querySelectorAll('.action-item');
    return Array.from(actionItems).map(item => ({
        type: item.querySelector('.action-item-type-select').value,
        value: item.querySelector('.action-item-value-input')?.value || '',
    }));
}

function moveAction(index, direction) {
    let actions = getCurrentActionsFromForm();
    if (index + direction < 0 || index + direction >= actions.length) return;
    const to = index + direction;
    [actions[index], actions[to]] = [actions[to], actions[index]];
    // Keep the same direction's button unless the step has reached that end of the list.
    const up = direction < 0 ? to > 0 : to === actions.length - 1;
    renderActionSequenceUI(actions, { index: to, selector: up ? '.action-move-up' : '.action-move-down' });
}

function removeAction(index) {
    let actions = getCurrentActionsFromForm();
    actions.splice(index, 1);
    renderActionSequenceUI(actions, { index: Math.min(index, actions.length - 1), selector: '.delete' });
}

let activeAlert = null;
let alertAudio = null;
let alertListening = false;
let alertActionPending = false;
let alertConfirmationTimeout = null;
const alertPanelExits = new WeakMap();
let alertPanelRevision = 0;

function showAlertPanel(panel) {
    alertPanelExits.delete(panel);
    panel.classList.remove('alert-exiting');
    panel.hidden = false;
    panel.inert = false;
}

function hideAlertPanel(panel, immediate = false) {
    const finish = () => {
        alertPanelExits.delete(panel);
        panel.hidden = true;
        panel.classList.remove('alert-exiting');
    };
    panel.inert = true;
    if (immediate || panel.hidden) { finish(); return; }
    const pending = alertPanelExits.get(panel);
    if (pending) return pending;
    const current = getComputedStyle(panel);
    panel.style.setProperty('--alert-exit-transform', current.transform);
    panel.style.setProperty('--alert-exit-opacity', current.opacity);
    panel.classList.add('alert-exiting');
    const animation = panel.getAnimations().find(item => item.animationName === 'alertExit');
    if (!animation) { finish(); return; }
    const settle = () => {
        if (alertPanelExits.get(panel) === exit) finish();
    };
    const exit = animation.finished.then(settle, settle);
    alertPanelExits.set(panel, exit);
    return exit;
}

function stopAlertSound() {
    if (!alertAudio) return;
    alertAudio.onended = null;
    speakerOutput.stop(alertAudio);
    alertAudio = null;
}

function playAlertSound(alert, sound = alert.sound) {
    const audio = new Audio();
    const soundPath = path.isAbsolute(sound) ? sound : path.join(appRoot, sound);
    audio.preload = 'none';
    audio.src = window.cortana.fileUrl(soundPath);
    audio.loop = alert.loop;
    alertAudio = audio;
    const isCurrent = () => alertAudio === audio && activeAlert?.id === alert.id && !alertListening;
    const finish = () => {
        if (isCurrent()) ipcRenderer.send('alert-chime-finished', alert.id);
    };
    const retry = () => {
        if (!isCurrent()) return;
        audio.onerror = null;
        if (sound !== 'notify.wav') {
            stopAlertSound();
            playAlertSound(alert, 'notify.wav');
        } else finish();
    };
    audio.onended = finish;
    audio.onerror = retry;
    void speakerOutput.play(audio, { isCurrent }).catch(retry);
}

function setAlertListening(listening) {
    if (alertListening === listening) return;
    alertListening = listening;
    if (listening) stopAlertSound();
    else if (activeAlert && !activeAlert.played) playAlertSound(activeAlert);
}

function renderAlert({ alert, waiting }) {
    const previous = activeAlert;
    const changed = alert?.id !== previous?.id;
    activeAlert = alert;
    const panel = document.getElementById('cortana-alert');
    const revision = ++alertPanelRevision;
    if (changed) {
        stopAlertSound();
        document.getElementById('cortana-alert-error').hidden = true;
        void hideAlertPanel(document.getElementById('cortana-alert-confirmation'), true);
    }
    if (alert?.played) stopAlertSound();
    if (!alert) { void hideAlertPanel(panel); return; }

    const paint = () => {
        if (revision !== alertPanelRevision) return;
        showAlertPanel(panel);
        const title = document.getElementById('cortana-alert-title');
        const label = document.getElementById('cortana-alert-label');
        const queue = document.getElementById('cortana-alert-queue');
        if (panel.dataset.alertId !== alert.id) {
            panel.dataset.alertId = alert.id;
            title.textContent = alert.kind === 'timer' ? localize("Time's up") : localize('Reminder');
            label.textContent = alert.kind === 'reminder' ? reminderDisplayText(alert.label) : alert.label;
            label.hidden = !alert.label;
        }
        const waitingText = waiting ? plural('{count} more alert', '{count} more alerts', waiting) : '';
        if (queue.textContent !== waitingText) queue.textContent = waitingText;
        queue.hidden = !waiting;
    };
    const exit = previous && panel.dataset.alertId !== alert.id && hideAlertPanel(panel);
    if (exit) void exit.then(paint);
    else paint();
    if (!alert.played && !alertAudio && !alertListening) playAlertSound(alert);
}

async function actOnAlert(command) {
    if (!activeAlert || alertActionPending) return;
    const id = activeAlert.id;
    const error = document.getElementById('cortana-alert-error');
    const buttons = [document.getElementById('alert-dismiss'), document.getElementById('alert-snooze')];
    const focused = buttons.includes(document.activeElement);
    alertActionPending = true;
    for (const button of buttons) button.disabled = true;
    error.hidden = true;
    try {
        const result = await ipcRenderer.invoke('act-on-alert', { id, ...command });
        if (!result.success) {
            if (activeAlert?.id === id) { error.textContent = result.error; error.hidden = false; }
            return;
        }
        await alertPanelExits.get(document.getElementById('cortana-alert'));
        if (command.action === 'snooze') {
            const confirmation = document.getElementById('cortana-alert-confirmation');
            document.getElementById('cortana-alert-confirmation-text').textContent =
                plural('Snoozed for {count} minute.', 'Snoozed for {count} minutes.', command.minutes);
            showAlertPanel(confirmation);
            clearTimeout(alertConfirmationTimeout);
            alertConfirmationTimeout = setTimeout(() => void hideAlertPanel(confirmation), 4000);
        }
    } catch (_) {
        if (activeAlert?.id === id) {
            error.textContent = localize("I couldn't update this alert. Try again.");
            error.hidden = false;
        }
    } finally {
        alertActionPending = false;
        for (const button of buttons) button.disabled = false;
        if (focused && document.activeElement === document.body) {
            (activeAlert ? buttons[0] : searchBar).focus({ preventScroll: true });
        }
    }
}

function handleAlertQuery(query) {
    const command = currentAlertCommand(query);
    if (!command) return false;
    if (command.action === 'snooze') {
        const value = command.minutes;
        command.minutes = /^\d+$/.test(value) ? Number(value) : parseTemporalNumberWords(value);
    }
    void actOnAlert(command).finally(() => setAlertListening(false));
    return true;
}

function currentAlertCommand(query) {
    if (!activeAlert) return null;
    const text = CortanaPhrases.unwrap(CortanaCommandLanguage.toEnglish(query));
    if (/ timer$/i.test(text) && (activeAlert.kind === 'reminder' || activeAlert.played)) return null;
    return CortanaAlerts.parseAlertCommand(text);
}

function validateAndApplyActionFormState() {
    const actions = getCurrentActionsFromForm();
    const triggerText = customActionTriggerInput.value.trim();
    const aliases = typeof customActionAliasesInput !== 'undefined' && customActionAliasesInput
        ? CortanaCustomActions.parseAliasesInput(customActionAliasesInput.value, triggerText)
        : [];
    const matchMode = typeof customActionMatchMode !== 'undefined' && customActionMatchMode?.value === 'exact' ? 'exact' : 'phrase';

    let isValid = true;
    let warningMessage = '';

    const items = actionSequenceList.querySelectorAll('.action-item');
    actions.forEach((step, idx) => {
        const check = CortanaCustomActions.validateStep(step, localize);
        const errEl = items[idx]?.querySelector('.action-step-error');
        const showInline = !check.valid && step.value.trim() !== '';
        if (errEl) {
            errEl.textContent = showInline ? check.error : '';
            errEl.hidden = !showInline;
        }
        const hintEl = items[idx]?.querySelector('.action-step-hint');
        if (hintEl) {
            let hintText = '';
            if (check.valid && step.type === 'cortana_command' && typeof matchBuiltIn === 'function') {
                const { matchedSkill, matchedCommand } = matchBuiltIn(step.value);
                if (!matchedSkill && !matchedCommand) {
                    hintText = localize("I don't recognize this built-in command yet. Try phrasing like “mute” or “set timer for 25 minutes”.");
                }
            }
            hintEl.textContent = hintText;
            hintEl.hidden = !hintText;
        }
        if (!check.valid) {
            isValid = false;
            if (!warningMessage) warningMessage = check.error;
        }
    });

    if (!actions.length) {
        isValid = false;
        warningMessage = localize('Add a step for Cortana to carry out.');
    } else if (actions.length > CortanaCustomActions.MAX_ACTION_COUNT_PER_SEQUENCE) {
        isValid = false;
        warningMessage = localize('Each custom action can have up to 20 steps.');
    }

    if (aliases.length > CortanaCustomActions.MAX_ALIASES) {
        isValid = false;
        warningMessage = localize('You can add up to 10 alternate phrases.');
    }

    if (typeof readConditionFromForm === 'function' && typeof customActionConditionType !== 'undefined' && customActionConditionType) {
        const cond = readConditionFromForm();
        if (cond) {
            const condCheck = CortanaCustomActions.validateCondition(cond, localize);
            if (!condCheck.valid) {
                isValid = false;
                if (!warningMessage) warningMessage = condCheck.error;
            }
        }
        if (customActionElseSpeak && customActionElseSpeak.value.trim()) {
            if (customActionElseSpeak.value.length > CortanaCustomActions.MAX_VALUE_LENGTH ||
                CortanaCustomActions.hasControlChars(customActionElseSpeak.value)) {
                isValid = false;
                if (!warningMessage) warningMessage = localize('Fallback reply is too long or contains invalid characters.');
            }
        }
    }

    if (!triggerText) {
        isValid = false;
    } else if (triggerText.length > CortanaCustomActions.MAX_TRIGGER_LENGTH || CortanaCustomActions.hasControlChars(triggerText)) {
        isValid = false;
        warningMessage = localize('Trigger phrases can be up to 256 characters.');
    }

    if (typeof customActionTriggerHint !== 'undefined' && customActionTriggerHint) {
        let hint = '';
        if (triggerText && typeof customActions !== 'undefined' && Array.isArray(customActions)) {
            const others = customActions.filter((_, idx) => idx !== (typeof editingActionIndex === 'number' ? editingActionIndex : -1));
            const allNewPhrases = [triggerText, ...aliases].map(p => p.toLowerCase());
            const dup = others.find(other => CortanaCustomActions.getTriggers(other).some(p => allNewPhrases.includes(p.toLowerCase())));
            if (dup) {
                hint = localize('Another custom action already uses "{trigger}".', { trigger: dup.trigger });
            } else if (typeof matchBuiltIn === 'function') {
                const { matchedSkill, matchedCommand } = matchBuiltIn(triggerText);
                if (matchedSkill || matchedCommand) {
                    hint = localize('Note: this phrase will override a built-in Cortana command.');
                }
            }
        }
        customActionTriggerHint.textContent = hint;
        customActionTriggerHint.hidden = !hint;
    }

    customActionSaveBtn.disabled = !isValid;
    actionSequenceWarning.textContent = warningMessage;
    actionSequenceWarning.style.display = warningMessage ? 'block' : 'none';

    const addStepButton = document.getElementById('add-action-to-sequence-btn');
    if (addStepButton) {
        addStepButton.disabled = actions.length >= CortanaCustomActions.MAX_ACTION_COUNT_PER_SEQUENCE;
    }
}

function setupFirstRun() {
    const answer = document.getElementById('tour-answer');
    document.getElementById('tour-joke').onclick = () => { answer.textContent = getJoke(); };
    document.getElementById('tour-time').onclick = () => { answer.textContent = new Date().toLocaleTimeString(CortanaI18n.locale(), formatTimeOptions()); };
    firstRun = CortanaFirstRun.createTour({
        animateContent: contentMotion,
        host: document.getElementById('first-run-panel'),
        createRenderer: canvas => new GifRenderer(canvas),
        load: (renderer, file, height) => renderer.load(path.join(appRoot, file), Math.round(height * Math.min(2, window.devicePixelRatio || 1))),
        getTheme: () => themeColor,
        getOrbFile: () => anim.skin === 'miantuan' ? MIANTUAN_FILES.idle : ANIMATION_FILES.static,
        getProfile: () => notebookData.profile || {},
        getOptions: () => ({ ttsEngine, listeningSounds,
            ringUntilDismissed: document.getElementById('ring-until-dismissed').checked,
            showHomeSuggestions: document.getElementById('home-suggestions').checked }),
        save: async (profile, patch) => {
            if (profile) {
                const latest = await ipcRenderer.invoke('get-notebook');
                const previous = { name: '', home: '', work: '', weatherCity: '', ...latest.profile };
                if (previous.name !== profile.name || previous.weatherCity !== profile.weatherCity) {
                    latest.profile = { ...previous, ...profile };
                    const result = await ipcRenderer.invoke('save-notebook', latest);
                    if (!result.success) return result;
                    notebookData = latest;
                    document.getElementById('notebook-name').value = latest.profile.name;
                    document.getElementById('weather-city-input').value = latest.profile.weatherCity;
                }
            }
            const result = await ipcRenderer.invoke('set-settings', { ...patch, firstRunComplete: true, firstRunRelease: 'tour-v2' });
            if (result.success) {
                firstRunNeeded = false;
                if ('showHomeSuggestions' in patch) applyHomeSuggestions(patch.showHomeSuggestions);
                if ('listeningSounds' in patch) document.getElementById('listening-sounds-toggle').checked = listeningSounds = patch.listeningSounds;
                if ('ringUntilDismissed' in patch) document.getElementById('ring-until-dismissed').checked = patch.ringUntilDismissed;
                if (patch.ttsEngine) {
                    ttsEngineSelect.value = ttsEngine = patch.ttsEngine;
                    updateTtsEngineUI();
                    if (ttsEngine === 'edge') void loadEdgeVoices().catch(() => {});
                }
            }
            return result;
        },
        onVisibility: visible => {
            document.body.classList.toggle('first-run-visible', visible);
            animationContainer.inert = reminderContainer.inert = visible;
            animationContainer.style.display = visible ? 'none' : '';
            searchBar.disabled = micBtn.disabled = visible;
            ipcRenderer.send('set-settings-visibility', visible);
            refreshVisualActivity();
        },
        onFinished: () => { firstRunNeeded = false; setNavigationPage('home'); setStateIdle(); searchBar.focus({ preventScroll: true }); },
    });
    document.getElementById('first-run-replay').onclick = () => void openFirstRun();
    window.addEventListener('beforeunload', () => firstRun.destroy());
}

async function openFirstRun(options = {}) {
    if (!firstRun || firstRun.saving) return;
    ++assistantRequestGeneration;
    _stopSpeechFromOutside?.(); cancelSpeechOutput(); clearTimeout(blurCleanupTimer);
    hideSearchPanel(); clearSearchBar(); searchResultsActive = false;
    closeNotebook({ immediate: true, switching: true }); closeSettings(true, { switching: true });
    reminderContainer.classList.remove('visible');
    collapseNavigation(); setNavigationPage('home');
    await firstRun.open({ additional: firstRunNeeded && additionalTour, ...options });
}

let notebookData = { notes: '', todos: [], introduced: false, profile: { name: initialPresentation.name || '' } };
let notebookSaveGeneration = 0;
let notebookPreviousFocus = null;
let notebookPage = 'overview';
let selectedListId = 'tasks';
let selectedCollectionId = null;
let collectionView = 0;
let notebookWrites = Promise.resolve();
const notebookTitles = { overview: localize('Notebook'), day: localize('My day'), about: localize('About me'), reminders: localize('Reminders'), todos: localize('Lists & tasks'), collections: localize('Collections'), notes: localize('Notes') };
function setNavigationPage(page) {
    for (const [id, name] of [['navigation-home','home'], ['notebook-btn','notebook'], ['navigation-collections','collections'], ['navigation-about','about'], ['settings-btn','settings']]) {
        const button = document.getElementById(id);
        if (!button) continue;
        if (name === page) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    }
    collapseNavigation();
}
function collapseNavigation() {
    document.getElementById('cortana-navigation').classList.remove('expanded');
    document.getElementById('navigation-toggle').setAttribute('aria-expanded', 'false');
    document.getElementById('navigation-toggle').setAttribute('aria-label', localize('Expand navigation'));
}
// Period UWP page transitions keep shared controls and the background fixed.
// Move the heading and body in two short, ordered regions.
const contentAnimations = new WeakMap();
const paneAnimations = new WeakMap();
function cancelContentMotion(element) {
    contentAnimations.get(element)?.cancel();
    contentAnimations.delete(element);
}
function contentMotion(element, { leaving = false, back = false, delay = 0 } = {}) {
    const previous = contentAnimations.get(element);
    const current = leaving || previous?.playState === 'running' ? getComputedStyle(element) : null;
    const from = current ? { opacity: current.opacity, transform: current.transform } : null;
    cancelContentMotion(element);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    // Refresh forward content vertically while the rail and Back stay fixed.
    const animation = element.animate(leaving
        ? [from || { opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(40px)' }]
        : [from || { opacity: 0, transform: back ? 'translateX(-40px)' : 'translateY(28px)' }, { opacity: 1, transform: 'none' }],
        { duration: leaving ? 160 : 300, delay: from ? 0 : delay,
            easing: leaving ? 'cubic-bezier(.7,0,1,.5)' : 'cubic-bezier(.1,.9,.2,1)', fill: 'both' });
    contentAnimations.set(element, animation);
    animation.finished.then(() => {
        if (contentAnimations.get(element) === animation) {
            contentAnimations.delete(element);
            animation.cancel();
        }
    }).catch(() => {});
    return animation;
}
function paneRegions(element) {
    const body = element.querySelector('#custom-action-form-container.visible') || element.querySelector('.notebook-body, .settings-main-content');
    return [element.querySelector('.settings-header h1'), body].filter(Boolean);
}
function cancelPaneMotion(element) {
    paneAnimations.delete(element);
    for (const region of paneRegions(element)) cancelContentMotion(region);
}
function enterPaneContent(element, back = false) {
    paneRegions(element).forEach((region, index) => contentMotion(region, { back, delay: index * 33 }));
}
function showPane(element, animate = true) {
    // Keep interrupted region positions; contentMotion continues from that frame.
    paneAnimations.delete(element);
    element.hidden = false; element.inert = false; element.classList.add('visible');
    if (animate) enterPaneContent(element); else cancelPaneMotion(element);
}
function hidePane(element, immediate = false) {
    element.classList.remove('visible'); element.inert = true;
    const generation = {};
    paneAnimations.set(element, generation);
    if (immediate) { cancelPaneMotion(element); element.hidden = true; return; }
    const animations = paneRegions(element).map(region => contentMotion(region, { leaving: true })).filter(Boolean);
    if (!animations.length) { element.hidden = true; return; }
    Promise.all(animations.map(animation => animation.finished)).then(() => {
        if (paneAnimations.get(element) === generation && !element.classList.contains('visible')) element.hidden = true;
    }).catch(() => {});
}
function selectNotebookPage(page = 'overview', focus = true, animate = true) {
    if (!Object.hasOwn(notebookTitles, page)) page = 'overview';
    const changed = notebookPage !== page;
    ++collectionView;
    notebookPage = page;
    setNavigationPage(page === 'about' ? 'about' : page === 'collections' ? 'collections' : 'notebook');
    document.getElementById('notebook-sidebar').classList.toggle('organizer-open', page === 'overview');
    document.getElementById('notebook-profile-name').textContent = notebookData.profile?.name?.trim() || accountsStatus?.primary?.firstName || localize('About me');
    for (const item of document.querySelectorAll('.notebook-page')) item.hidden = item.id !== `notebook-${page}`;
    document.getElementById('notebook-title').textContent = notebookTitles[page];
    document.getElementById('notebook-back').setAttribute('aria-label', page === 'overview' ? localize('Back to Cortana') : localize('Back to Notebook'));
    document.getElementById('notebook-intro').hidden = page !== 'overview';
    document.getElementById('reminder-tools').hidden = page !== 'reminders';
    document.getElementById('notebook-save-status').hidden = ['overview', 'reminders', 'day'].includes(page);
    refreshVisualActivity();
    if (page === 'overview' && notebookAnim && !notebookAnim.state) notebookAnim.goToState(AnimationState.IDLE).catch(error => console.warn('Notebook orb could not be loaded:', error.message));
    document.querySelector('.notebook-content').scrollTop = 0;
    if (animate && changed) enterPaneContent(document.getElementById('notebook-sidebar'), page === 'overview');
    if (focus) document.getElementById('notebook-back').focus({ preventScroll: true });
    if (page === 'reminders') {
        document.getElementById('notebook-reminder-error').hidden = true;
        renderNotebookReminders();
    }
    if (page === 'collections') renderCollections();
    if (page === 'about') renderAboutAccounts();
    if (page === 'todos') void refreshGoogleTasksInBackground();
}
// A collection opens inside the Collections page, so Back and Escape leave it before they leave the page.
function notebookBack() {
    if (notebookPage === 'collections' && selectedCollectionId) showCollection(null);
    else if (notebookPage === 'overview') closeNotebook();
    else guardUnsavedAccountChanges(() => selectNotebookPage());
}
// Queue ordinary saves with collection edits so a later note cannot write back stale collections.
function queueNotebook(operation) {
    const result = notebookWrites.then(operation);
    notebookWrites = result.catch(() => {});
    return result;
}
function persistNotebook() {
    return queueNotebook(() => writeNotebook(notebookData));
}
function updateCollections(change) {
    return queueNotebook(async () => {
        const data = { ...notebookData, collections: structuredClone(notebookData.collections || []) };
        const result = change(data);
        if (!result.changed) return result;
        if (!await writeNotebook(data)) {
            return { success: false, message: localize("I couldn't save that collection change. Please try again.") };
        }
        notebookData.collections = data.collections;
        return result;
    });
}
async function writeNotebook(data) {
    const generation = ++notebookSaveGeneration;
    const status = document.getElementById('notebook-save-status');
    status.textContent = localize('Saving...');
    try {
        const result = await ipcRenderer.invoke('save-notebook', data);
        if (generation === notebookSaveGeneration) {
            if (result.success) {
                const google = accountsStatus?.providers?.google;
                if (result.collectionsBackupQueued && notebookPage === 'collections') {
                    pendingCollectionsBackupStatus = true;
                    status.textContent = localize('Saved · Backing up to Google Drive…');
                } else if (notebookPage === 'todos' && google?.connected && google.features?.tasks && google.features?.autoSync) {
                    status.textContent = localize('Saved · Syncing with Google Tasks');
                } else {
                    pendingCollectionsBackupStatus = false;
                    status.textContent = localize('Saved on this computer');
                }
                settingSaveErrors.delete('weatherCity');
                if (!settingSaveErrors.size) document.getElementById('settings-save-error').hidden = true;
                if (result.tasksChanged) scheduleAutoGoogleTasksSync();
            } else {
                pendingCollectionsBackupStatus = false;
                status.textContent = result.error;
            }
        }
        return result.success;
    } catch (_) {
        pendingCollectionsBackupStatus = false;
        if (generation === notebookSaveGeneration) status.textContent = localize('Could not save. Your changes are still here; try again.');
        return false;
    }
}
function renderTodos() {
    const list = document.getElementById('todo-list');
    list.replaceChildren();
    if (!(CortanaLists.all(notebookData).find(list=>list.id===selectedListId)?.items || notebookData.todos).length) {
        const empty = document.createElement('p');
        empty.textContent = localize('All clear. Add something you want to do.');
        list.appendChild(empty);
    }
    const current = CortanaLists.all(notebookData).find(list=>list.id===selectedListId) || CortanaLists.all(notebookData)[0];
    selectedListId=current.id;
    const listName = entry => entry.id === 'tasks' ? localize('Tasks') : entry.name;
    document.getElementById('list-heading').textContent=listName(current);
    document.getElementById('delete-list').hidden=current.id==='tasks';
    const select=document.getElementById('notebook-list-select');select.replaceChildren();
    for(const entry of CortanaLists.all(notebookData)) {const option=document.createElement('option');option.value=entry.id;option.textContent=listName(entry);select.append(option);}select.value=current.id;
    for (const item of current.items) {
        const row = document.createElement('div'); row.className = 'todo-item';
        const check = document.createElement('input'); check.type = 'checkbox'; check.checked = item.done; check.id = `todo-${item.id}`;
        const label = document.createElement('label'); label.htmlFor = check.id; label.textContent = item.text;
        check.onchange = () => { item.done = check.checked; persistNotebook(); };
        const remove = document.createElement('button'); remove.className = 'notebook-delete notebook-icon-button'; remove.textContent = '\uE74D'; remove.title = localize('Delete {item}', { item: item.text }); remove.setAttribute('aria-label', remove.title);
        remove.onclick = () => { const index=current.items.indexOf(item); if(current.id==='tasks')notebookData.todos=notebookData.todos.filter(todo=>todo.id!==item.id);else current.items=current.items.filter(todo=>todo.id!==item.id); renderTodos(); const buttons=list.querySelectorAll('.notebook-delete'); (buttons[Math.min(index, buttons.length-1)]||document.getElementById('todo-text')).focus(); persistNotebook(); };
        row.append(check, label, remove); list.appendChild(row);
    }
}
async function editCollection(change) {
    const id = selectedCollectionId, view = collectionView;
    const result = await updateCollections(data => {
        const current = data.collections.find(entry => entry.id === id);
        return current ? change(current, data) : { success: false, message: localize('Collection no longer available.') };
    });
    if (view !== collectionView || id !== selectedCollectionId) return false;
    if (!result.success) document.getElementById('notebook-save-status').textContent = result.message;
    renderCollections();
    return result.success;
}
function showCollection(id) {
    ++collectionView;
    selectedCollectionId = id;
    renderCollections();
    document.querySelector('.notebook-content').scrollTop = 0;
    enterPaneContent(document.getElementById('notebook-sidebar'), !id);
    document.getElementById('notebook-back').focus({ preventScroll: true });
}
// Category ids stay stored as-is; only the label shown is translated.
function collectionCategoryLabel(category) {
    return CortanaCollections.categoryLabel(category) ?? CortanaCollections.categories[category];
}
function itemReminders(reminders, collection, item) {
    return reminders.filter(r => r.collectionItem?.collectionId === collection.id && r.collectionItem.itemId === item.id);
}

function editItemReminder(collection, item, reminder, time, recurrence) {
    closeNotebook({ immediate: true });
    showReminderUI({
        collectionItem: { collectionId: collection.id, itemId: item.id },
        id: reminder?.id,
        initialText: reminder?.text || item.title,
        initialTime: time || (reminder ? formatDateTimeForInput(new Date(reminder.time)) : ''),
        initialSound: reminder?.sound, initialRecurrence: recurrence || reminder?.recurrence,
    });
}

async function requestItemReminder(title, name, time, recurrence) {
    const generation = assistantRequestGeneration;
    const collection = CortanaCollections.find(notebookData, name);
    const matches = collection?.items.filter(item => item.title.toLowerCase() === title.toLowerCase());
    if (matches?.length !== 1) {
        displayAndSpeak(localize('Open Collections and choose the item you want me to remind you about.'), onActionFinished);
        return;
    }
    const reminders = await ipcRenderer.invoke('get-reminders').catch(() => null);
    if (generation !== assistantRequestGeneration) return;
    if (!reminders) return displayAndSpeak(localize('Reminders could not be loaded. Try opening this page again.'), onActionFinished);
    const linked = itemReminders(reminders, collection, matches[0]);
    if (linked.length > 1) return showReminders();
    editItemReminder(collection, matches[0], linked[0], time, recurrence);
}

function renderItemReminders(host, collection, item, reminders) {
    host.replaceChildren();
    const linked = itemReminders(reminders, collection, item);
    const button = (caption, click) => {
        const element = document.createElement('button');
        element.type = 'button'; element.textContent = caption;
        element.setAttribute('aria-label', caption + ' – ' + item.title);
        element.onclick = click;
        host.append(element);
        return element;
    };
    if (!linked.length) button(localize('Add reminder'), () => editItemReminder(collection, item));
    for (const reminder of linked) {
        const when = document.createElement('div');
        when.textContent = new Date(reminder.time).toLocaleString(CortanaI18n.locale(), formatDateTimeOptions());
        host.append(when);
        button(localize('Edit reminder'), () => editItemReminder(collection, item, reminder));
        const status = document.createElement('div'); status.setAttribute('role', 'status');
        const remove = button(localize('Remove reminder'), async () => {
            if (await deleteReminder(reminder.id, remove, status) && host.isConnected) {
                renderItemReminders(host, collection, item, linked.filter(r => r !== reminder));
                host.querySelector('button').focus();
            }
        });
        host.append(status);
    }
}

function renderCollections() {
    const collections = notebookData.collections || [];
    const current = collections.find(collection => collection.id === selectedCollectionId);
    selectedCollectionId = current?.id || null;
    document.getElementById('collection-overview').hidden = !!current;
    document.getElementById('collection-detail').hidden = !current;
    if (notebookPage === 'collections') {
        refreshVisualActivity();
        if (!current && collectionAnim && !collectionAnim.state) {
            collectionAnim.goToState(AnimationState.IDLE).catch(error => console.warn('Collections orb could not be loaded:', error.message));
        }
        document.getElementById('notebook-back').setAttribute('aria-label', current ? localize('Back to Collections') : localize('Back to Notebook'));
    }
    const secondary = text => { const detail = document.createElement('span'); detail.className = 'notebook-secondary'; detail.textContent = text; return detail; };
    if (!current) {
        const cards = document.getElementById('collection-cards');
        cards.replaceChildren();
        const starters = document.getElementById('collection-starters');
        starters.replaceChildren();
        document.getElementById('collections-title').textContent = collections.length ? localize('Your collections') : localize("Let's get started on your collections");
        const cover = category => {
            const band = document.createElement('span');
            band.className = 'collection-cover ' + category;
            band.setAttribute('aria-hidden', 'true');
            return band;
        };
        for (const category of CortanaCollections.starters) {
            const label = collectionCategoryLabel(category);
            if (collections.some(entry => entry.category === category) || CortanaCollections.find(notebookData, label)) continue;
            const starter = document.createElement('button');
            starter.type = 'button'; starter.className = 'collection-starter';
            starter.append(cover(category), document.createTextNode(label), secondary(localize('+ Create')));
            starter.onclick = () => {
                const input = document.getElementById('collection-name');
                input.value = label; input.focus(); input.select();
            };
            starters.append(starter);
        }
        for (const collection of collections) {
            const card = document.createElement('button'); card.type = 'button'; card.className = 'collection-card';
            card.append(cover(collection.category));
            const name = document.createElement('span'); name.textContent = collection.name;
            card.append(name, secondary(plural('{category} · {count} item', '{category} · {count} items', collection.items.length, { category: collectionCategoryLabel(collection.category) })));
            card.onclick = () => showCollection(collection.id);
            cards.append(card);
        }
        return;
    }
    document.getElementById('collection-heading').textContent = current.name;
    document.getElementById('collection-category').value = current.category;
    const list = document.getElementById('collection-items');
    list.replaceChildren();
    const upcoming = current.items.length && ipcRenderer.invoke('get-reminders').catch(() => null);
    if (!current.items.length) { const empty = document.createElement('p'); empty.className = 'notebook-secondary'; empty.textContent = localize('Nothing saved here yet.'); list.append(empty); }
    for (const item of current.items) {
        const row = document.createElement('div'); row.className = 'todo-item';
        const body = document.createElement('div'); body.className = 'collection-item-body';
        const title = document.createElement(item.url ? 'button' : 'span'); title.textContent = item.title;
        if (item.url) {
            title.type = 'button'; title.className = 'collection-link'; title.title = item.url;
            title.setAttribute('aria-label', localize('Open {title} in your browser', { title: item.title }));
            title.onclick = () => ipcRenderer.send('open-external-link', item.url);
        } else title.className = 'selectable-text';
        body.append(title);
        // The site name is shown unless the title already is the address.
        const details = [item.url && item.url !== CortanaCollections.link(item.title) && new URL(item.url).hostname, item.note].filter(Boolean);
        if (details.length) {
            const detail = secondary(details.join(' · '));
            detail.classList.add('selectable-text');
            body.append(detail);
        }
        const remove = document.createElement('button'); remove.className = 'notebook-delete notebook-icon-button'; remove.textContent = '\uE74D'; remove.title = localize('Delete {name}', { name: item.title }); remove.setAttribute('aria-label', remove.title);
        remove.onclick = () => editCollection(collection => {
            collection.items = collection.items.filter(saved => saved.id !== item.id);
            return { success: true, changed: true };
        });
        const controls = document.createElement('div'); controls.className = 'item-reminders';
        body.append(controls);
        upcoming.then(reminders => {
            if (!controls.isConnected) return;
            if (reminders) renderItemReminders(controls, current, item, reminders);
            else controls.textContent = localize('Reminders could not be loaded. Try opening this page again.');
        });
        row.append(body, remove); list.append(row);
    }
}
async function renderNotebookReminders() {
    const list = document.getElementById('notebook-reminder-list');
    try {
        const [reminders, googleData] = await Promise.all([
            ipcRenderer.invoke('get-reminders'),
            ipcRenderer.invoke('get-calendar-events', { days: 14, refresh: true }).catch(() => ({ connected: false, events: [], dueTasks: [] })),
        ]);
        list.replaceChildren();
        if (!reminders.length) { const text = document.createElement('p'); text.textContent = localize('No upcoming reminders.'); list.appendChild(text); }
        for (const reminder of reminders.sort((a, b) => Date.parse(a.time) - Date.parse(b.time))) {
            const row = document.createElement('div'); row.className = 'notebook-reminder';
            const text = document.createElement('span');
            text.textContent = reminderDisplayText(reminder.text);
            const time = document.createElement('time');
            time.dateTime = reminder.time;
            time.textContent = reminderSchedule(reminder);
            text.append(time);
            const edit = document.createElement('button'); edit.className = 'notebook-delete'; edit.textContent = localize('Edit');
            edit.onclick = () => { closeNotebook(); showReminderUI({ id: reminder.id, initialText: reminder.text, initialTime: formatDateTimeForInput(new Date(reminder.time)), initialSound: reminder.sound, initialRecurrence: reminder.recurrence }); };
            const remove = document.createElement('button'); remove.className = 'notebook-delete'; remove.textContent = localize('Delete');
            remove.setAttribute('aria-label', localize('Delete {name}', { name: reminderDisplayText(reminder.text) }));
            remove.onclick = async () => {
                const status = document.getElementById('notebook-reminder-error');
                if (!await deleteReminder(reminder.id, remove, status)) return;
                await renderNotebookReminders();
                if (notebookPage === 'reminders' && document.getElementById('notebook-sidebar').classList.contains('visible'))
                    document.getElementById('notebook-add-reminder').focus();
            };
            row.append(text, edit, remove); list.appendChild(row);
        }
        const calEvents = Array.isArray(googleData?.events) ? googleData.events : [];
        const dueTasks = Array.isArray(googleData?.dueTasks) ? googleData.dueTasks : [];
        if (googleData?.connected || calEvents.length || dueTasks.length) {
            const section = document.createElement('div');
            section.className = 'notebook-google-reminders';
            const heading = document.createElement('h2');
            heading.textContent = localize('From your Google account');
            section.append(heading);
            if (!calEvents.length && !dueTasks.length) {
                const empty = document.createElement('p');
                empty.className = 'notebook-secondary';
                empty.textContent = localize('No upcoming Google Calendar events in the next 14 days.');
                section.append(empty);
            } else {
                for (const ev of calEvents.slice(0, 12)) {
                    const row = document.createElement('div');
                    row.className = 'notebook-reminder';
                    const text = document.createElement('span');
                    text.textContent = ev.title;
                    const time = document.createElement('time');
                    time.dateTime = ev.start;
                    const d = new Date(ev.start);
                    const dayStr = d.toLocaleDateString(CortanaI18n.locale(), { weekday: 'short', month: 'short', day: 'numeric' });
                    time.textContent = ev.allDay ? `${dayStr} · ${localize('All day')}` : `${dayStr} · ${d.toLocaleTimeString(CortanaI18n.locale(), formatTimeOptions())}`;
                    text.append(time);
                    const remove = document.createElement('button');
                    remove.type = 'button';
                    remove.className = 'notebook-delete';
                    remove.textContent = localize('Delete');
                    remove.setAttribute('aria-label', localize('Delete {name}', { name: ev.title }));
                    remove.onclick = async () => {
                        const status = document.getElementById('notebook-reminder-error');
                        const confirmed = await showConfirmAlert({
                            title: localize('Remove calendar event?'),
                            message: localize('Remove "{title}" from your Google Calendar?', { title: ev.title }),
                            confirmLabel: localize('Remove'),
                            danger: true,
                        });
                        if (!confirmed) return;
                        remove.disabled = true;
                        status.hidden = true;
                        try {
                            const res = await ipcRenderer.invoke('delete-calendar-event', { eventId: ev.id });
                            if (!res?.success) {
                                status.textContent = res?.error || localize('Could not remove that event from Google Calendar.');
                                status.hidden = false;
                                remove.disabled = false;
                                return;
                            }
                            await renderNotebookReminders();
                        } catch (_) {
                            status.textContent = localize('Could not remove that event from Google Calendar.');
                            status.hidden = false;
                            remove.disabled = false;
                        }
                    };
                    row.append(text, remove);
                    section.append(row);
                }
                for (const task of dueTasks.slice(0, 8)) {
                    const row = document.createElement('div');
                    row.className = 'notebook-reminder';
                    const text = document.createElement('span');
                    text.textContent = task.title;
                    const time = document.createElement('time');
                    time.dateTime = task.due;
                    time.textContent = `${task.listName || localize('Tasks')} · ${new Date(task.due).toLocaleDateString(CortanaI18n.locale(), { month: 'short', day: 'numeric' })}`;
                    text.append(time);
                    row.append(text);
                    section.append(row);
                }
            }
            list.appendChild(section);
        }
    } catch (_) { list.textContent = localize('Reminders could not be loaded. Try opening this page again.'); }
}
function openNotebook(page = 'overview') {
    if (firstRun?.saving) return;
    if (isViewingAboutMe() && page !== 'about' && hasUnsavedAccountChanges()) {
        showUnsavedChangesAlert(() => openNotebook(page));
        return;
    }
    firstRun?.suspend();
    ++assistantRequestGeneration; searchResultsActive = false;
    _stopSpeechFromOutside?.();
    cancelSpeechOutput();
    resetSearchInput();
    closeSettings(true, { switching: true });
    notebookPreviousFocus = document.activeElement;
    const sidebar = document.getElementById('notebook-sidebar');
    const alreadyOpen = sidebar.classList.contains('visible');
    document.getElementById('notebook-btn').setAttribute('aria-expanded', 'true');
    selectNotebookPage(page, true, alreadyOpen);
    if (!alreadyOpen) showPane(sidebar);
    // The Notebook only covers the results pane, so keep its links out of the Tab order.
    animationContainer.inert = reminderContainer.inert = true;
    ipcRenderer.send('set-settings-visibility', true);
    searchBar.disabled = true;
    refreshVisualActivity();
    renderTodos();
    document.getElementById('notebook-back').focus({ preventScroll: true });
    clearTimeout(blurCleanupTimer);
}
function closeNotebook({ immediate = false, switching = false } = {}) {
    resolvePendingConfirm(false);
    ++collectionView;
    const sidebar = document.getElementById('notebook-sidebar');
    if (!sidebar || !sidebar.classList.contains('visible')) {
        if (sidebar && immediate) hidePane(sidebar, true);
        return;
    }
    hidePane(sidebar, immediate);
    animationContainer.inert = reminderContainer.inert = false;
    document.getElementById('notebook-btn').setAttribute('aria-expanded', 'false');
    if (!switching) {
        setNavigationPage('home');
        ipcRenderer.send('set-settings-visibility', false);
        searchBar.disabled = false;
        searchBar.placeholder = localize('Type here to search');
        // Opening the Notebook abandons any response, so Cortana must not stay raised.
        if (notebookPage === 'day' || animationContainer.className !== 'idle') setStateIdle();
        else {
            const greeting = resultsDisplay.querySelector('.idle-greeting');
            if (greeting) renderHomeGreeting(greeting);
        }
        (notebookPreviousFocus && notebookPreviousFocus.isConnected && notebookPreviousFocus !== document.body && !notebookPreviousFocus.closest('[inert]') ? notebookPreviousFocus : document.getElementById('notebook-btn')).focus({ preventScroll: true });
    }
    refreshVisualActivity();
    if (!switching && firstRunNeeded) void openFirstRun({ resume: true });
}
let accountsStatus = {
    encryptionAvailable: true,
    primary: typeof initialPresentation !== 'undefined' && initialPresentation?.accountFirstName
        ? { firstName: initialPresentation.accountFirstName, displayName: initialPresentation.accountFirstName, avatarDataUrl: '' }
        : null,
    providers: {},
};
const ACCOUNT_FEATURE_KEYS = ['calendar', 'tasks', 'autoSync', 'cloudBackup', 'collectionsBackup'];
const pendingAccountFeatures = {
    google: { calendar: true, tasks: true, autoSync: true, cloudBackup: false, collectionsBackup: false },
};
let draftAccountFeatures = null;
let pendingUnsavedNavigation = null;
let connectingAccountProvider = null;
let busyAccountAction = null;
let accountConnectAttempt = 0;
let autoGoogleSyncTimer = null;
let googleSyncInFlight = null;
let pendingCollectionsBackupStatus = false;
let lastSeenAccountBackupAt = null;

function isViewingAboutMe() {
    const sidebar = document.getElementById('notebook-sidebar');
    return Boolean(sidebar?.classList.contains('visible') && notebookPage === 'about');
}

function hasUnsavedAccountChanges() {
    const google = accountsStatus?.providers?.google;
    if (!google?.connected || !draftAccountFeatures) return false;
    return ACCOUNT_FEATURE_KEYS.some(key => Boolean(draftAccountFeatures[key]) !== Boolean(google.features?.[key]));
}

let pendingConfirmResolve = null;
let pendingConfirmFocus = null;

function resolvePendingConfirm(accepted = false, immediate = false) {
    const resolve = pendingConfirmResolve;
    if (!resolve) return;
    pendingConfirmResolve = null;
    const focusTarget = pendingConfirmFocus;
    pendingConfirmFocus = null;
    const alertEl = document.getElementById('confirm-alert');
    if (alertEl) void hideAlertPanel(alertEl, immediate);
    if (focusTarget && focusTarget.isConnected && !focusTarget.closest('[inert]')) {
        focusTarget.focus({ preventScroll: true });
    }
    resolve(Boolean(accepted));
}

function showConfirmAlert({ title, message, confirmLabel, danger = false }) {
    resolvePendingConfirm(false, true);
    const alertEl = document.getElementById('confirm-alert');
    if (!alertEl) return Promise.resolve(false);
    document.getElementById('confirm-alert-title').textContent = title;
    document.getElementById('confirm-alert-label').textContent = message;
    const okBtn = document.getElementById('confirm-ok-btn');
    const cancelBtn = document.getElementById('confirm-cancel-btn');
    okBtn.textContent = confirmLabel || localize('OK');
    okBtn.classList.toggle('danger', Boolean(danger));
    pendingConfirmFocus = document.activeElement;
    showAlertPanel(alertEl);
    cancelBtn.focus({ preventScroll: true });
    return new Promise(resolve => {
        pendingConfirmResolve = resolve;
    });
}

function hideUnsavedChangesAlert(immediate = false) {
    pendingUnsavedNavigation = null;
    const alertEl = document.getElementById('unsaved-alert');
    if (alertEl) void hideAlertPanel(alertEl, immediate);
}

function showUnsavedChangesAlert(onProceed) {
    pendingUnsavedNavigation = typeof onProceed === 'function' ? onProceed : null;
    const alertEl = document.getElementById('unsaved-alert');
    if (!alertEl) {
        if (pendingUnsavedNavigation) pendingUnsavedNavigation();
        return;
    }
    showAlertPanel(alertEl);
    document.getElementById('unsaved-save-btn')?.focus({ preventScroll: true });
}

function guardUnsavedAccountChanges(proceed) {
    if (!isViewingAboutMe() || !hasUnsavedAccountChanges()) {
        if (typeof proceed === 'function') proceed();
        return true;
    }
    showUnsavedChangesAlert(proceed);
    return false;
}

function cancelPendingAccountConnect() {
    accountConnectAttempt++;
    connectingAccountProvider = null;
    busyAccountAction = null;
    draftAccountFeatures = null;
    hideUnsavedChangesAlert();
    void ipcRenderer.invoke('cancel-account-connect').catch(() => {});
    setAboutAccountsStatus(localize('Sign-in cancelled.'));
    renderAboutAccounts();
}

async function saveAccountFeatureChanges({ onInstantSave = null } = {}) {
    const info = accountsStatus?.providers?.google;
    if (!info?.connected || !hasUnsavedAccountChanges()) {
        draftAccountFeatures = null;
        hideUnsavedChangesAlert();
        renderAboutAccounts();
        if (typeof onInstantSave === 'function') onInstantSave();
        return;
    }
    const nextFeatures = { ...info.features, ...draftAccountFeatures };
    hideUnsavedChangesAlert();
    busyAccountAction = 'google';
    renderAboutAccounts();
    const res = await ipcRenderer.invoke('update-account-features', { provider: 'google', features: nextFeatures }).catch(() => ({ success: false, error: localize('Could not update sync options.') }));
    busyAccountAction = null;
    if (res.success && res.status) {
        draftAccountFeatures = null;
        accountsStatus = res.status;
        if (res.notebook) {
            notebookData = res.notebook;
            renderCollections();
        }
        updateAccountChrome(accountsStatus);
        setAboutAccountsStatus(localize('Saved sync options.'));
        renderAboutAccounts();
        if (typeof onInstantSave === 'function') onInstantSave();
        return;
    }
    if (res.needsReauth) {
        pendingAccountFeatures.google = nextFeatures;
        setAboutAccountsStatus(localize('Saving these options needs additional permission. Finish approving it in your browser.'), false);
        const attemptId = ++accountConnectAttempt;
        busyAccountAction = 'google';
        connectingAccountProvider = 'google';
        renderAboutAccounts();
        const reauth = await ipcRenderer.invoke('connect-account', { provider: 'google', features: nextFeatures }).catch(() => ({ success: false, error: localize('Sign-in was not completed.') }));
        if (attemptId !== accountConnectAttempt) return;
        connectingAccountProvider = null;
        busyAccountAction = null;
        draftAccountFeatures = null;
        if (reauth.success && reauth.status) {
            accountsStatus = reauth.status;
            if (reauth.notebook) {
                notebookData = reauth.notebook;
                renderCollections();
            }
            updateAccountChrome(accountsStatus);
            setAboutAccountsStatus(localize('Account permissions updated.'));
        } else {
            setAboutAccountsStatus(reauth.error || localize('Sign-in was not completed.'), true);
        }
        if (!isViewingAboutMe()) openNotebook('about');
        renderAboutAccounts();
        return;
    }
    setAboutAccountsStatus(res.error || localize('Could not update sync options.'), true);
    renderAboutAccounts();
}

function scheduleAutoGoogleTasksSync() {
    const google = accountsStatus?.providers?.google;
    if (!google?.connected || !google.features?.tasks || !google.features?.autoSync) return;
    clearTimeout(autoGoogleSyncTimer);
    autoGoogleSyncTimer = setTimeout(() => {
        void refreshGoogleTasksInBackground();
    }, 400);
}

async function refreshGoogleTasksInBackground(forceManual = false) {
    const google = accountsStatus?.providers?.google;
    if (!google?.connected || !google.features?.tasks) return;
    if (!forceManual && !google.features?.autoSync) return;
    if (googleSyncInFlight) return googleSyncInFlight;
    googleSyncInFlight = (async () => {
        try {
            const res = await ipcRenderer.invoke('sync-accounts', { provider: 'google' });
            if (res?.notebook) {
                notebookData = res.notebook;
                renderTodos();
            }
            if (res?.status) {
                accountsStatus = res.status;
                updateAccountChrome(accountsStatus);
                if (notebookPage === 'about' && !hasUnsavedAccountChanges() && !document.activeElement?.closest?.('#about-accounts-list')) {
                    renderAboutAccounts();
                }
            }
            if (notebookPage === 'todos') {
                const statusEl = document.getElementById('notebook-save-status');
                if (statusEl && statusEl.textContent === localize('Saved · Syncing with Google Tasks')) {
                    statusEl.textContent = res?.success ? localize('Synced with Google Tasks') : localize('Saved on this computer');
                }
            }
        } catch (_) {
            if (notebookPage === 'todos') {
                const statusEl = document.getElementById('notebook-save-status');
                if (statusEl && statusEl.textContent === localize('Saved · Syncing with Google Tasks')) {
                    statusEl.textContent = localize('Saved on this computer');
                }
            }
        }
        finally {
            googleSyncInFlight = null;
        }
    })();
    return googleSyncInFlight;
}

function safeAccountAvatar(url) {
    return typeof url === 'string' && /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(url) ? url : '';
}

function accountInitial(profile) {
    const source = (profile?.firstName || profile?.displayName || profile?.email || '?').trim();
    return source.charAt(0).toUpperCase() || '?';
}

function updateAccountChrome(status = accountsStatus) {
    const primary = status?.primary || null;
    const navBtn = document.getElementById('navigation-about');
    const icon = document.getElementById('navigation-about-icon');
    const wrap = document.getElementById('navigation-about-avatar-wrap');
    const img = document.getElementById('navigation-about-avatar');
    const initials = document.getElementById('navigation-about-initials');
    const label = document.getElementById('navigation-about-label');
    if (!navBtn || !icon || !wrap || !img || !initials || !label) return;

    if (primary && (primary.firstName || primary.displayName)) {
        const displayFirst = primary.firstName || primary.displayName;
        const avatarSrc = safeAccountAvatar(primary.avatarDataUrl);
        icon.hidden = true;
        wrap.hidden = false;
        if (avatarSrc) {
            img.src = avatarSrc;
            img.hidden = false;
            initials.hidden = true;
        } else {
            img.hidden = true;
            img.removeAttribute('src');
            initials.textContent = accountInitial(primary);
            initials.hidden = false;
        }
        label.textContent = displayFirst;
        navBtn.setAttribute('aria-label', localize('{name} — About me', { name: displayFirst }));
        navBtn.title = displayFirst;
    } else {
        icon.hidden = false;
        wrap.hidden = true;
        img.hidden = true;
        img.removeAttribute('src');
        initials.hidden = true;
        label.textContent = localize('About me');
        navBtn.setAttribute('aria-label', localize('About me'));
        navBtn.removeAttribute('title');
    }

    const profileNameEl = document.getElementById('notebook-profile-name');
    if (profileNameEl) {
        profileNameEl.textContent = notebookData.profile?.name?.trim() || primary?.firstName || localize('About me');
    }

    const google = status?.providers?.google;
    const tasksSynced = Boolean(google?.connected && google.features?.tasks);
    const collectionsBackedUp = Boolean(google?.connected && google.features?.collectionsBackup);
    const todoNote = document.getElementById('todo-storage-note');
    if (todoNote) {
        todoNote.textContent = tasksSynced
            ? localize('Try “add milk to my shopping list”. Your lists sync with Google Tasks.')
            : localize('Try “add milk to my shopping list”. Your lists stay on this computer.');
    }
    const collectionNote = document.getElementById('collection-storage-note');
    if (collectionNote) {
        collectionNote.textContent = collectionsBackedUp
            ? localize('Try “create a recipes collection”, then “save banana bread to my recipes collection”. Your collections back up to your Google Drive app folder.')
            : localize('Try “create a recipes collection”, then “save banana bread to my recipes collection”. Your collections stay on this computer.');
    }
}

function setAboutAccountsStatus(message = '', isError = false) {
    const el = document.getElementById('about-accounts-status');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('error', Boolean(isError && message));
}

function updateAboutAccountActionState(info) {
    const isBusyProvider = busyAccountAction === 'google';
    const hasUnsaved = hasUnsavedAccountChanges();
    const saveBtn = document.getElementById('about-google-save-btn');
    if (saveBtn) {
        saveBtn.classList.toggle('primary', hasUnsaved);
        saveBtn.textContent = isBusyProvider && hasUnsaved ? localize('Saving...') : localize('Save');
        saveBtn.disabled = isBusyProvider || !hasUnsaved;
    }
    const syncBtn = document.getElementById('about-google-sync-btn');
    if (syncBtn) {
        syncBtn.classList.toggle('primary', !hasUnsaved);
    }
    setAboutAccountsStatus(hasUnsaved ? localize('Select Save to apply your changes.') : '');
}

function renderAboutAccounts() {
    const section = document.getElementById('about-accounts-section');
    const list = document.getElementById('about-accounts-list');
    const noteEl = document.getElementById('about-accounts-note');
    const exclusionNote = document.getElementById('about-backup-exclusion-note');
    if (!list) return;
    list.replaceChildren();

    const info = accountsStatus?.providers?.google || {
        provider: 'google',
        configured: false,
        connected: false,
        features: pendingAccountFeatures.google,
    };
    const visible = Boolean(info.configured || info.connected);
    if (section) section.hidden = !visible;
    if (!visible) return;

    if (noteEl) noteEl.hidden = Boolean(info.connected);

    const isConnecting = connectingAccountProvider === 'google';
    const isBusyProvider = busyAccountAction === 'google';
    const committedFeatures = info.connected ? info.features : pendingAccountFeatures.google;
    const activeFeatures = info.connected ? (draftAccountFeatures || info.features) : pendingAccountFeatures.google;
    const hasUnsaved = hasUnsavedAccountChanges();
    const anyBackupEnabled = Boolean(committedFeatures?.cloudBackup || committedFeatures?.collectionsBackup);
    if (exclusionNote) exclusionNote.hidden = !Boolean(info.connected && committedFeatures?.cloudBackup);

    const card = document.createElement('div');
    card.className = 'about-account-card';
    card.dataset.provider = 'google';

    if (info.connected) {
        const header = document.createElement('div');
        header.className = 'about-account-header';
        const avatarSrc = safeAccountAvatar(info.avatarDataUrl);
        if (avatarSrc) {
            const img = document.createElement('img');
            img.className = 'about-account-avatar';
            img.alt = '';
            img.src = avatarSrc;
            header.append(img);
        } else {
            const badge = document.createElement('span');
            badge.className = 'about-account-initials';
            badge.setAttribute('aria-hidden', 'true');
            badge.textContent = accountInitial(info);
            header.append(badge);
        }
        const identity = document.createElement('div');
        identity.className = 'about-account-identity';
        const title = document.createElement('p');
        title.className = 'about-account-title';
        title.textContent = info.displayName || localize('Google account');
        const sub = document.createElement('p');
        sub.className = 'about-account-sub';
        sub.textContent = info.email || '';
        identity.append(title, sub);
        header.append(identity);
        card.append(header);
    }

    const optionsWrap = document.createElement('div');
    optionsWrap.className = 'about-account-options';
    const optionDefs = [
        ['calendar', localize('Sync calendar events')],
        ['tasks', localize('Sync lists and tasks')],
        ['autoSync', localize('Auto-sync in the background')],
        ['cloudBackup', localize('Back up settings to Google Drive')],
        ['collectionsBackup', localize('Back up collections to Google Drive')],
    ];

    for (const [featureKey, optionLabel] of optionDefs) {
        const row = document.createElement('div');
        row.className = 'about-account-toggle-row';
        const inputId = `about-google-${featureKey}`;
        const labelText = document.createElement('label');
        labelText.className = 'about-account-toggle-label';
        labelText.setAttribute('for', inputId);
        labelText.textContent = optionLabel;

        const switchLabel = document.createElement('label');
        switchLabel.className = 'toggle-switch';
        switchLabel.dataset.on = localize('On');
        switchLabel.dataset.off = localize('Off');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.id = inputId;
        checkbox.setAttribute('role', 'switch');
        checkbox.checked = Boolean(activeFeatures?.[featureKey]);
        checkbox.disabled = isConnecting || isBusyProvider;
        const slider = document.createElement('span');
        slider.className = 'slider';
        switchLabel.append(checkbox, slider);

        checkbox.onchange = () => {
            if (!info.connected) {
                pendingAccountFeatures.google = { ...pendingAccountFeatures.google, [featureKey]: checkbox.checked };
                return;
            }
            const nextDraft = { ...(draftAccountFeatures || info.features), [featureKey]: checkbox.checked };
            const dirty = ACCOUNT_FEATURE_KEYS.some(key => Boolean(nextDraft[key]) !== Boolean(info.features?.[key]));
            draftAccountFeatures = dirty ? nextDraft : null;
            if (!dirty) hideUnsavedChangesAlert();
            updateAboutAccountActionState(info);
        };
        row.append(labelText, switchLabel);
        optionsWrap.append(row);
    }
    card.append(optionsWrap);

    const actions = document.createElement('div');
    actions.className = 'about-account-actions';
    if (!info.connected) {
        const signInBtn = document.createElement('button');
        signInBtn.type = 'button';
        signInBtn.className = 'primary';
        signInBtn.textContent = isConnecting ? localize('Waiting for browser…') : localize('Sign in with Google');
        signInBtn.disabled = isConnecting || Boolean(connectingAccountProvider) || !info.configured || !accountsStatus.encryptionAvailable;
        signInBtn.onclick = async () => {
            const attemptId = ++accountConnectAttempt;
            connectingAccountProvider = 'google';
            setAboutAccountsStatus(localize('Finish signing in using your browser, then return to Cortana.'));
            renderAboutAccounts();
            const res = await ipcRenderer.invoke('connect-account', {
                provider: 'google',
                features: { ...pendingAccountFeatures.google },
            }).catch(() => ({ success: false, error: localize('Sign-in could not be completed.') }));
            if (attemptId !== accountConnectAttempt) return;
            connectingAccountProvider = null;
            if (res.success && res.status) {
                draftAccountFeatures = null;
                accountsStatus = res.status;
                if (res.notebook) {
                    notebookData = res.notebook;
                    renderCollections();
                }
                updateAccountChrome(accountsStatus);
                setAboutAccountsStatus(localize('Connected your Google account.'));
                if (!isViewingAboutMe()) openNotebook('about');
                if (res.status.providers?.google?.features?.calendar || res.status.providers?.google?.features?.tasks) {
                    const synced = await ipcRenderer.invoke('sync-accounts', { provider: 'google' }).catch(() => null);
                    if (synced?.notebook) {
                        notebookData = synced.notebook;
                        renderTodos();
                        renderCollections();
                    }
                    if (synced?.status) {
                        accountsStatus = synced.status;
                        updateAccountChrome(accountsStatus);
                    }
                }
            } else {
                setAboutAccountsStatus(res.error || localize('Sign-in could not be completed.'), true);
            }
            renderAboutAccounts();
        };
        actions.append(signInBtn);

        if (isConnecting) {
            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.textContent = localize('Cancel');
            cancelBtn.onclick = () => cancelPendingAccountConnect();
            actions.append(cancelBtn);
        }
    } else if (isConnecting) {
        const waitingBtn = document.createElement('button');
        waitingBtn.type = 'button';
        waitingBtn.className = 'primary';
        waitingBtn.textContent = localize('Waiting for browser…');
        waitingBtn.disabled = true;
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.textContent = localize('Cancel');
        cancelBtn.onclick = () => cancelPendingAccountConnect();
        actions.append(waitingBtn, cancelBtn);
    } else {
        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.id = 'about-google-save-btn';
        if (hasUnsaved) saveBtn.className = 'primary';
        saveBtn.textContent = isBusyProvider && hasUnsaved ? localize('Saving...') : localize('Save');
        saveBtn.disabled = isBusyProvider || !hasUnsaved;
        saveBtn.onclick = () => { void saveAccountFeatureChanges(); };
        actions.append(saveBtn);

        if (info.features?.calendar || info.features?.tasks) {
            const syncBtn = document.createElement('button');
            syncBtn.type = 'button';
            syncBtn.id = 'about-google-sync-btn';
            if (!hasUnsaved) syncBtn.className = 'primary';
            syncBtn.textContent = isBusyProvider && !hasUnsaved ? localize('Working…') : localize('Sync now');
            syncBtn.disabled = isBusyProvider;
            syncBtn.onclick = async () => {
                busyAccountAction = 'google';
                setAboutAccountsStatus(localize('Syncing…'));
                renderAboutAccounts();
                const res = await ipcRenderer.invoke('sync-accounts', { provider: 'google' }).catch(() => ({ success: false, error: localize('Sync failed. Try again.') }));
                busyAccountAction = null;
                if (res.notebook) {
                    notebookData = res.notebook;
                    renderTodos();
                    renderCollections();
                }
                if (res.status) {
                    accountsStatus = res.status;
                    updateAccountChrome(accountsStatus);
                }
                setAboutAccountsStatus(res.success ? localize('Sync complete.') : (res.error || localize('Sync failed. Try again.')), !res.success);
                renderAboutAccounts();
            };
            actions.append(syncBtn);
        }

        if (anyBackupEnabled) {
            const backupBtn = document.createElement('button');
            backupBtn.type = 'button';
            backupBtn.textContent = localize('Back up now');
            backupBtn.disabled = isBusyProvider;
            backupBtn.onclick = async () => {
                busyAccountAction = 'google';
                setAboutAccountsStatus(localize('Backing up…'));
                renderAboutAccounts();
                const res = await ipcRenderer.invoke('backup-settings-cloud', { provider: 'google' }).catch(() => ({ success: false, error: localize('Could not complete backup.') }));
                busyAccountAction = null;
                if (res.status) accountsStatus = res.status;
                setAboutAccountsStatus(res.success ? localize('Backup saved to Google Drive.') : (res.error || localize('Could not complete backup.')), !res.success);
                renderAboutAccounts();
            };
            const restoreBtn = document.createElement('button');
            restoreBtn.type = 'button';
            restoreBtn.textContent = localize('Restore backup');
            restoreBtn.disabled = isBusyProvider;
            restoreBtn.onclick = async () => {
                const confirmed = await showConfirmAlert({
                    title: localize('Restore backup?'),
                    message: localize('Restore your saved backup from Google Drive? API keys and custom actions will not be overwritten.'),
                    confirmLabel: localize('Restore'),
                });
                if (!confirmed) return;
                busyAccountAction = 'google';
                setAboutAccountsStatus(localize('Restoring backup…'));
                renderAboutAccounts();
                const res = await ipcRenderer.invoke('restore-settings-cloud', { provider: 'google' }).catch(() => ({ success: false, error: localize('Could not restore backup.') }));
                busyAccountAction = null;
                if (res.success) {
                    if (res.notebook) {
                        notebookData = res.notebook;
                        document.getElementById('notebook-name').value = notebookData.profile?.name || '';
                        const weatherInput = document.getElementById('weather-city-input');
                        if (weatherInput) weatherInput.value = notebookData.profile?.weatherCity || '';
                        renderCollections();
                    }
                    if (res.settings && res.restoredSettings) {
                        applyRestoredSettings(res.settings);
                    }
                    updateAccountChrome(accountsStatus);
                    setAboutAccountsStatus(localize('Backup restored from Google Drive.'));
                } else {
                    setAboutAccountsStatus(res.error || localize('Could not restore backup.'), true);
                }
                renderAboutAccounts();
            };
            actions.append(backupBtn, restoreBtn);
        }

        const disconnectBtn = document.createElement('button');
        disconnectBtn.type = 'button';
        disconnectBtn.textContent = localize('Disconnect');
        disconnectBtn.disabled = isBusyProvider;
        disconnectBtn.onclick = async () => {
            const confirmed = await showConfirmAlert({
                title: localize('Disconnect Google account?'),
                message: localize('Cortana will stop syncing with Google. Your local Notebook data stays on this computer.'),
                confirmLabel: localize('Disconnect'),
                danger: true,
            });
            if (!confirmed) return;
            busyAccountAction = 'google';
            draftAccountFeatures = null;
            hideUnsavedChangesAlert();
            renderAboutAccounts();
            const res = await ipcRenderer.invoke('disconnect-account', { provider: 'google' }).catch(() => ({ success: false, error: localize('Could not disconnect account.') }));
            busyAccountAction = null;
            if (res.success && res.status) {
                pendingAccountFeatures.google = { calendar: true, tasks: true, autoSync: true, cloudBackup: false, collectionsBackup: false };
                accountsStatus = res.status;
                updateAccountChrome(accountsStatus);
                setAboutAccountsStatus(localize('Account disconnected. Your local Notebook data stays on this computer.'));
            } else {
                setAboutAccountsStatus(res.error || localize('Could not disconnect account.'), true);
            }
            renderAboutAccounts();
        };
        actions.append(disconnectBtn);
    }
    card.append(actions);

    const metaLines = [];
    if (!info.connected && !accountsStatus.encryptionAvailable) {
        metaLines.push(localize('Secure OS credential storage is unavailable on this computer.'));
    }
    if (info.connected && info.lastSyncAt && (info.features?.calendar || info.features?.tasks)) {
        metaLines.push(localize('Last synced: {time}', { time: new Date(info.lastSyncAt).toLocaleString(CortanaI18n.locale(), formatDateTimeOptions()) }));
    }
    if (info.connected && info.lastBackupAt && anyBackupEnabled) {
        metaLines.push(localize('Last backup: {time}', { time: new Date(info.lastBackupAt).toLocaleString(CortanaI18n.locale(), formatDateTimeOptions()) }));
    }
    if (metaLines.length) {
        const meta = document.createElement('p');
        meta.className = 'about-account-meta';
        meta.textContent = metaLines.join(' · ');
        card.append(meta);
    }
    if (info.lastError) {
        const errEl = document.createElement('p');
        errEl.className = 'about-account-meta error';
        errEl.textContent = info.lastError;
        card.append(errEl);
    }
    list.append(card);
}

function applyRestoredSettings(restored) {
    if (!restored || typeof restored !== 'object') return;
    if (typeof restored.useWindowsAccent === 'boolean') useWindowsAccent = restored.useWindowsAccent;
    if (typeof restored.themeColor === 'string') {
        themeColor = restored.themeColor;
        if (!useWindowsAccent) applyThemeColor(restored.themeColor);
    }
    if (typeof restored.useSidebarAccent === 'boolean') applySidebarAccent(restored.useSidebarAccent);
    if (typeof restored.showHomeSuggestions === 'boolean') applyHomeSuggestions(restored.showHomeSuggestions);
    if (typeof restored.orbSkin === 'string') applyOrbSkin(restored.orbSkin);
    if (typeof restored.useListeningLetters === 'boolean') useListeningLetters = restored.useListeningLetters;
    if (typeof restored.timeFormat === 'string') timeFormat = restored.timeFormat;
    if (typeof restored.weatherUnits === 'string') weatherUnits = restored.weatherUnits;
    if (typeof restored.searchEngine === 'string') currentSearchEngine = restored.searchEngine;
    if (typeof restored.ttsEngine === 'string') ttsEngine = restored.ttsEngine;
    if (typeof restored.edgeVoice === 'string') edgeVoice = restored.edgeVoice;
    if (typeof restored.preferredVoice === 'string') preferredVoiceName = restored.preferredVoice;
    if (typeof restored.pitch === 'number') pitch = restored.pitch;
    if (typeof restored.rate === 'number') rate = restored.rate;
    if (typeof restored.listeningSounds === 'boolean') listeningSounds = restored.listeningSounds;
    if (typeof restored.reminderSound === 'string') reminderSound = restored.reminderSound;
    if (typeof restored.useWindowsClock === 'boolean') useWindowsClock = restored.useWindowsClock;
    if (typeof restored.idleGreetingMode === 'string') idleGreetingMode = restored.idleGreetingMode;
    if (typeof restored.specificIdleGreeting === 'string') specificIdleGreeting = restored.specificIdleGreeting;
    if (typeof restored.customIdleGreeting === 'string') customIdleGreeting = restored.customIdleGreeting;
    if (typeof restored.closeToTray === 'boolean') updateCloseButton(restored.closeToTray);
    if (typeof restored.hotkeyStartsListening === 'boolean') {
        const hk = document.getElementById('hotkey-listen-toggle');
        if (hk) hk.checked = restored.hotkeyStartsListening;
    }
    if (typeof restored.ringUntilDismissed === 'boolean') {
        const ring = document.getElementById('ring-until-dismissed');
        if (ring) ring.checked = restored.ringUntilDismissed;
    }
}

async function setupNotebookAndSystemControls() {
    notebookData = await ipcRenderer.invoke('get-notebook');
    notebookData.profile = { name: '', home: '', work: '', weatherCity: '', ...notebookData.profile };
    updateAccountChrome(accountsStatus);
    ipcRenderer.invoke('get-accounts-status').then(status => {
        if (status && typeof status === 'object') {
            accountsStatus = status;
            updateAccountChrome(accountsStatus);
            if (notebookPage === 'about') renderAboutAccounts();
        }
    }).catch(() => {});
    ipcRenderer.on('accounts-updated', (_event, status) => {
        if (status && typeof status === 'object') {
            const wasConnected = Boolean(accountsStatus?.providers?.google?.connected);
            accountsStatus = status;
            const google = status.providers?.google;
            const isConnected = Boolean(google?.connected);
            if (!isConnected) {
                draftAccountFeatures = null;
                pendingCollectionsBackupStatus = false;
                hideUnsavedChangesAlert();
            } else if (pendingCollectionsBackupStatus) {
                const saveStatus = document.getElementById('notebook-save-status');
                if (google.lastBackupAt && google.lastBackupAt !== lastSeenAccountBackupAt) {
                    pendingCollectionsBackupStatus = false;
                    if (saveStatus && notebookPage === 'collections') {
                        saveStatus.textContent = localize('Saved and backed up to Google Drive');
                    }
                } else if (google.lastError) {
                    pendingCollectionsBackupStatus = false;
                    if (saveStatus && notebookPage === 'collections') {
                        saveStatus.textContent = localize('Saved on this computer');
                    }
                }
            }
            lastSeenAccountBackupAt = google?.lastBackupAt || null;
            updateAccountChrome(accountsStatus);
            if (notebookPage === 'about') {
                const editingAbout = isConnected && wasConnected && (
                    hasUnsavedAccountChanges() ||
                    Boolean(document.activeElement?.closest?.('#about-accounts-list'))
                );
                if (editingAbout) {
                    const metaEl = document.querySelector('#about-accounts-list .about-account-meta:not(.error)');
                    if (metaEl && google) {
                        const anyBackup = Boolean(google.features?.cloudBackup || google.features?.collectionsBackup);
                        const lines = [];
                        if (google.lastSyncAt && (google.features?.calendar || google.features?.tasks)) {
                            lines.push(localize('Last synced: {time}', { time: new Date(google.lastSyncAt).toLocaleString(CortanaI18n.locale(), formatDateTimeOptions()) }));
                        }
                        if (google.lastBackupAt && anyBackup) {
                            lines.push(localize('Last backup: {time}', { time: new Date(google.lastBackupAt).toLocaleString(CortanaI18n.locale(), formatDateTimeOptions()) }));
                        }
                        if (lines.length) metaEl.textContent = lines.join(' · ');
                    }
                } else {
                    renderAboutAccounts();
                }
            }
        }
    });
    ipcRenderer.on('notebook-updated', (_event, data) => {
        if (data && typeof data === 'object') {
            notebookData = data;
            notebookData.profile = { name: '', home: '', work: '', weatherCity: '', ...notebookData.profile };
            renderTodos();
            renderCollections();
        }
    });
    const privacyLinkBtn = document.getElementById('about-privacy-link');
    if (privacyLinkBtn) {
        privacyLinkBtn.onclick = () => ipcRenderer.send('open-external-link', 'https://cortana.blueysoft.com/privacy');
    }
    collectionAnim = new AnimationManager(document.querySelector('.collection-orb'), anim.skin);
    collectionAnim.renderer.active = false;
    collectionAnim.setThemeColor(themeColor);
    notebookAnim = new AnimationManager(document.getElementById('notebook-idle-canvas'), anim.skin);
    notebookAnim.renderer.lightSurface = true;
    notebookAnim.renderer.active = false;
    notebookAnim.setThemeColor(themeColor);
    document.getElementById('notebook-my-day').onclick = () => showMyDay();
    document.getElementById('notebook-btn').onclick = () => openNotebook();
    document.getElementById('navigation-collections').onclick = () => {
        guardUnsavedAccountChanges(() => {
            selectedCollectionId = null;
            openNotebook('collections');
        });
    };
    document.getElementById('music-note').onclick = () => {
        if (isBusy || searchBar.disabled) return;
        _stopSpeechFromOutside?.();
        clearTimeout(blurCleanupTimer);
        ++assistantRequestGeneration;
        cancelSpeechOutput();
        isBusy = true; setStateActive(); resultsDisplay.replaceChildren();
        void showNowPlaying();
    };
    document.getElementById('sidebar-accent').onchange = async ({ target }) => {
        const enabled = target.checked;
        target.disabled = true;
        const result = await saveSetting('useSidebarAccent', enabled);
        applySidebarAccent(result.success ? enabled : !enabled);
        target.disabled = false;
    };
    document.getElementById('listening-letters').onchange = async ({ target }) => {
        const enabled = target.checked;
        target.disabled = true;
        const result = await saveSetting('useListeningLetters', enabled);
        if (result.success) useListeningLetters = enabled;
        target.checked = useListeningLetters;
        target.disabled = false;
    };
    document.getElementById('home-suggestions').onchange = async ({ target }) => {
        const enabled = target.checked;
        target.disabled = true;
        const result = await saveSetting('showHomeSuggestions', enabled);
        applyHomeSuggestions(result.success ? enabled : !enabled);
        target.disabled = false;
    };
    for (const query of homeQuestions) {
        const tip = document.createElement('button');
        tip.dataset.query = tip.textContent = query;
        document.getElementById('home-tips').append(tip);
    }
    rotateHomeSuggestion();
    document.getElementById('home-commands').onclick = event => {
        const button = event.target.closest('button');
        if (!button || isBusy || searchBar.disabled) return;
        hideSearchPanel();
        searchBar.value = button.dataset.query;
        onSearch();
    };
    const tabs = [...document.querySelectorAll('.notebook-tabs button')];
    for (const tab of tabs) {
        tab.onclick = () => {
            const changed = tab.getAttribute('aria-selected') !== 'true';
            for (const item of tabs) {
                item.setAttribute('aria-selected', String(item === tab));
                item.tabIndex = item === tab ? 0 : -1;
                document.getElementById(item.getAttribute('aria-controls')).hidden = item !== tab;
            }
            if (changed) contentMotion(document.getElementById(tab.getAttribute('aria-controls')));
        };
        tab.onkeydown = event => {
            if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[1] : tabs.find(item => item !== tab);
            next.click(); next.focus();
        };
    }
    document.getElementById('quick-task').onclick = () => {
        selectedListId = 'tasks';
        renderTodos(); selectNotebookPage('todos');
        document.getElementById('todo-text').focus();
    };
    document.getElementById('quick-reminder').onclick = () => document.getElementById('notebook-add-reminder').click();
    for (const button of document.querySelectorAll('[data-skill]')) button.onclick = () => {
        showSettingsUI();
        const heading = document.getElementById('skill-' + button.dataset.skill);
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: 'start' });
    };
    document.getElementById('navigation-toggle').onclick = () => {
        const expanded = document.getElementById('cortana-navigation').classList.toggle('expanded');
        document.getElementById('navigation-toggle').setAttribute('aria-expanded', String(expanded));
        document.getElementById('navigation-toggle').setAttribute('aria-label', expanded ? localize('Collapse navigation') : localize('Expand navigation'));
    };
    document.getElementById('navigation-home').onclick = () => {
        if (firstRun?.saving) return;
        guardUnsavedAccountChanges(() => {
            firstRun?.suspend();
            closeNotebook({ switching: true });
            closeSettings(true, { switching: true, immediate: false });
            resetSearchInput();
            setNavigationPage('home');
            if (firstRunNeeded) void openFirstRun({ resume: true });
            else { ipcRenderer.send('set-settings-visibility', false); searchBar.disabled = false; micBtn.disabled = false; setStateIdle({ refreshGreeting: true }); }
        });
    };
    document.getElementById('navigation-about').onclick = () => openNotebook('about');
    document.getElementById('confirm-ok-btn').onclick = () => resolvePendingConfirm(true);
    document.getElementById('confirm-cancel-btn').onclick = () => resolvePendingConfirm(false);
    document.getElementById('unsaved-save-btn').onclick = () => {
        const proceed = pendingUnsavedNavigation;
        hideUnsavedChangesAlert();
        void saveAccountFeatureChanges({ onInstantSave: proceed });
    };
    document.getElementById('unsaved-discard-btn').onclick = () => {
        const proceed = pendingUnsavedNavigation;
        draftAccountFeatures = null;
        hideUnsavedChangesAlert();
        setAboutAccountsStatus('');
        renderAboutAccounts();
        if (typeof proceed === 'function') proceed();
    };
    document.getElementById('unsaved-cancel-btn').onclick = () => {
        hideUnsavedChangesAlert();
    };
    document.getElementById('navigation-feedback').onclick = () => ipcRenderer.send('open-external-link', 'https://github.com/SoftBluey/Cortana-Electron/issues');
    document.getElementById('notebook-back').onclick = notebookBack;
    document.getElementById('todo-form').onsubmit = event => {
        event.preventDefault();
        const input = document.getElementById('todo-text');
        const text = input.value.trim();
        if (!text) return;
        const current=CortanaLists.all(notebookData).find(list=>list.id===selectedListId);
        if (current.items.length >= 200) { document.getElementById('notebook-save-status').textContent = localize('You can keep up to 200 tasks. Remove a task before adding another.'); return; }
        current.items.push({ id: crypto.randomUUID(), text, done: false });
        input.value = ''; renderTodos(); persistNotebook(); input.focus();
    };
    document.getElementById('notebook-list-select').onchange=event=>{selectedListId=event.target.value;renderTodos();};
    document.getElementById('list-form').onsubmit=async event=>{event.preventDefault();const input=document.getElementById('list-name');const result=CortanaLists.apply(notebookData,{action:'create',name:input.value},()=>crypto.randomUUID());if(result.success){selectedListId=result.listId;input.value='';renderTodos();await persistNotebook();}else document.getElementById('notebook-save-status').textContent=result.message;};
    document.getElementById('delete-list').onclick=async()=>{const list=notebookData.lists?.find(list=>list.id===selectedListId);if(!list||!await showConfirmAlert({title:localize('Delete list?'),message:plural('Delete your {name} list and its {count} item?','Delete your {name} list and its {count} items?',list.items.length,{name:list.name}),confirmLabel:localize('Delete'),danger:true}))return;notebookData.lists=notebookData.lists.filter(item=>item!==list);selectedListId='tasks';renderTodos();persistNotebook();};
    const notes = document.getElementById('notebook-notes-text'); notes.value = notebookData.notes;
    notes.oninput = () => { notebookData.notes = notes.value; persistNotebook(); };
    for (const tab of document.querySelectorAll('[data-page]')) tab.onclick = () => { selectedCollectionId = null; selectNotebookPage(tab.dataset.page); };
    document.getElementById('collection-form').onsubmit = async event => {
        event.preventDefault();
        const input = document.getElementById('collection-name');
        const button = event.currentTarget.querySelector('button');
        if (button.disabled) return;
        const view = collectionView, name = input.value;
        button.disabled = true;
        const result = await updateCollections(data => {
            const created = CortanaCollections.apply(data, { action: 'create', name }, () => crypto.randomUUID());
            // A translated starter name misses the English category hints, so keep the starter's category.
            const collection = created.success && data.collections.find(entry => entry.id === created.collectionId);
            const category = collection && CortanaCollections.starters.find(id => collectionCategoryLabel(id) === collection.name);
            if (category) collection.category = category;
            return created;
        });
        button.disabled = false;
        if (view !== collectionView || input.value !== name) return;
        if (!result.success) { document.getElementById('notebook-save-status').textContent = result.message; return; }
        input.value = '';
        showCollection(result.collectionId);
    };
    const collectionCategory = document.getElementById('collection-category');
    for (const value of Object.keys(CortanaCollections.categories)) { const option = document.createElement('option'); option.value = value; option.textContent = collectionCategoryLabel(value); collectionCategory.append(option); }
    collectionCategory.onchange = () => {
        const category = collectionCategory.value;
        return editCollection(collection => {
            collection.category = category;
            return { success: true, changed: true };
        });
    };
    document.getElementById('collection-item-form').onsubmit = async event => {
        event.preventDefault();
        const button = event.currentTarget.querySelector('button');
        if (button.disabled) return;
        const inputs = ['title', 'url', 'note'].map(name => document.getElementById('collection-item-' + name));
        const [title, url, note] = inputs.map(input => input.value);
        button.disabled = true;
        const saved = await editCollection(collection => CortanaCollections.addItem(collection, { title, url, note }, () => crypto.randomUUID()));
        button.disabled = false;
        if (saved && inputs.every((input, index) => input.value === [title, url, note][index])) {
            for (const input of inputs) input.value = '';
            inputs[0].focus();
        }
    };
    document.getElementById('delete-collection').onclick = async () => {
        const collection = notebookData.collections?.find(entry => entry.id === selectedCollectionId);
        if (!collection || !await showConfirmAlert({
            title: localize('Delete collection?'),
            message: plural('Delete your {name} collection and its {count} item?', 'Delete your {name} collection and its {count} items?', collection.items.length, { name: collection.name }),
            confirmLabel: localize('Delete'),
            danger: true,
        })) return;
        if (await editCollection((current, data) => {
            data.collections = data.collections.filter(item => item !== current);
            return { success: true, changed: true };
        })) showCollection(null);
    };
    for (const [id, key] of [['notebook-name','name']]) {
        const input = document.getElementById(id); input.value = notebookData.profile[key];
        input.oninput = () => { notebookData.profile[key] = input.value; persistNotebook(); };
    }
    const weatherCityInput = document.getElementById('weather-city-input');
    weatherCityInput.value = notebookData.profile.weatherCity;
    weatherCityInput.onchange = async () => {
        notebookData.profile.weatherCity = weatherCityInput.value.trim();
        showSavedToast(localize('Saving...'));
        if (await persistNotebook()) {
            settingSaveErrors.delete('weatherCity');
            if (!settingSaveErrors.size) document.getElementById('settings-save-error').hidden = true;
            showSavedToast();
        } else { const message = localize('Could not save your weather city. Your entry is still here; try again.'); settingSaveErrors.set('weatherCity', message); showSettingsError(message); }
    };
    document.getElementById('notebook-add-reminder').onclick = () => { closeNotebook(); showReminderUI(); };
    document.addEventListener('keydown', event => {
        const sidebar = document.getElementById('notebook-sidebar');
        const confirmAlert = document.getElementById('confirm-alert');
        if (confirmAlert && !confirmAlert.hidden && event.key === 'Escape') { event.preventDefault(); resolvePendingConfirm(false); return; }
        const unsavedAlert = document.getElementById('unsaved-alert');
        if (unsavedAlert && !unsavedAlert.hidden && event.key === 'Escape') { event.preventDefault(); hideUnsavedChangesAlert(); return; }
        if (event.key === 'Escape' && document.getElementById('cortana-navigation').classList.contains('expanded')) { event.preventDefault(); collapseNavigation(); return; }
        if (settingsContainer.classList.contains('visible') && event.key === 'Escape') { event.preventDefault(); customActionFormContainer.classList.contains('visible') ? hideCustomActionForm() : closeSettings(); return; }
        if (sidebar.classList.contains('visible') && event.key === 'Escape') { event.preventDefault(); notebookBack(); }
        if (sidebar.classList.contains('visible') && event.key === 'Tab') {
            const controls = [...document.querySelectorAll('#cortana-navigation button, #notebook-sidebar button, #notebook-sidebar input, #notebook-sidebar textarea, #notebook-sidebar select, .search-container button')].filter(el => !el.disabled && el.getClientRects().length);
            const first = controls[0], last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
        if (['Enter', ' '].includes(event.key) && event.target.matches('[role="button"]')) { event.preventDefault(); event.target.click(); }
    });
    for (const [id, key] of [['close-to-tray-toggle', 'closeToTray'], ['hotkey-listen-toggle', 'hotkeyStartsListening']]) {
        document.getElementById(id).onchange = async event => {
            const enabled = event.target.checked;
            const result = await saveSetting(key, enabled);
            if (result.success && key === 'closeToTray') updateCloseButton(enabled);
        };
    }
    setupAssistantShortcutCapture();
    document.getElementById('copy-speech-diagnostics').onclick = async () => {
        const button = document.getElementById('copy-speech-diagnostics');
        const status = document.getElementById('speech-diagnostics-status');
        button.disabled = true;
        status.textContent = localize('Copying speech diagnostics...');
        try {
            const result = await ipcRenderer.invoke('copy-speech-diagnostics');
            status.textContent = result?.success
                ? localize('Copied environment, speech stages and error codes. No API keys or recognized speech are included.')
                : (result?.error || localize('Could not copy speech diagnostics. Try again.'));
        } catch (_) {
            status.textContent = localize('Could not copy speech diagnostics. Try again.');
        } finally {
            button.disabled = false;
        }
    };
    document.getElementById('recognition-mode-select').onchange = async event => {
        const generation = ++speechSettingsRevision;
        ++localSpeechInputRefresh;
        const value = event.target.value;
        const patch = value === 'local' ? { recognitionEngine: 'sherpa-onnx', recognitionMode } :
            { recognitionEngine: 'winrt', recognitionMode: value };
        const result = await saveSettingsPatch(patch);
        await refreshSavedSpeechPreferences(result, generation);
    };
    document.getElementById('refresh-speech-inputs').onclick = refreshLocalSpeechInputs;
    document.getElementById('speech-model-download-button').onclick = downloadSpeechModel;
    document.getElementById('speech-model-cancel-button').onclick = () => ipcRenderer.send('cancel-speech-model-download');
    document.getElementById('speech-model-folder-button').onclick = () => changeSpeechModelDir(false);
    document.getElementById('speech-model-reset-folder-button').onclick = () => changeSpeechModelDir(true);
    ipcRenderer.on('speech-model-progress', (_event, progress) => {
        if (progress?.language !== CortanaI18n.current() || !(progress.total > 0)) return;
        document.getElementById('speech-model-progress').value = Math.min(1, progress.received / progress.total);
    });
    document.getElementById('speech-input-select').onchange = async event => {
        const generation = ++speechSettingsRevision;
        ++localSpeechInputRefresh;
        const value = event.target.value;
        const label = value ? (localSpeechDevices.find(device => device.id === value)?.label || '') : '';
        const result = await saveSettingsPatch({ speechInputDeviceId: value, speechInputDeviceLabel: label });
        await refreshSavedSpeechPreferences(result, generation);
    };
    for (const [id, key] of [['headset-button-toggle', 'headsetAssistantButton'], ['headset-rfcomm-toggle', 'headsetRfcommHfp']]) {
        document.getElementById(id).onchange = async ({ target }) => {
            const checked = target.checked;
            const result = await saveSetting(key, checked);
            if (!result.success && target.checked === checked) target.checked = !checked;
            ipcRenderer.invoke('get-headset-button-status').then(renderHeadsetButtonStatus).catch(() => {});
        };
    }
    const setupStatus = document.getElementById('headset-rfcomm-setup-status');
    const setupButton = document.getElementById('headset-rfcomm-setup');
    const etwSetupButton = document.getElementById('headset-etw-setup');
    const revertButton = document.getElementById('headset-rfcomm-revert');
    const rfcommToggle = document.getElementById('headset-rfcomm-toggle');
    const headsetToggle = document.getElementById('headset-button-toggle');
    const runRfcommSetup = async (action) => {
        let result;
        setupButton.disabled = revertButton.disabled = headsetToggle.disabled = rfcommToggle.disabled = true;
        if (etwSetupButton) etwSetupButton.disabled = true;
        try {
            result = await ipcRenderer.invoke('headset-rfcomm-setup', action);
        } catch {
            setupStatus.textContent = localize('Setup failed.');
            return;
        } finally {
            setupButton.disabled = revertButton.disabled = headsetToggle.disabled = rfcommToggle.disabled = false;
            if (etwSetupButton) etwSetupButton.disabled = false;
            await refreshRfcommUndo();
        }
        if (result.cancelled) return;
        setupStatus.textContent = result.success
            ? action === 'linux-apply' ? localize('RFCOMM listener enabled. Reconnect your headphones.')
                : action === 'linux-revert' ? rfcommUndoMessage(result.stereoAvailable)
                : action === 'win32-etw-apply' ? localize('Background helper installed. Press your headset button without running as Administrator.')
                : action === 'win32-etw-revert' ? localize('Background helper removed.')
                : localize('In the headset’s Services, uncheck Handsfree Telephony, then turn on the RFCOMM listener.')
            : localize(result.error || 'Setup failed.');
        if (typeof result.rfcommEnabled === 'boolean') {
            rfcommToggle.checked = result.rfcommEnabled;
            if (result.rfcommEnabled) headsetToggle.checked = true;
            ipcRenderer.invoke('get-headset-button-status').then(renderHeadsetButtonStatus).catch(() => {});
        }
    };
    setupButton.onclick = () => runRfcommSetup(isLinux ? 'linux-apply' : 'open-windows');
    if (etwSetupButton) etwSetupButton.onclick = () => runRfcommSetup('win32-etw-apply');
    revertButton.onclick = () => runRfcommSetup(isLinux ? 'linux-revert' : 'win32-etw-revert');
    document.getElementById('headset-fallback-select').onchange = async event => {
        const select = event.target;
        const key = select.value;
        select.disabled = true;
        try {
            const result = await ipcRenderer.invoke('set-headset-fallback-trigger', key);
            if (!result.success) {
                select.value = result.status?.fallbackKey || '';
                renderHeadsetButtonStatus({ ...(result.status || {}), fallbackError: result.error });
                showSavedToast(result.error || localize('Could not set fallback button'), true);
            } else {
                renderHeadsetButtonStatus(result.status);
                showSavedToast();
            }
        } catch (_) {
            showSavedToast(localize('Could not set fallback button'), true);
        } finally {
            select.disabled = false;
        }
    };
    ipcRenderer.on('headset-button-status', (_event, status) => renderHeadsetButtonStatus(status));
    document.getElementById('listening-sounds-toggle').onchange = event => {
        listeningSounds = event.target.checked;
        saveSetting('listeningSounds', listeningSounds);
    };
    // Chromium reports output/camera changes too. Only a changed input identity
    // should reset capture; debounce bursts from virtual audio endpoints.
    let inputIdentity = null, deviceChangeTimer;
    const inputs = async (refreshOutputs = false) => {
        const generation = refreshOutputs ? ++speakerRefresh : speakerRefresh;
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (refreshOutputs && generation === speakerRefresh) applySpeakerDevices(devices);
        return CortanaAudioDevicePolicy.inputFingerprint(devices);
    };
    if (navigator.mediaDevices) {
        const identityReady = inputs().then(identity => { inputIdentity = identity; }).catch(() => {});
        navigator.mediaDevices.addEventListener('devicechange', () => {
            clearTimeout(deviceChangeTimer);
            deviceChangeTimer = setTimeout(async () => {
                await identityReady;
                const next = await inputs(true).catch(() => null);
                if (next === null || next === inputIdentity) return;
                const hadIdentity = inputIdentity !== null;
                inputIdentity = next;
                if (hadIdentity) {
                    ipcRenderer.send('speech-device-changed');
                    lastSpeechInputLabel = '';
                    if (settingsContainer.classList.contains('visible')) void refreshLocalSpeechInputs();
                    refreshSpeechDiagnostics();
                }
            }, 750);
        });
    }
}
