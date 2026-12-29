'use strict';

const fs = require('node:fs/promises');
const fssync = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { URL, URLSearchParams } = require('node:url');

const PROVIDERS = Object.freeze(['google']);
const FEATURE_KEYS = Object.freeze(['calendar', 'tasks', 'autoSync', 'cloudBackup', 'collectionsBackup']);
const BACKUP_FILENAME = 'cortana-electron-settings.json';
const COLLECTIONS_BACKUP_FILENAME = 'cortana-electron-collections.json';
const MAX_AVATAR_BYTES = 256 * 1024;
const OAUTH_TIMEOUT_MS = 180000;
const API_TIMEOUT_MS = 15000;

const DEFAULT_FEATURES = Object.freeze({
  calendar: true,
  tasks: true,
  autoSync: true,
  cloudBackup: false,
  collectionsBackup: false,
});

// Public Google Desktop OAuth Client ID (PKCE loopback flow, $0 / no backend server).
// The desktop client secret is never committed to source control; provide it via
// CORTANA_GOOGLE_CLIENT_SECRET, CORTANA_GOOGLE_OAUTH_FILE, or a local/packaged
// gitignored google-oauth.json file.
const DEFAULT_CLIENT_CONFIG = Object.freeze({
  google: {
    clientId: '54700793954-aokteur32pb1k9fbl2sehtkc86q6hgjo.apps.googleusercontent.com',
    clientSecret: '',
  },
});

const PROVIDER_SCOPES = {
  google: {
    base: ['openid', 'profile', 'email'],
    calendar: ['https://www.googleapis.com/auth/calendar.events'],
    tasks: ['https://www.googleapis.com/auth/tasks'],
    autoSync: [],
    cloudBackup: ['https://www.googleapis.com/auth/drive.appdata'],
    collectionsBackup: ['https://www.googleapis.com/auth/drive.appdata'],
  },
};

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isAllowedAuthOrigin(provider, rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && provider === 'google' && parsed.hostname === 'accounts.google.com';
  } catch (_) {
    return false;
  }
}

function isValidProvider(provider) {
  return provider === 'google';
}

function normalizeFeatures(input = {}, fallback = DEFAULT_FEATURES) {
  return {
    calendar: typeof input.calendar === 'boolean' ? input.calendar : Boolean(fallback.calendar),
    tasks: typeof input.tasks === 'boolean' ? input.tasks : Boolean(fallback.tasks),
    autoSync: typeof input.autoSync === 'boolean' ? input.autoSync : (typeof fallback.autoSync === 'boolean' ? fallback.autoSync : true),
    cloudBackup: typeof input.cloudBackup === 'boolean' ? input.cloudBackup : Boolean(fallback.cloudBackup),
    collectionsBackup: typeof input.collectionsBackup === 'boolean' ? input.collectionsBackup : Boolean(fallback.collectionsBackup),
  };
}

function scopesForFeatures(provider, features) {
  const def = PROVIDER_SCOPES[provider];
  if (!def) return [];
  const scopes = [...def.base];
  for (const key of FEATURE_KEYS) {
    if (features[key] && Array.isArray(def[key])) {
      scopes.push(...def[key]);
    }
  }
  return [...new Set(scopes)];
}

const GOOGLE_SCOPE_ALIASES = Object.freeze({
  profile: 'https://www.googleapis.com/auth/userinfo.profile',
  email: 'https://www.googleapis.com/auth/userinfo.email',
});

function canonicalScope(scope) {
  const lowered = String(scope || '').trim().toLowerCase();
  return GOOGLE_SCOPE_ALIASES[lowered] || lowered;
}

function missingScopesForFeatures(provider, features, grantedScopes = []) {
  const granted = new Set((grantedScopes || []).map(canonicalScope));
  const needed = scopesForFeatures(provider, features);
  return needed.filter(scope => !granted.has(canonicalScope(scope)));
}

function sanitizeDisplayText(value, maxLength = 120) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\0-\x1f\x7f]/g, '').trim().slice(0, maxLength);
}

function extractFirstName(givenName, displayName) {
  const given = sanitizeDisplayText(givenName, 40);
  if (given) return given.split(/\s+/)[0].slice(0, 40);
  const full = sanitizeDisplayText(displayName, 80);
  if (!full) return '';
  return full.split(/\s+/)[0].slice(0, 40);
}

function generatePkce() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function readGoogleOAuthJsonFile(filePath) {
  if (!filePath || typeof filePath !== 'string') return null;
  try {
    const parsed = JSON.parse(fssync.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    const src = parsed.installed && typeof parsed.installed === 'object' ? parsed.installed : parsed;
    const clientId = typeof src.client_id === 'string' ? src.client_id.trim() : (typeof src.clientId === 'string' ? src.clientId.trim() : '');
    const clientSecret = typeof src.client_secret === 'string' ? src.client_secret.trim() : (typeof src.clientSecret === 'string' ? src.clientSecret.trim() : '');
    if (!clientId && !clientSecret) return null;
    return { clientId, clientSecret };
  } catch (_) {
    return null;
  }
}

function resolveClientConfig(overrides = {}, { searchPaths = [] } = {}) {
  let fileCreds = null;
  const envFile = process.env.CORTANA_GOOGLE_OAUTH_FILE;
  if (envFile) {
    fileCreds = readGoogleOAuthJsonFile(envFile);
  }
  if (!fileCreds && Array.isArray(searchPaths)) {
    for (const dir of searchPaths) {
      if (!dir || typeof dir !== 'string') continue;
      const found = readGoogleOAuthJsonFile(path.join(dir, 'google-oauth.json'));
      if (found) {
        fileCreds = found;
        break;
      }
    }
  }
  const googleOverride = overrides?.google || {};
  return {
    google: {
      clientId: String(
        googleOverride.clientId ??
        process.env.CORTANA_GOOGLE_CLIENT_ID ??
        fileCreds?.clientId ??
        DEFAULT_CLIENT_CONFIG.google.clientId
      ).trim(),
      clientSecret: String(
        googleOverride.clientSecret ??
        process.env.CORTANA_GOOGLE_CLIENT_SECRET ??
        fileCreds?.clientSecret ??
        DEFAULT_CLIENT_CONFIG.google.clientSecret
      ).trim(),
    },
  };
}

function isAllowedAvatarUrl(provider, rawUrl) {
  if (provider !== 'google' || typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return parsed.hostname === 'googleusercontent.com' || parsed.hostname.endsWith('.googleusercontent.com');
  } catch (_) {
    return false;
  }
}

function callbackHtml(success, message) {
  const safeMsg = String(message || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const title = success ? 'Signed in to Cortana Electron' : 'Sign-in could not be completed';
  const accent = success ? '#0078d7' : '#c50f1f';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${title}</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #121212; color: #f2f2f2; font-family: "Segoe UI", system-ui, sans-serif; }
  main { max-width: 440px; padding: 28px 32px; background: #1c1c1c; border: 1px solid #303030; border-top: 3px solid ${accent}; }
  h1 { margin: 0 0 10px; font-size: 20px; font-weight: 400; }
  p { margin: 0; font-size: 14px; line-height: 1.5; color: #c8c8c8; }
</style>
</head>
<body>
  <main>
    <h1>${title}</h1>
    <p>${safeMsg}</p>
  </main>
</body>
</html>`;
}

function startLoopbackCallback({ expectedState, timeoutMs = OAUTH_TIMEOUT_MS, signal } = {}) {
  return new Promise((resolveStart, rejectStart) => {
    let settled = false;
    let resolveCode;
    let rejectCode;
    const codePromise = new Promise((res, rej) => {
      resolveCode = res;
      rejectCode = rej;
    });
    // Prevent unhandled rejection if abort/timeout fires before waitForCode() is awaited.
    codePromise.catch(() => {});

    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        if (reqUrl.pathname !== '/callback') {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }
        const error = reqUrl.searchParams.get('error');
        const errorDesc = reqUrl.searchParams.get('error_description');
        const state = reqUrl.searchParams.get('state');
        const code = reqUrl.searchParams.get('code');

        const htmlHeaders = {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          Pragma: 'no-cache',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
        };

        if (error) {
          res.writeHead(200, htmlHeaders);
          res.end(callbackHtml(false, 'You can close this tab and return to Cortana Electron.'));
          cleanup();
          const err = new Error(error === 'access_denied' ? 'Sign-in was cancelled.' : (errorDesc || error));
          err.returnedFromBrowser = true;
          rejectCode(err);
          return;
        }
        if (!state || !timingSafeEqualStr(state, expectedState) || !code) {
          res.writeHead(400, htmlHeaders);
          res.end(callbackHtml(false, 'Invalid sign-in response. Please return to Cortana Electron and try again.'));
          cleanup();
          const err = new Error('Sign-in state mismatch.');
          err.returnedFromBrowser = true;
          rejectCode(err);
          return;
        }
        res.writeHead(200, htmlHeaders);
        res.end(callbackHtml(true, 'You can close this tab and return to Cortana Electron.'));
        cleanup();
        resolveCode(code);
      } catch (err) {
        cleanup();
        rejectCode(err);
      }
    });

    const timer = setTimeout(() => {
      cleanup();
      rejectCode(new Error('Sign-in timed out. Please try again.'));
    }, timeoutMs);

    const onAbort = () => {
      cleanup();
      rejectCode(new Error('Sign-in was cancelled.'));
    };
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        rejectStart(new Error('Sign-in was cancelled.'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    function cleanup() {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      try { server.close(); } catch (_) {}
    }

    server.on('error', err => {
      cleanup();
      rejectStart(err);
    });

    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        cleanup();
        rejectStart(new Error('Could not open local sign-in callback port.'));
        return;
      }
      resolveStart({
        redirectUri: `http://127.0.0.1:${address.port}/callback`,
        waitForCode: () => codePromise,
        close: cleanup,
      });
    });
  });
}

// Non-destructive bidirectional merge between local Notebook tasks and Google Tasks.
function mergeTasks({ localItems = [], remoteItems = [], syncMap = {}, maxItems = 200, createId = () => crypto.randomUUID() }) {
  const nextLocal = localItems.map(item => ({ id: item.id, text: item.text, done: Boolean(item.done) }));
  const nextMap = {};
  for (const [localId, entry] of Object.entries(syncMap || {})) {
    if (entry && typeof entry.remoteId === 'string') {
      nextMap[localId] = { ...entry };
    }
  }

  const localById = new Map(nextLocal.map(item => [item.id, item]));
  const localByRemoteId = new Map();
  const toDeleteRemote = [];
  const deletedRemoteIds = new Set();
  for (const [localId, entry] of Object.entries(nextMap)) {
    if (localById.has(localId)) {
      localByRemoteId.set(entry.remoteId, localId);
    } else {
      toDeleteRemote.push({ localId, remoteId: entry.remoteId });
      deletedRemoteIds.add(entry.remoteId);
      delete nextMap[localId];
    }
  }

  const remoteById = new Map();
  for (const remote of remoteItems) {
    if (!remote || typeof remote.remoteId !== 'string') continue;
    const text = sanitizeDisplayText(remote.text, 512);
    if (!text) continue;
    remoteById.set(remote.remoteId, { remoteId: remote.remoteId, text, done: Boolean(remote.done) });
  }

  const toCreateRemote = [];
  const toUpdateRemote = [];
  let localChanged = false;

  // Remove items that were previously synced and then deleted remotely on Google Tasks
  for (let i = nextLocal.length - 1; i >= 0; i--) {
    const local = nextLocal[i];
    const entry = nextMap[local.id];
    if (entry && !remoteById.has(entry.remoteId)) {
      nextLocal.splice(i, 1);
      localById.delete(local.id);
      localByRemoteId.delete(entry.remoteId);
      delete nextMap[local.id];
      localChanged = true;
    }
  }

  for (const remote of remoteById.values()) {
    if (deletedRemoteIds.has(remote.remoteId)) continue;
    const mappedLocalId = localByRemoteId.get(remote.remoteId);
    if (mappedLocalId) {
      const local = localById.get(mappedLocalId);
      const prev = nextMap[mappedLocalId];
      const localDoneChanged = local.done !== Boolean(prev.done);
      const remoteDoneChanged = remote.done !== Boolean(prev.done);
      const localTextChanged = local.text !== prev.text;
      const remoteTextChanged = remote.text !== prev.text;

      let finalDone = local.done;
      if (localDoneChanged && !remoteDoneChanged) {
        finalDone = local.done;
      } else if (!localDoneChanged && remoteDoneChanged) {
        finalDone = remote.done;
      } else if (localDoneChanged && remoteDoneChanged) {
        finalDone = local.done || remote.done;
      }

      let finalText = local.text;
      if (!localTextChanged && remoteTextChanged) {
        finalText = remote.text;
      }

      if (local.done !== finalDone || local.text !== finalText) {
        local.done = finalDone;
        local.text = finalText;
        localChanged = true;
      }
      if (remote.done !== finalDone || remote.text !== finalText) {
        toUpdateRemote.push({ localId: local.id, remoteId: remote.remoteId, text: finalText, done: finalDone });
      }
      nextMap[mappedLocalId] = { remoteId: remote.remoteId, text: finalText, done: finalDone };
      continue;
    }

    const normalized = remote.text.toLowerCase();
    const unmappedMatch = nextLocal.find(item => !nextMap[item.id] && item.text.trim().toLowerCase() === normalized);
    if (unmappedMatch) {
      const mergedDone = Boolean(unmappedMatch.done || remote.done);
      if (unmappedMatch.done !== mergedDone) {
        unmappedMatch.done = mergedDone;
        localChanged = true;
      }
      if (remote.done !== mergedDone) {
        toUpdateRemote.push({ localId: unmappedMatch.id, remoteId: remote.remoteId, text: unmappedMatch.text, done: mergedDone });
      }
      nextMap[unmappedMatch.id] = { remoteId: remote.remoteId, text: unmappedMatch.text, done: mergedDone };
      localByRemoteId.set(remote.remoteId, unmappedMatch.id);
      continue;
    }

    if (nextLocal.length < maxItems && !remote.done) {
      const newLocal = { id: createId(), text: remote.text, done: false };
      nextLocal.push(newLocal);
      localById.set(newLocal.id, newLocal);
      nextMap[newLocal.id] = { remoteId: remote.remoteId, text: newLocal.text, done: false };
      localByRemoteId.set(remote.remoteId, newLocal.id);
      localChanged = true;
    }
  }

  for (const local of nextLocal) {
    if (!nextMap[local.id] && !local.done && local.text.trim()) {
      toCreateRemote.push({ localId: local.id, text: local.text.trim(), done: false });
    }
  }

  return {
    localItems: nextLocal,
    localChanged,
    syncMap: nextMap,
    toCreateRemote,
    toUpdateRemote,
    toDeleteRemote,
  };
}

function buildAuthUrl(provider, config, { redirectUri, state, codeChallenge, scopes }) {
  const params = new URLSearchParams({
    client_id: config.clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: scopes.join(' '),
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

function createAccountManager({
  userDataDir,
  searchPaths = [],
  encryption,
  openExternal,
  fetchImpl = globalThis.fetch,
  clientConfig: configOverrides = {},
  writeAtomic,
  onUpdate = () => {},
} = {}) {
  const clientConfig = resolveClientConfig(configOverrides, { searchPaths });
  const storePath = path.join(userDataDir, 'accounts.enc.json');
  const syncStatePath = path.join(userDataDir, 'account-sync-state.json');

  let accounts = {};
  let syncState = { taskMaps: { google: {}, googleLists: {} }, listIdMap: {}, dueTasks: [], completedTaskTitles: [], calendarCache: {} };
  let activeAuthAbort = null;
  let refreshInFlight = null;
  let syncInFlight = null;
  let mutationQueue = Promise.resolve();

  function enqueue(fn) {
    const run = mutationQueue.then(fn);
    mutationQueue = run.catch(() => {});
    return run;
  }

  async function atomicWrite(filename, content) {
    if (typeof writeAtomic === 'function') {
      return writeAtomic(filename, content);
    }
    const tmp = `${filename}.tmp.${crypto.randomUUID()}`;
    try {
      await fs.writeFile(tmp, content, { mode: 0o600 });
      await fs.rename(tmp, filename);
    } finally {
      await fs.unlink(tmp).catch(() => {});
    }
  }

  function encryptionAvailable() {
    return Boolean(encryption && typeof encryption.isEncryptionAvailable === 'function' && encryption.isEncryptionAvailable());
  }

  function encryptSecret(plain) {
    if (!plain) return '';
    if (!encryptionAvailable()) {
      throw new Error('OS secure token storage is unavailable on this system.');
    }
    return encryption.encryptString(String(plain)).toString('base64');
  }

  function decryptSecret(encoded) {
    if (!encoded) return '';
    if (!encryptionAvailable()) return '';
    try {
      return encryption.decryptString(Buffer.from(encoded, 'base64'));
    } catch (_) {
      return '';
    }
  }

  async function load() {
    accounts = {};
    try {
      const raw = await fs.readFile(storePath, 'utf8');
      const parsed = JSON.parse(raw);
      const entry = parsed?.google;
      if (entry && typeof entry === 'object' && entry.connected) {
        const accessToken = decryptSecret(entry.accessTokenEnc);
        const refreshToken = decryptSecret(entry.refreshTokenEnc);
        if (accessToken || refreshToken) {
          accounts.google = {
            provider: 'google',
            connected: true,
            accessToken,
            refreshToken,
            expiresAt: Number(entry.expiresAt) || 0,
            scopes: Array.isArray(entry.scopes) ? entry.scopes.filter(s => typeof s === 'string') : [],
            features: normalizeFeatures(entry.features),
            profile: {
              displayName: sanitizeDisplayText(entry.profile?.displayName, 80),
              firstName: sanitizeDisplayText(entry.profile?.firstName, 40),
              email: sanitizeDisplayText(entry.profile?.email, 120),
              avatarDataUrl: typeof entry.profile?.avatarDataUrl === 'string' &&
                /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(entry.profile.avatarDataUrl) &&
                entry.profile.avatarDataUrl.length <= 400000
                ? entry.profile.avatarDataUrl
                : '',
            },
            connectedAt: typeof entry.connectedAt === 'string' ? entry.connectedAt : null,
            lastSyncAt: typeof entry.lastSyncAt === 'string' ? entry.lastSyncAt : null,
            lastBackupAt: typeof entry.lastBackupAt === 'string' ? entry.lastBackupAt : null,
            lastError: '',
          };
        }
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        console.warn('Could not load saved Google account:', err.message);
      }
    }

    try {
      const rawState = await fs.readFile(syncStatePath, 'utf8');
      const parsed = JSON.parse(rawState);
      if (parsed && typeof parsed === 'object') {
        syncState = {
          taskMaps: {
            google: parsed.taskMaps?.google && typeof parsed.taskMaps.google === 'object' ? parsed.taskMaps.google : {},
            googleLists: parsed.taskMaps?.googleLists && typeof parsed.taskMaps.googleLists === 'object' ? parsed.taskMaps.googleLists : {},
          },
          listIdMap: parsed.listIdMap && typeof parsed.listIdMap === 'object' ? parsed.listIdMap : {},
          dueTasks: Array.isArray(parsed.dueTasks) ? parsed.dueTasks : [],
          completedTaskTitles: Array.isArray(parsed.completedTaskTitles)
            ? parsed.completedTaskTitles.filter(t => typeof t === 'string').slice(0, 500)
            : [],
          calendarCache: parsed.calendarCache?.google ? { google: parsed.calendarCache.google } : {},
        };
      }
    } catch (_) {
      syncState = { taskMaps: { google: {}, googleLists: {} }, listIdMap: {}, dueTasks: [], completedTaskTitles: [], calendarCache: {} };
    }
    return getPublicStatus();
  }

  async function persistAccounts() {
    const acc = accounts.google;
    if (!acc || !acc.connected) {
      await fs.unlink(storePath).catch(() => {});
      return;
    }
    const serialized = {
      google: {
        connected: true,
        accessTokenEnc: encryptSecret(acc.accessToken),
        refreshTokenEnc: encryptSecret(acc.refreshToken),
        expiresAt: acc.expiresAt,
        scopes: acc.scopes,
        features: acc.features,
        profile: acc.profile,
        connectedAt: acc.connectedAt,
        lastSyncAt: acc.lastSyncAt,
        lastBackupAt: acc.lastBackupAt,
      },
    };
    await atomicWrite(storePath, JSON.stringify(serialized, null, 2));
  }

  async function persistSyncState() {
    if (!accounts.google?.connected) {
      await fs.unlink(syncStatePath).catch(() => {});
      return;
    }
    await atomicWrite(syncStatePath, JSON.stringify(syncState, null, 2));
  }

  function sanitizeProviderStatus() {
    const configured = Boolean(clientConfig.google?.clientId && clientConfig.google?.clientSecret);
    const acc = accounts.google;
    if (!acc || !acc.connected) {
      return {
        provider: 'google',
        configured,
        connected: false,
        displayName: '',
        firstName: '',
        email: '',
        avatarDataUrl: '',
        features: { ...DEFAULT_FEATURES },
        grantedScopes: [],
        lastSyncAt: null,
        lastBackupAt: null,
        lastError: '',
      };
    }
    return {
      provider: 'google',
      configured,
      connected: true,
      displayName: acc.profile.displayName,
      firstName: acc.profile.firstName,
      email: acc.profile.email,
      avatarDataUrl: acc.profile.avatarDataUrl,
      features: { ...acc.features },
      grantedScopes: [...acc.scopes],
      lastSyncAt: acc.lastSyncAt,
      lastBackupAt: acc.lastBackupAt,
      lastError: acc.lastError || '',
    };
  }

  function getPrimaryAccount() {
    const acc = accounts.google;
    if (!acc || !acc.connected) return null;
    return {
      provider: 'google',
      displayName: acc.profile.displayName,
      firstName: acc.profile.firstName,
      email: acc.profile.email,
      avatarDataUrl: acc.profile.avatarDataUrl,
    };
  }

  function getPublicStatus() {
    return {
      encryptionAvailable: encryptionAvailable(),
      primary: getPrimaryAccount(),
      providers: {
        google: sanitizeProviderStatus(),
      },
    };
  }

  function notify() {
    try { onUpdate(getPublicStatus()); } catch (_) {}
  }

  function timedFetch(url, options = {}) {
    if (options.signal || typeof AbortSignal === 'undefined' || typeof AbortSignal.timeout !== 'function') {
      return fetchImpl(url, options);
    }
    return fetchImpl(url, { ...options, signal: AbortSignal.timeout(API_TIMEOUT_MS) });
  }

  async function exchangeToken(bodyParams) {
    const cfg = clientConfig.google;
    const params = new URLSearchParams(bodyParams);
    params.set('client_id', cfg.clientId);
    if (cfg.clientSecret) {
      params.set('client_secret', cfg.clientSecret);
    }

    const res = await timedFetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      const msg = data.error_description || data.error || `Token request failed (${res.status})`;
      throw new Error(msg);
    }
    return data;
  }

  async function ensureFreshToken({ force = false } = {}) {
    const acc = accounts.google;
    if (!acc || !acc.connected) {
      throw new Error('Google account is not connected.');
    }
    if (!force && acc.accessToken && acc.expiresAt > Date.now() + 60000) {
      return acc.accessToken;
    }
    if (!acc.refreshToken) {
      throw new Error('Your Google session expired. Sign in again in About me.');
    }
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = (async () => {
      let tokenData;
      try {
        tokenData = await exchangeToken({
          grant_type: 'refresh_token',
          refresh_token: acc.refreshToken,
        });
      } catch (err) {
        if (/invalid_grant|revoked|expired/i.test(err?.message || '')) {
          throw new Error('Your Google session expired or was revoked. Disconnect and sign in again in About me.');
        }
        throw err;
      }
      acc.accessToken = tokenData.access_token;
      if (tokenData.refresh_token) acc.refreshToken = tokenData.refresh_token;
      acc.expiresAt = Date.now() + (Number(tokenData.expires_in) || 3600) * 1000;
      if (typeof tokenData.scope === 'string' && tokenData.scope.trim()) {
        acc.scopes = [...new Set([...acc.scopes, ...tokenData.scope.trim().split(/\s+/)])];
      }
      await persistAccounts();
      return acc.accessToken;
    })().finally(() => {
      refreshInFlight = null;
    });
    return refreshInFlight;
  }

  async function apiFetch(url, options = {}) {
    const token = await ensureFreshToken();
    const headers = {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    };
    const res = await timedFetch(url, { ...options, headers });
    if (res.status === 401 && accounts.google?.refreshToken && !options._retried401) {
      const freshToken = await ensureFreshToken({ force: true });
      const retryHeaders = {
        ...(options.headers || {}),
        Authorization: `Bearer ${freshToken}`,
      };
      return timedFetch(url, { ...options, headers: retryHeaders });
    }
    return res;
  }

  async function fetchProfileAndAvatar(accessToken) {
    const infoRes = await timedFetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!infoRes.ok) throw new Error(`Could not read Google profile (${infoRes.status}).`);
    const info = await infoRes.json();
    const displayName = sanitizeDisplayText(info.name || info.email, 80);
    const firstName = extractFirstName(info.given_name, displayName);
    const email = sanitizeDisplayText(info.email, 120);
    let avatarDataUrl = '';
    if (isAllowedAvatarUrl('google', info.picture)) {
      try {
        const photoRes = await timedFetch(info.picture);
        if (photoRes.ok) {
          const contentType = (photoRes.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
          if (/^image\/(?:jpeg|jpg|png|webp|gif)$/.test(contentType)) {
            const buf = Buffer.from(await photoRes.arrayBuffer());
            if (buf.length > 0 && buf.length <= MAX_AVATAR_BYTES) {
              avatarDataUrl = `data:${contentType};base64,${buf.toString('base64')}`;
            }
          }
        }
      } catch (_) {}
    }
    return { displayName, firstName, email, avatarDataUrl };
  }

  async function connect(provider = 'google', rawFeatures = DEFAULT_FEATURES) {
    if (!isValidProvider(provider)) {
      return { success: false, error: 'Unsupported account provider.' };
    }
    const cfg = clientConfig.google;
    if (!cfg || !cfg.clientId || !cfg.clientSecret) {
      return {
        success: false,
        error: 'Google sign-in is not configured in this build.',
      };
    }
    if (!encryptionAvailable()) {
      return {
        success: false,
        error: 'Secure credential storage is unavailable on this computer, so account tokens cannot be saved safely.',
      };
    }

    const features = normalizeFeatures(rawFeatures, accounts.google?.features || DEFAULT_FEATURES);
    const scopes = scopesForFeatures('google', features);
    const { verifier, challenge } = generatePkce();
    const state = crypto.randomBytes(24).toString('base64url');

    if (activeAuthAbort) {
      try { activeAuthAbort.abort(); } catch (_) {}
    }
    const abort = new AbortController();
    activeAuthAbort = abort;

    let callback;
    try {
      callback = await startLoopbackCallback({ expectedState: state, signal: abort.signal });
      const authUrl = buildAuthUrl('google', cfg, {
        redirectUri: callback.redirectUri,
        state,
        codeChallenge: challenge,
        scopes,
      });
      if (!isAllowedAuthOrigin('google', authUrl)) {
        throw new Error('Blocked unexpected sign-in destination.');
      }
      await openExternal(authUrl);
      if (abort.signal.aborted) throw new Error('Sign-in was cancelled.');
      const code = await callback.waitForCode();
      if (abort.signal.aborted) throw new Error('Sign-in was cancelled.');

      const tokenData = await exchangeToken({
        grant_type: 'authorization_code',
        code,
        redirect_uri: callback.redirectUri,
        code_verifier: verifier,
      });

      const grantedScopes = typeof tokenData.scope === 'string' && tokenData.scope.trim()
        ? tokenData.scope.trim().split(/\s+/)
        : scopes;
      const profile = await fetchProfileAndAvatar(tokenData.access_token);

      await enqueue(async () => {
        accounts.google = {
          provider: 'google',
          connected: true,
          accessToken: tokenData.access_token,
          refreshToken: tokenData.refresh_token || accounts.google?.refreshToken || '',
          expiresAt: Date.now() + (Number(tokenData.expires_in) || 3600) * 1000,
          scopes: [...new Set(grantedScopes)],
          features,
          profile,
          connectedAt: accounts.google?.connectedAt || new Date().toISOString(),
          lastSyncAt: accounts.google?.lastSyncAt || null,
          lastBackupAt: accounts.google?.lastBackupAt || null,
          lastError: '',
        };
        await persistAccounts();
      });

      notify();
      return { success: true, status: getPublicStatus() };
    } catch (error) {
      return {
        success: false,
        returnedFromBrowser: Boolean(error?.returnedFromBrowser),
        error: error?.message || 'Sign-in could not be completed.',
      };
    } finally {
      if (callback) callback.close();
      if (activeAuthAbort === abort) activeAuthAbort = null;
    }
  }

  function cancelConnect() {
    if (activeAuthAbort) {
      try { activeAuthAbort.abort(); } catch (_) {}
      activeAuthAbort = null;
    }
  }

  async function disconnect(provider = 'google') {
    if (!isValidProvider(provider)) {
      return { success: false, error: 'Unsupported account provider.' };
    }
    return enqueue(async () => {
      const existing = accounts.google;
      if (existing && (existing.refreshToken || existing.accessToken)) {
        const tokenToRevoke = existing.refreshToken || existing.accessToken;
        await timedFetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokenToRevoke)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        }).catch(() => {});
      }
      delete accounts.google;
      syncState.taskMaps.google = {};
      syncState.taskMaps.googleLists = {};
      syncState.listIdMap = {};
      syncState.dueTasks = [];
      syncState.completedTaskTitles = [];
      delete syncState.calendarCache.google;
      await persistAccounts();
      await persistSyncState();
      notify();
      return { success: true, status: getPublicStatus() };
    });
  }

  async function updateFeatures(provider = 'google', nextFeatures = {}) {
    if (!isValidProvider(provider)) {
      return { success: false, error: 'Unsupported account provider.' };
    }
    const acc = accounts.google;
    if (!acc || !acc.connected) {
      return { success: false, error: 'Google account is not connected.' };
    }
    const normalized = normalizeFeatures(nextFeatures, acc.features);
    // Turning options off or changing options that need no extra scope must never require re-auth.
    const newlyEnabled = {};
    for (const key of FEATURE_KEYS) {
      newlyEnabled[key] = Boolean(normalized[key] && !acc.features?.[key]);
    }
    const granted = new Set((acc.scopes || []).map(canonicalScope));
    const missing = [];
    for (const key of FEATURE_KEYS) {
      if (!newlyEnabled[key]) continue;
      for (const scope of PROVIDER_SCOPES.google[key] || []) {
        if (!granted.has(canonicalScope(scope)) && !missing.includes(scope)) {
          missing.push(scope);
        }
      }
    }
    if (missing.length > 0) {
      return {
        success: false,
        needsReauth: true,
        missingScopes: missing,
        error: 'Enabling this option requires granting an additional permission.',
      };
    }
    return enqueue(async () => {
      acc.features = normalized;
      if (!normalized.calendar) delete syncState.calendarCache.google;
      await persistAccounts();
      await persistSyncState();
      notify();
      return { success: true, status: getPublicStatus() };
    });
  }

  function completedSyncedTaskTitles() {
    const titles = new Set();
    const collect = map => {
      if (!map || typeof map !== 'object') return;
      for (const entry of Object.values(map)) {
        if (entry && entry.done && typeof entry.text === 'string' && entry.text.trim()) {
          titles.add(entry.text.trim().toLowerCase());
        }
      }
    };
    collect(syncState.taskMaps?.google);
    if (syncState.taskMaps?.googleLists && typeof syncState.taskMaps.googleLists === 'object') {
      for (const listMap of Object.values(syncState.taskMaps.googleLists)) collect(listMap);
    }
    if (Array.isArray(syncState.completedTaskTitles)) {
      for (const title of syncState.completedTaskTitles) {
        if (typeof title === 'string' && title.trim()) titles.add(title.trim().toLowerCase());
      }
    }
    return titles;
  }

  async function fetchGoogleCalendarEvents({ startIso, endIso }) {
    const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(startIso)}&timeMax=${encodeURIComponent(endIso)}&singleEvents=true&orderBy=startTime&maxResults=30`;
    const res = await apiFetch(url);
    if (!res.ok) throw new Error(`Google Calendar request failed (${res.status}).`);
    const data = await res.json();
    const completedTasks = completedSyncedTaskTitles();
    return (Array.isArray(data.items) ? data.items : [])
      .filter(ev => {
        if (ev.status === 'cancelled') return false;
        if (ev.eventType === 'task') return false;
        const summary = sanitizeDisplayText(ev.summary || '', 200).toLowerCase();
        // Google Calendar mirrors timed Google Tasks as 30-min blocks; hide them once the task is completed.
        if (summary && completedTasks.has(summary)) {
          const startMs = Date.parse(ev.start?.dateTime || '');
          const endMs = Date.parse(ev.end?.dateTime || '');
          if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs - startMs === 30 * 60000) {
            return false;
          }
        }
        return true;
      })
      .map(ev => ({
        id: String(ev.id || ''),
        provider: 'google',
        title: sanitizeDisplayText(ev.summary || '(No title)', 200),
        start: ev.start?.dateTime || (ev.start?.date ? `${ev.start.date}T00:00:00` : ''),
        end: ev.end?.dateTime || (ev.end?.date ? `${ev.end.date}T23:59:59` : ''),
        allDay: Boolean(ev.start?.date && !ev.start?.dateTime),
        location: sanitizeDisplayText(ev.location || '', 120),
      }))
      .filter(ev => ev.start);
  }

  async function getCalendarEvents({ days = 7, refresh = true } = {}) {
    const clampedDays = Number.isInteger(days) && days >= 1 && days <= 30 ? days : 7;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + clampedDays * 86400000 - 1);

    const calConnected = Boolean(accounts.google?.connected && accounts.google.features.calendar);
    const tasksConnected = Boolean(accounts.google?.connected && accounts.google.features.tasks);
    const dueTasks = tasksConnected && Array.isArray(syncState.dueTasks) ? [...syncState.dueTasks] : [];

    if (!calConnected) {
      return { success: true, connected: false, tasksConnected, events: [], dueTasks };
    }

    const errors = [];
    let events = [];
    try {
      if (refresh) {
        events = await fetchGoogleCalendarEvents({ startIso: start.toISOString(), endIso: end.toISOString() });
        syncState.calendarCache.google = { updatedAt: new Date().toISOString(), items: events };
        accounts.google.lastError = '';
        await persistSyncState().catch(() => {});
      } else if (Array.isArray(syncState.calendarCache.google?.items)) {
        const minMs = start.getTime();
        const maxMs = end.getTime();
        events = syncState.calendarCache.google.items.filter(ev => {
          const ts = Date.parse(ev.start);
          return Number.isFinite(ts) && ts >= minMs && ts <= maxMs;
        });
      }
    } catch (err) {
      accounts.google.lastError = err.message;
      errors.push({ provider: 'google', error: err.message });
      if (Array.isArray(syncState.calendarCache.google?.items)) {
        events = [...syncState.calendarCache.google.items];
      }
    }

    events.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    return {
      success: true,
      connected: true,
      tasksConnected,
      events,
      dueTasks,
      errors,
    };
  }

  async function createCalendarEvent({ title, dateTime, durationMinutes = 60 } = {}) {
    const startDate = new Date(dateTime);
    if (!Number.isFinite(startDate.getTime())) {
      return { success: false, handled: false, error: 'Invalid date/time.' };
    }
    if (!accounts.google?.connected || !accounts.google.features.calendar) {
      return { success: false, handled: false };
    }

    const endDate = new Date(startDate.getTime() + durationMinutes * 60000);
    const safeTitle = sanitizeDisplayText(title, 200) || 'Event';

    try {
      const res = await apiFetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          summary: safeTitle,
          start: { dateTime: startDate.toISOString() },
          end: { dateTime: endDate.toISOString() },
        }),
      });
      if (!res.ok) throw new Error(`Google Calendar could not save the event (${res.status}).`);
      const created = await res.json().catch(() => ({}));
      return { success: true, handled: true, provider: 'google', eventId: created.id || '' };
    } catch (error) {
      return { success: false, handled: true, provider: 'google', error: error.message };
    }
  }

  async function deleteCalendarEvent({ eventId } = {}) {
    const safeId = typeof eventId === 'string' ? eventId.trim() : '';
    if (!safeId || safeId.length > 256 || /[\\/]/.test(safeId) || /[\0-\x1f\x7f]/.test(safeId)) {
      return { success: false, error: 'Invalid calendar event.' };
    }
    if (!accounts.google?.connected || !accounts.google.features.calendar) {
      return { success: false, error: 'Google Calendar is not connected.' };
    }
    try {
      const res = await apiFetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(safeId)}`, {
        method: 'DELETE',
      });
      if (!res.ok && res.status !== 204 && res.status !== 404 && res.status !== 410) {
        throw new Error(`Google Calendar could not delete the event (${res.status}).`);
      }
      if (Array.isArray(syncState.calendarCache.google?.items)) {
        syncState.calendarCache.google.items = syncState.calendarCache.google.items.filter(ev => ev.id !== safeId);
        await persistSyncState().catch(() => {});
      }
      return { success: true, eventId: safeId };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  async function syncSingleGoogleTaskList(remoteListId, listTitle, localItems, existingSyncMap, dueCollector, completedCollector) {
    const encodedId = remoteListId === '@default' ? '@default' : encodeURIComponent(remoteListId);
    const tasksRes = await apiFetch(`https://tasks.googleapis.com/tasks/v1/lists/${encodedId}/tasks?showCompleted=true&showHidden=false&maxResults=100`);
    if (!tasksRes.ok) throw new Error(`Google Tasks request failed (${tasksRes.status}).`);
    const tasksData = await tasksRes.json();
    const rawItems = (Array.isArray(tasksData.items) ? tasksData.items : []).filter(item => !item.deleted);
    const remoteItems = rawItems.map(item => {
      const done = item.status === 'completed';
      const text = sanitizeDisplayText(item.title || '', 512);
      if (done && text && completedCollector) {
        completedCollector.add(text.toLowerCase());
      }
      if (!done && text && typeof item.due === 'string' && Number.isFinite(Date.parse(item.due)) && Array.isArray(dueCollector)) {
        dueCollector.push({
          id: String(item.id),
          listName: sanitizeDisplayText(listTitle || 'Tasks', 80),
          title: text,
          due: item.due,
        });
      }
      return {
        remoteId: String(item.id),
        text,
        done,
      };
    });

    const merged = mergeTasks({
      localItems,
      remoteItems,
      syncMap: existingSyncMap || {},
    });

    for (const item of merged.toCreateRemote) {
      const createRes = await apiFetch(`https://tasks.googleapis.com/tasks/v1/lists/${encodedId}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: item.text, status: item.done ? 'completed' : 'needsAction' }),
      });
      if (createRes.ok) {
        const created = await createRes.json().catch(() => null);
        if (created?.id) {
          merged.syncMap[item.localId] = { remoteId: String(created.id), text: item.text, done: item.done };
        }
      }
    }

    for (const item of merged.toUpdateRemote) {
      await apiFetch(`https://tasks.googleapis.com/tasks/v1/lists/${encodedId}/tasks/${encodeURIComponent(item.remoteId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: item.text, status: item.done ? 'completed' : 'needsAction' }),
      }).catch(() => {});
    }

    for (const item of merged.toDeleteRemote) {
      await apiFetch(`https://tasks.googleapis.com/tasks/v1/lists/${encodedId}/tasks/${encodeURIComponent(item.remoteId)}`, {
        method: 'DELETE',
      }).catch(() => {});
    }

    return {
      localItems: merged.localItems,
      localChanged: merged.localChanged,
      syncMap: merged.syncMap,
      pushed: merged.toCreateRemote.length + merged.toUpdateRemote.length + merged.toDeleteRemote.length,
    };
  }

  async function syncGoogleTasks({ getNotebook, saveNotebook, getLocalTodos, saveLocalTodos }) {
    const dueCollector = [];
    const completedCollector = new Set();
    let remoteLists = [];
    try {
      const listsRes = await apiFetch('https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=25');
      if (listsRes.ok) {
        const listsData = await listsRes.json();
        if (Array.isArray(listsData.items)) {
          remoteLists = listsData.items.filter(l => l && typeof l.id === 'string');
        }
      }
    } catch (_) {}

    // Fallback when /users/@me/lists is unavailable or in simple mocks: sync @default only.
    if (!remoteLists.length || typeof getNotebook !== 'function' || typeof saveNotebook !== 'function') {
      const localItems = typeof getNotebook === 'function'
        ? (Array.isArray(getNotebook()?.todos) ? getNotebook().todos : [])
        : (typeof getLocalTodos === 'function' ? getLocalTodos() : []);
      const res = await syncSingleGoogleTaskList('@default', 'Tasks', localItems, syncState.taskMaps.google, dueCollector, completedCollector);
      syncState.taskMaps.google = res.syncMap;
      syncState.dueTasks = dueCollector.sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
      syncState.completedTaskTitles = [...completedCollector].slice(0, 500);
      if (res.localChanged) {
        if (typeof saveNotebook === 'function' && typeof getNotebook === 'function') {
          await saveNotebook({ ...getNotebook(), todos: res.localItems });
        } else if (typeof saveLocalTodos === 'function') {
          await saveLocalTodos(res.localItems);
        }
      }
      return { localChanged: res.localChanged, pushed: res.pushed };
    }

    const currentNotebook = getNotebook();
    const nextNotebook = {
      ...currentNotebook,
      todos: Array.isArray(currentNotebook.todos) ? currentNotebook.todos.map(t => ({ ...t })) : [],
      lists: Array.isArray(currentNotebook.lists) ? currentNotebook.lists.map(l => ({ ...l, items: Array.isArray(l.items) ? l.items.map(i => ({ ...i })) : [] })) : [],
    };
    const reservedNames = new Set(['tasks', 'task', 'to do', 'to-do', 'todo']);
    const normalizeListKey = name => String(name || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

    let anyLocalChanged = false;
    let totalPushed = 0;

    // 1. Primary Google Task list -> notebook.todos ("Tasks")
    const primaryList = remoteLists[0];
    const primaryRes = await syncSingleGoogleTaskList(
      primaryList.id,
      primaryList.title || 'Tasks',
      nextNotebook.todos,
      syncState.taskMaps.google,
      dueCollector,
      completedCollector
    );
    syncState.taskMaps.google = primaryRes.syncMap;
    if (primaryRes.localChanged) {
      nextNotebook.todos = primaryRes.localItems;
      anyLocalChanged = true;
    }
    totalPushed += primaryRes.pushed;

    // 2. Additional Google Task lists -> notebook.lists (2-way list creation, sync, and deletion, up to 20 total)
    syncState.taskMaps.googleLists = syncState.taskMaps.googleLists || {};
    syncState.listIdMap = syncState.listIdMap || {};
    const remoteSecondary = remoteLists.slice(1);
    const remoteSecondaryIds = new Set(remoteSecondary.map(l => l.id));
    const localListById = new Map(nextNotebook.lists.map(l => [l.id, l]));

    // 2a. Detect locally deleted named lists -> delete on Google Tasks
    const deletedRemoteListIds = new Set();
    for (const [remoteListId, localListId] of Object.entries({ ...syncState.listIdMap })) {
      if (!localListById.has(localListId)) {
        deletedRemoteListIds.add(remoteListId);
        delete syncState.listIdMap[remoteListId];
        delete syncState.taskMaps.googleLists[remoteListId];
        await apiFetch(`https://tasks.googleapis.com/tasks/v1/users/@me/lists/${encodeURIComponent(remoteListId)}`, {
          method: 'DELETE',
        }).catch(() => {});
        totalPushed++;
      }
    }

    // 2b. Detect remotely deleted named lists -> remove locally
    for (const [remoteListId, localListId] of Object.entries({ ...syncState.listIdMap })) {
      if (!remoteSecondaryIds.has(remoteListId)) {
        const idx = nextNotebook.lists.findIndex(l => l.id === localListId);
        if (idx >= 0) {
          nextNotebook.lists.splice(idx, 1);
          localListById.delete(localListId);
          anyLocalChanged = true;
        }
        delete syncState.listIdMap[remoteListId];
        delete syncState.taskMaps.googleLists[remoteListId];
      }
    }

    // 2c. Reconcile existing remote named lists into local lists
    const mappedLocalListIds = new Set();
    for (const remoteList of remoteSecondary) {
      if (deletedRemoteListIds.has(remoteList.id)) continue;
      const rawTitle = sanitizeDisplayText(remoteList.title || '', 80);
      if (!rawTitle) continue;
      let safeTitle = rawTitle;
      if (reservedNames.has(normalizeListKey(safeTitle))) {
        safeTitle = `${rawTitle} (Google)`.slice(0, 80);
      }

      const mappedLocalListId = syncState.listIdMap[remoteList.id];
      let targetList = (mappedLocalListId && nextNotebook.lists.find(l => l.id === mappedLocalListId)) ||
        nextNotebook.lists.find(l => normalizeListKey(l.name) === normalizeListKey(safeTitle));

      if (!targetList) {
        if (nextNotebook.lists.length >= 20) continue;
        targetList = { id: crypto.randomUUID(), name: safeTitle, items: [] };
        nextNotebook.lists.push(targetList);
        localListById.set(targetList.id, targetList);
        anyLocalChanged = true;
      }
      syncState.listIdMap[remoteList.id] = targetList.id;
      mappedLocalListIds.add(targetList.id);

      const listRes = await syncSingleGoogleTaskList(
        remoteList.id,
        targetList.name,
        targetList.items,
        syncState.taskMaps.googleLists[remoteList.id],
        dueCollector,
        completedCollector
      );
      syncState.taskMaps.googleLists[remoteList.id] = listRes.syncMap;
      if (listRes.localChanged) {
        targetList.items = listRes.localItems;
        anyLocalChanged = true;
      }
      totalPushed += listRes.pushed;
    }

    // 2d. Push newly created local Cortana named lists to Google Tasks
    for (const localList of nextNotebook.lists) {
      if (mappedLocalListIds.has(localList.id)) continue;
      const createListRes = await apiFetch('https://tasks.googleapis.com/tasks/v1/users/@me/lists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: localList.name }),
      }).catch(() => null);
      if (!createListRes || !createListRes.ok) continue;
      const createdList = await createListRes.json().catch(() => null);
      if (!createdList?.id) continue;
      const newRemoteListId = String(createdList.id);
      syncState.listIdMap[newRemoteListId] = localList.id;
      mappedLocalListIds.add(localList.id);
      const listRes = await syncSingleGoogleTaskList(
        newRemoteListId,
        localList.name,
        localList.items,
        {},
        dueCollector,
        completedCollector
      );
      syncState.taskMaps.googleLists[newRemoteListId] = listRes.syncMap;
      totalPushed += 1 + listRes.pushed;
    }

    syncState.dueTasks = dueCollector.sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
    syncState.completedTaskTitles = [...completedCollector].slice(0, 500);
    if (anyLocalChanged) {
      await saveNotebook(nextNotebook);
    }
    return { localChanged: anyLocalChanged, pushed: totalPushed };
  }

  async function syncNow({ getNotebook, saveNotebook, getLocalTodos, saveLocalTodos } = {}) {
    if (!accounts.google?.connected) {
      return { success: false, error: 'No connected Google account to sync.' };
    }
    if (syncInFlight) return syncInFlight;

    syncInFlight = (async () => {
      const summary = { synced: [], errors: [], localTodosChanged: false };
      try {
        if (accounts.google.features.tasks && ((typeof getNotebook === 'function' && typeof saveNotebook === 'function') || (typeof getLocalTodos === 'function' && typeof saveLocalTodos === 'function'))) {
          const taskResult = await syncGoogleTasks({ getNotebook, saveNotebook, getLocalTodos, saveLocalTodos });
          if (taskResult.localChanged) summary.localTodosChanged = true;
        }
        if (accounts.google.features.calendar) {
          const start = new Date();
          start.setHours(0, 0, 0, 0);
          const end = new Date(start.getTime() + 14 * 86400000 - 1);
          const items = await fetchGoogleCalendarEvents({ startIso: start.toISOString(), endIso: end.toISOString() });
          syncState.calendarCache.google = { updatedAt: new Date().toISOString(), items };
        }
        accounts.google.lastSyncAt = new Date().toISOString();
        accounts.google.lastError = '';
        summary.synced.push('google');
      } catch (err) {
        accounts.google.lastError = err.message;
        summary.errors.push({ provider: 'google', error: err.message });
      }

      await persistAccounts().catch(() => {});
      await persistSyncState().catch(() => {});
      notify();

      return {
        success: summary.errors.length === 0,
        ...summary,
        error: summary.errors[0]?.error || '',
        status: getPublicStatus(),
      };
    })().finally(() => {
      syncInFlight = null;
    });
    return syncInFlight;
  }

  async function uploadAppDataJson(filename, payload) {
    const jsonText = JSON.stringify(payload, null, 2);
    const q = encodeURIComponent(`name='${filename}' and trashed=false`);
    const listRes = await apiFetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&orderBy=modifiedTime%20desc&fields=files(id,name,modifiedTime)`);
    if (!listRes.ok) throw new Error(`Google Drive backup lookup failed (${listRes.status}).`);
    const listData = await listRes.json();
    const files = Array.isArray(listData.files) ? listData.files : [];
    const existingId = files[0]?.id ? files[0].id : null;

    if (existingId) {
      const patchRes = await apiFetch(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingId)}?uploadType=media`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: jsonText,
      });
      if (!patchRes.ok) throw new Error(`Google Drive backup update failed (${patchRes.status}).`);
      for (const dup of files.slice(1)) {
        if (dup?.id) {
          await apiFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(dup.id)}`, {
            method: 'DELETE',
          }).catch(() => {});
        }
      }
    } else {
      const boundary = `cortana_${crypto.randomUUID().replace(/-/g, '')}`;
      const metadata = JSON.stringify({ name: filename, parents: ['appDataFolder'] });
      const multipartBody =
        `--${boundary}\r\n` +
        `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${metadata}\r\n` +
        `--${boundary}\r\n` +
        `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${jsonText}\r\n` +
        `--${boundary}--`;
      const createRes = await apiFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: multipartBody,
      });
      if (!createRes.ok) throw new Error(`Google Drive backup upload failed (${createRes.status}).`);
    }
  }

  async function downloadAppDataJson(filename, notFoundMessage) {
    const q = encodeURIComponent(`name='${filename}' and trashed=false`);
    const listRes = await apiFetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&orderBy=modifiedTime%20desc&fields=files(id,name,modifiedTime)`);
    if (!listRes.ok) throw new Error(`Google Drive backup lookup failed (${listRes.status}).`);
    const listData = await listRes.json();
    const fileId = Array.isArray(listData.files) && listData.files[0]?.id ? listData.files[0].id : null;
    if (!fileId) {
      return { success: false, notFound: true, error: notFoundMessage };
    }
    const dlRes = await apiFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`);
    if (!dlRes.ok) throw new Error(`Google Drive restore failed (${dlRes.status}).`);
    const raw = await dlRes.json();
    return { success: true, backup: raw };
  }

  async function uploadSettingsBackup(provider = 'google', backupPayload) {
    if (!isValidProvider(provider) || !accounts.google?.connected) {
      return { success: false, error: 'Google account is not connected.' };
    }
    if (!accounts.google.features.cloudBackup) {
      return { success: false, error: 'Cloud settings backup is turned off for this account.' };
    }
    try {
      await uploadAppDataJson(BACKUP_FILENAME, backupPayload);
      accounts.google.lastBackupAt = new Date().toISOString();
      accounts.google.lastError = '';
      await persistAccounts();
      notify();
      return { success: true, lastBackupAt: accounts.google.lastBackupAt, status: getPublicStatus() };
    } catch (error) {
      accounts.google.lastError = error.message;
      notify();
      return { success: false, error: error.message };
    }
  }

  async function downloadSettingsBackup(provider = 'google') {
    if (!isValidProvider(provider) || !accounts.google?.connected) {
      return { success: false, error: 'Google account is not connected.' };
    }
    if (!accounts.google.features.cloudBackup) {
      return { success: false, error: 'Cloud settings backup is turned off for this account.' };
    }
    try {
      return await downloadAppDataJson(BACKUP_FILENAME, 'No settings backup was found in your Google Drive app data yet.');
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  async function uploadCollectionsBackup(provider = 'google', backupPayload) {
    if (!isValidProvider(provider) || !accounts.google?.connected) {
      return { success: false, error: 'Google account is not connected.' };
    }
    if (!accounts.google.features.collectionsBackup) {
      return { success: false, error: 'Collections backup is turned off for this account.' };
    }
    try {
      await uploadAppDataJson(COLLECTIONS_BACKUP_FILENAME, backupPayload);
      accounts.google.lastBackupAt = new Date().toISOString();
      accounts.google.lastError = '';
      await persistAccounts();
      notify();
      return { success: true, lastBackupAt: accounts.google.lastBackupAt, status: getPublicStatus() };
    } catch (error) {
      accounts.google.lastError = error.message;
      notify();
      return { success: false, error: error.message };
    }
  }

  async function downloadCollectionsBackup(provider = 'google') {
    if (!isValidProvider(provider) || !accounts.google?.connected) {
      return { success: false, error: 'Google account is not connected.' };
    }
    if (!accounts.google.features.collectionsBackup) {
      return { success: false, error: 'Collections backup is turned off for this account.' };
    }
    try {
      return await downloadAppDataJson(COLLECTIONS_BACKUP_FILENAME, 'No Collections backup was found in your Google Drive app data yet.');
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  return {
    load,
    getPublicStatus,
    isConnecting: () => Boolean(activeAuthAbort),
    connect,
    cancelConnect,
    disconnect,
    updateFeatures,
    getCalendarEvents,
    createCalendarEvent,
    deleteCalendarEvent,
    syncNow,
    uploadSettingsBackup,
    downloadSettingsBackup,
    uploadCollectionsBackup,
    downloadCollectionsBackup,
  };
}

module.exports = {
  PROVIDERS,
  FEATURE_KEYS,
  DEFAULT_FEATURES,
  DEFAULT_CLIENT_CONFIG,
  PROVIDER_SCOPES,
  BACKUP_FILENAME,
  COLLECTIONS_BACKUP_FILENAME,
  isValidProvider,
  normalizeFeatures,
  scopesForFeatures,
  missingScopesForFeatures,
  extractFirstName,
  generatePkce,
  readGoogleOAuthJsonFile,
  resolveClientConfig,
  isAllowedAvatarUrl,
  buildAuthUrl,
  mergeTasks,
  createAccountManager,
};
