'use strict';

const CortanaCollections = require('./collections');

// Portable, non-secret preferences eligible for opt-in cloud backup
// (Google Drive AppData).
// API keys, OAuth tokens, local file/folder paths, hardware device IDs,
// startup registration, and Custom Actions (which can hold local paths/commands)
// are intentionally excluded.
const CLOUD_BACKUP_VERSION = 1;

const ALLOWLISTED_SETTINGS_KEYS = Object.freeze([
  'orbSkin',
  'useListeningLetters',
  'themeColor',
  'useWindowsAccent',
  'useSidebarAccent',
  'showHomeSuggestions',
  'language',
  'timeFormat',
  'weatherUnits',
  'searchEngine',
  'ttsEngine',
  'edgeVoice',
  'preferredVoice',
  'pitch',
  'rate',
  'idleGreetingMode',
  'specificIdleGreeting',
  'customIdleGreeting',
  'reminderSound',
  'ringUntilDismissed',
  'useWindowsClock',
  'listeningSounds',
  'closeToTray',
  'hotkeyStartsListening',
]);

const BOOLEAN_KEYS = new Set([
  'useListeningLetters',
  'useWindowsAccent',
  'useSidebarAccent',
  'showHomeSuggestions',
  'ringUntilDismissed',
  'useWindowsClock',
  'listeningSounds',
  'closeToTray',
  'hotkeyStartsListening',
]);

const ENUM_VALIDATORS = {
  orbSkin: new Set(['cortana', 'miantuan']),
  timeFormat: new Set(['auto', '12', '24']),
  weatherUnits: new Set(['metric', 'imperial']),
  searchEngine: new Set(['bing', 'google', 'duckduckgo']),
  ttsEngine: new Set(['edge', 'system', 'eva']),
  idleGreetingMode: new Set(['random', 'specific', 'custom']),
};

const STRING_LIMITS = {
  language: 24,
  edgeVoice: 120,
  preferredVoice: 120,
  specificIdleGreeting: 160,
  customIdleGreeting: 160,
  reminderSound: 120,
};

function hasControlChars(str) {
  return /[\0-\x1f\x7f]/.test(str);
}

function buildCloudBackup(settings = {}, notebook = {}, meta = {}) {
  const safeSettings = {};
  for (const key of ALLOWLISTED_SETTINGS_KEYS) {
    if (Object.hasOwn(settings, key) && settings[key] !== undefined) {
      safeSettings[key] = settings[key];
    }
  }
  const profile = {};
  if (typeof notebook?.profile?.name === 'string') {
    profile.name = notebook.profile.name.slice(0, 80);
  }
  if (typeof notebook?.profile?.weatherCity === 'string') {
    profile.weatherCity = notebook.profile.weatherCity.slice(0, 120);
  }
  return {
    version: CLOUD_BACKUP_VERSION,
    app: 'Cortana Electron',
    appVersion: typeof meta.appVersion === 'string' ? meta.appVersion.slice(0, 32) : '',
    updatedAt: typeof meta.updatedAt === 'string' ? meta.updatedAt : new Date().toISOString(),
    settings: safeSettings,
    profile,
  };
}

function sanitizeRestoredBackup(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'Backup payload is not a valid JSON object.' };
  }
  if (raw.version !== CLOUD_BACKUP_VERSION) {
    return { valid: false, error: 'Unsupported backup format version.' };
  }
  const srcSettings = raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings)
    ? raw.settings
    : {};
  const settingsPatch = {};

  for (const key of ALLOWLISTED_SETTINGS_KEYS) {
    if (!Object.hasOwn(srcSettings, key)) continue;
    const value = srcSettings[key];

    if (BOOLEAN_KEYS.has(key)) {
      if (typeof value === 'boolean') settingsPatch[key] = value;
      continue;
    }
    if (Object.hasOwn(ENUM_VALIDATORS, key)) {
      if (typeof value === 'string' && ENUM_VALIDATORS[key].has(value)) {
        settingsPatch[key] = value;
      }
      continue;
    }
    if (key === 'themeColor') {
      if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) {
        settingsPatch[key] = value.toLowerCase();
      }
      continue;
    }
    if (key === 'pitch' || key === 'rate') {
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0.5 && value <= 2) {
        settingsPatch[key] = value;
      }
      continue;
    }
    if (Object.hasOwn(STRING_LIMITS, key)) {
      if (typeof value === 'string' && value.length <= STRING_LIMITS[key] && !hasControlChars(value)) {
        if (key === 'language' && value !== 'auto' && !/^[a-z]{2,3}(?:[-_][A-Za-z\d]+)*$/i.test(value)) {
          continue;
        }
        if (key === 'reminderSound' && !/^[\w.-]{1,120}$/.test(value)) {
          continue;
        }
        settingsPatch[key] = value;
      }
    }
  }

  const profilePatch = {};
  if (raw.profile && typeof raw.profile === 'object' && !Array.isArray(raw.profile)) {
    if (typeof raw.profile.name === 'string' && raw.profile.name.length <= 80 && !hasControlChars(raw.profile.name)) {
      profilePatch.name = raw.profile.name;
    }
    if (typeof raw.profile.weatherCity === 'string' && raw.profile.weatherCity.length <= 120 && !hasControlChars(raw.profile.weatherCity)) {
      profilePatch.weatherCity = raw.profile.weatherCity;
    }
  }

  return {
    valid: true,
    settingsPatch,
    profilePatch,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  };
}

function buildCollectionsBackup(notebook = {}, meta = {}) {
  const collections = Array.isArray(notebook?.collections) ? structuredClone(notebook.collections) : [];
  return {
    version: CLOUD_BACKUP_VERSION,
    app: 'Cortana Electron',
    appVersion: typeof meta.appVersion === 'string' ? meta.appVersion.slice(0, 32) : '',
    updatedAt: typeof meta.updatedAt === 'string' ? meta.updatedAt : new Date().toISOString(),
    collections,
  };
}

function sanitizeRestoredCollections(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'Collections backup payload is not a valid JSON object.' };
  }
  if (raw.version !== CLOUD_BACKUP_VERSION) {
    return { valid: false, error: 'Unsupported collections backup format version.' };
  }
  if (!Array.isArray(raw.collections) || !CortanaCollections.valid(raw.collections)) {
    return { valid: false, error: 'Collections backup contains invalid collection data.' };
  }
  return {
    valid: true,
    collections: structuredClone(raw.collections),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  };
}

function mergeCollections(localCollections = [], remoteCollections = []) {
  const key = v => String(v || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const next = Array.isArray(localCollections) ? structuredClone(localCollections) : [];
  const byId = new Map(next.map(c => [c.id, c]));
  const byName = new Map(next.map(c => [key(c.name), c]));
  let changed = false;

  for (const remote of Array.isArray(remoteCollections) ? remoteCollections : []) {
    const existing = byId.get(remote.id) || byName.get(key(remote.name));
    if (!existing) {
      if (next.length >= 20) continue;
      const copy = structuredClone(remote);
      next.push(copy);
      byId.set(copy.id, copy);
      byName.set(key(copy.name), copy);
      changed = true;
      continue;
    }
    const existingItemIds = new Set(existing.items.map(i => i.id));
    const existingItemKeys = new Set(existing.items.map(i => `${key(i.title)}|${i.url || ''}`));
    for (const item of remote.items || []) {
      const itemKey = `${key(item.title)}|${item.url || ''}`;
      if (existingItemIds.has(item.id) || existingItemKeys.has(itemKey)) continue;
      if (existing.items.length >= 200) break;
      existing.items.push(structuredClone(item));
      existingItemIds.add(item.id);
      existingItemKeys.add(itemKey);
      changed = true;
    }
  }

  return { collections: next, changed };
}

module.exports = {
  CLOUD_BACKUP_VERSION,
  ALLOWLISTED_SETTINGS_KEYS,
  buildCloudBackup,
  sanitizeRestoredBackup,
  buildCollectionsBackup,
  sanitizeRestoredCollections,
  mergeCollections,
};
