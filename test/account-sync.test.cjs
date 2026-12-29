'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { URL } = require('node:url');

const {
  CLOUD_BACKUP_VERSION,
  ALLOWLISTED_SETTINGS_KEYS,
  buildCloudBackup,
  sanitizeRestoredBackup,
  buildCollectionsBackup,
  sanitizeRestoredCollections,
  mergeCollections,
} = require('../lib/account-backup');

const {
  scopesForFeatures,
  missingScopesForFeatures,
  extractFirstName,
  isAllowedAvatarUrl,
  readGoogleOAuthJsonFile,
  resolveClientConfig,
  mergeTasks,
  createAccountManager,
} = require('../lib/account-sync');
const { route } = require('./helpers/command-route.cjs');

function fakeEncryption(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: text => Buffer.from(`ENC::${text}`, 'utf8'),
    decryptString: buf => {
      const s = Buffer.from(buf).toString('utf8');
      if (!s.startsWith('ENC::')) throw new Error('bad cipher');
      return s.slice(5);
    },
  };
}

function jsonResponse(body, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: name => headers[name.toLowerCase()] || (name.toLowerCase() === 'content-type' ? 'application/json' : null),
    },
    json: async () => body,
    arrayBuffer: async () => Buffer.from(JSON.stringify(body)),
  };
}

function binaryResponse(buf, contentType = 'image/png', status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: name => (name.toLowerCase() === 'content-type' ? contentType : null),
    },
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  };
}

function httpGet(rawUrl) {
  return new Promise((resolve, reject) => {
    http.get(rawUrl, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
}

test('buildCloudBackup includes allowlisted settings and excludes secrets/local hardware paths', () => {
  const settings = {
    themeColor: '#c50f1f',
    orbSkin: 'miantuan',
    ttsEngine: 'edge',
    pitch: 1.1,
    rate: 0.95,
    openaiApiKey: 'sk-secret-never-upload',
    aiEnabled: true,
    aiApiUrl: 'http://localhost:11434/v1/chat/completions',
    customActions: [{ trigger: 'deploy', actions: [{ type: 'command', value: 'secret.cmd' }] }],
    speechInputDeviceId: 'hw-mic-123',
    speakerDeviceId: 'hw-spk-456',
    speechModelDir: 'D:\\models',
    openAtLogin: true,
  };
  const notebook = {
    profile: { name: 'Bluey', home: '123 Secret St', work: 'Office', weatherCity: 'Brisbane' },
    notes: 'Private notes stay local',
  };

  const payload = buildCloudBackup(settings, notebook, { appVersion: '9.7.0', updatedAt: '2026-12-28T00:00:00.000Z' });
  assert.equal(payload.version, CLOUD_BACKUP_VERSION);
  assert.equal(payload.settings.themeColor, '#c50f1f');
  assert.equal(payload.settings.orbSkin, 'miantuan');
  assert.equal(payload.profile.name, 'Bluey');
  assert.equal(payload.profile.weatherCity, 'Brisbane');
  assert.equal('home' in payload.profile, false);
  assert.equal('notes' in payload, false);
  for (const forbidden of ['openaiApiKey', 'aiEnabled', 'aiApiUrl', 'customActions', 'speechInputDeviceId', 'speakerDeviceId', 'speechModelDir', 'openAtLogin']) {
    assert.equal(Object.hasOwn(payload.settings, forbidden), false, `expected ${forbidden} to be excluded`);
  }
  assert.ok(ALLOWLISTED_SETTINGS_KEYS.includes('themeColor'));
});

test('sanitizeRestoredBackup validates types and drops tampered or unknown keys', () => {
  const tampered = {
    version: 1,
    updatedAt: '2026-12-28T10:00:00.000Z',
    settings: {
      themeColor: '#0078D7',
      orbSkin: 'cortana',
      pitch: 1.5,
      rate: 99,
      ttsEngine: 'invalid-engine',
      reminderSound: '../evil.exe',
      language: 'es',
      openaiApiKey: 'injected-key',
      customActions: [{ trigger: 'pwn' }],
    },
    profile: {
      name: 'Bluey',
      weatherCity: 'Chicago',
      home: 'ignored',
    },
  };

  const result = sanitizeRestoredBackup(tampered);
  assert.equal(result.valid, true);
  assert.deepEqual(result.settingsPatch, {
    themeColor: '#0078d7',
    orbSkin: 'cortana',
    pitch: 1.5,
    language: 'es',
  });
  assert.deepEqual(result.profilePatch, {
    name: 'Bluey',
    weatherCity: 'Chicago',
  });

  assert.equal(sanitizeRestoredBackup({ version: 99, settings: {} }).valid, false);
  assert.equal(sanitizeRestoredBackup(null).valid, false);
});

test('scopesForFeatures and missingScopesForFeatures request only selected opt-in permissions', () => {
  const googleMinimal = scopesForFeatures('google', { calendar: false, tasks: false, autoSync: true, cloudBackup: false, collectionsBackup: false });
  assert.deepEqual(googleMinimal, ['openid', 'profile', 'email']);

  const googleCalOnly = scopesForFeatures('google', { calendar: true, tasks: false, autoSync: true, cloudBackup: false, collectionsBackup: false });
  assert.equal(googleCalOnly.includes('https://www.googleapis.com/auth/calendar.events'), true);
  assert.equal(googleCalOnly.includes('https://www.googleapis.com/auth/tasks'), false);
  assert.equal(googleCalOnly.includes('https://www.googleapis.com/auth/drive.appdata'), false);

  const missing = missingScopesForFeatures('google', { calendar: true, tasks: false, autoSync: true, cloudBackup: true, collectionsBackup: false }, googleCalOnly);
  assert.deepEqual(missing, ['https://www.googleapis.com/auth/drive.appdata']);

  const collectionsScope = scopesForFeatures('google', { calendar: false, tasks: false, autoSync: false, cloudBackup: false, collectionsBackup: true });
  assert.equal(collectionsScope.includes('https://www.googleapis.com/auth/drive.appdata'), true);
  assert.deepEqual(
    missingScopesForFeatures('google', { calendar: false, tasks: false, autoSync: true, cloudBackup: true, collectionsBackup: true }, collectionsScope),
    []
  );

  // Google's token endpoint expands short "profile"/"email" into full userinfo URLs.
  const googleExpanded = [
    'openid',
    'https://www.googleapis.com/auth/userinfo.profile',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/calendar.events',
  ];
  assert.deepEqual(
    missingScopesForFeatures('google', { calendar: true, tasks: false, autoSync: true, cloudBackup: false, collectionsBackup: false }, googleExpanded),
    []
  );
});

test('collections backup builds, validates, and merges without duplicating items', () => {
  const local = [
    {
      id: 'col-1',
      name: 'Recipes',
      category: 'recipes',
      items: [
        { id: 'it-1', title: 'Banana bread', url: 'https://example.com/banana', note: 'Use ripe bananas' },
      ],
    },
  ];
  const payload = buildCollectionsBackup({ collections: local }, { appVersion: '9.7.0', updatedAt: '2026-12-28T12:00:00.000Z' });
  assert.equal(payload.version, CLOUD_BACKUP_VERSION);
  assert.equal(payload.collections.length, 1);

  const valid = sanitizeRestoredCollections(payload);
  assert.equal(valid.valid, true);
  assert.equal(valid.collections[0].name, 'Recipes');

  assert.equal(sanitizeRestoredCollections({ version: 1, collections: [{ id: '', name: '' }] }).valid, false);
  assert.equal(sanitizeRestoredCollections({ version: 99, collections: [] }).valid, false);

  const remote = [
    {
      id: 'col-other-id',
      name: 'recipes',
      category: 'recipes',
      items: [
        { id: 'it-dup', title: 'banana bread', url: 'https://example.com/banana' },
        { id: 'it-2', title: 'Sourdough', url: 'https://example.com/sourdough' },
      ],
    },
    {
      id: 'col-2',
      name: 'Reading',
      category: 'books',
      items: [
        { id: 'it-3', title: 'Dune', note: 'Sci-fi classic' },
      ],
    },
  ];
  const merged = mergeCollections(local, remote);
  assert.equal(merged.changed, true);
  assert.equal(merged.collections.length, 2);
  assert.deepEqual(merged.collections[0].items.map(i => i.title), ['Banana bread', 'Sourdough']);
  assert.equal(merged.collections[1].name, 'Reading');
});

test('readGoogleOAuthJsonFile and resolveClientConfig read Google Desktop JSON and require secret', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-oauth-json-'));
  try {
    const filePath = path.join(dir, 'google-oauth.json');
    await fs.writeFile(filePath, JSON.stringify({
      installed: {
        client_id: 'file-client-id.apps.googleusercontent.com',
        client_secret: 'file-client-secret',
      },
    }), 'utf8');

    const parsed = readGoogleOAuthJsonFile(filePath);
    assert.deepEqual(parsed, {
      clientId: 'file-client-id.apps.googleusercontent.com',
      clientSecret: 'file-client-secret',
    });

    const resolved = resolveClientConfig({}, { searchPaths: [dir] });
    assert.equal(resolved.google.clientId, 'file-client-id.apps.googleusercontent.com');
    assert.equal(resolved.google.clientSecret, 'file-client-secret');

    const missingSecretMgr = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(true),
      clientConfig: { google: { clientId: 'only-id', clientSecret: '' } },
    });
    assert.equal(missingSecretMgr.getPublicStatus().providers.google.configured, false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('extractFirstName and isAllowedAvatarUrl sanitize untrusted profile inputs', () => {
  assert.equal(extractFirstName('Bluey', 'Bluey Heeler'), 'Bluey');
  assert.equal(extractFirstName('', 'Bingo Heeler'), 'Bingo');
  assert.equal(extractFirstName('A\u0000lice\nBob', ''), 'AliceBob');

  assert.equal(isAllowedAvatarUrl('google', 'https://lh3.googleusercontent.com/a/avatar=s96-c'), true);
  assert.equal(isAllowedAvatarUrl('google', 'http://lh3.googleusercontent.com/a/avatar'), false);
  assert.equal(isAllowedAvatarUrl('google', 'https://evil.example.com/a.png'), false);
  assert.equal(isAllowedAvatarUrl('microsoft', 'https://lh3.googleusercontent.com/a/avatar'), false);
});

test('mergeTasks reconciles local and remote tasks without duplicating matches', () => {
  const merged = mergeTasks({
    localItems: [
      { id: 'l1', text: 'Buy milk', done: false },
      { id: 'l2', text: 'Walk dog', done: true },
      { id: 'l3', text: 'Local only task', done: false },
    ],
    remoteItems: [
      { remoteId: 'r1', text: 'buy milk', done: false },
      { remoteId: 'r2', text: 'Walk dog', done: false },
      { remoteId: 'r3', text: 'Call dentist', done: false },
    ],
    syncMap: {
      l2: { remoteId: 'r2', text: 'Walk dog', done: false },
    },
    createId: () => 'l-new-1',
  });

  assert.equal(merged.localChanged, true);
  assert.equal(merged.localItems.length, 4);
  assert.equal(merged.localItems.some(i => i.text === 'Call dentist' && i.id === 'l-new-1'), true);
  assert.equal(merged.syncMap.l1.remoteId, 'r1');
  assert.deepEqual(merged.toUpdateRemote, [{ localId: 'l2', remoteId: 'r2', text: 'Walk dog', done: true }]);
  assert.deepEqual(merged.toCreateRemote, [{ localId: 'l3', text: 'Local only task', done: false }]);
  assert.deepEqual(merged.toDeleteRemote, []);

  // Local deletion propagates to remote and does not resurrect the deleted task
  const afterLocalDelete = mergeTasks({
    localItems: [{ id: 'l1', text: 'Buy milk', done: false }],
    remoteItems: [
      { remoteId: 'r1', text: 'Buy milk', done: false },
      { remoteId: 'r2', text: 'Walk dog', done: false },
    ],
    syncMap: {
      l1: { remoteId: 'r1', text: 'Buy milk', done: false },
      l2: { remoteId: 'r2', text: 'Walk dog', done: false },
    },
  });
  assert.deepEqual(afterLocalDelete.toDeleteRemote, [{ localId: 'l2', remoteId: 'r2' }]);
  assert.equal(afterLocalDelete.localItems.some(i => i.text === 'Walk dog'), false);

  // Remote deletion removes previously synced local task
  const afterRemoteDelete = mergeTasks({
    localItems: [
      { id: 'l1', text: 'Buy milk', done: false },
      { id: 'l2', text: 'Walk dog', done: false },
    ],
    remoteItems: [{ remoteId: 'r1', text: 'Buy milk', done: false }],
    syncMap: {
      l1: { remoteId: 'r1', text: 'Buy milk', done: false },
      l2: { remoteId: 'r2', text: 'Walk dog', done: false },
    },
  });
  assert.equal(afterRemoteDelete.localChanged, true);
  assert.deepEqual(afterRemoteDelete.localItems.map(i => i.id), ['l1']);
});

test('createAccountManager completes PKCE loopback connect, encrypts tokens, syncs, backs up, and disconnects', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-account-test-'));
  try {
    let driveStoredJson = null;
    let revokedToken = null;
    const createdEvents = [];

    const mockFetch = async (rawUrl, options = {}) => {
      const url = String(rawUrl);
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResponse({
          access_token: 'goog-access-123',
          refresh_token: 'goog-refresh-456',
          expires_in: 3600,
          scope: 'openid profile email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/tasks https://www.googleapis.com/auth/drive.appdata',
        });
      }
      if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
        return jsonResponse({
          name: 'Bluey Heeler',
          given_name: 'Bluey',
          email: 'bluey@example.com',
          picture: 'https://lh3.googleusercontent.com/a/photo',
        });
      }
      if (url === 'https://lh3.googleusercontent.com/a/photo') {
        return binaryResponse(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]), 'image/png');
      }
      if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events') && (!options.method || options.method === 'GET')) {
        return jsonResponse({
          items: [{ id: 'ev1', summary: 'Standup', start: { dateTime: '2026-12-28T15:00:00Z' }, end: { dateTime: '2026-12-28T15:30:00Z' } }],
        });
      }
      if (url === 'https://www.googleapis.com/calendar/v3/calendars/primary/events' && options.method === 'POST') {
        createdEvents.push(JSON.parse(options.body));
        return jsonResponse({ id: 'ev-created-1' });
      }
      if (url.startsWith('https://tasks.googleapis.com/tasks/v1/lists/@default/tasks') && (!options.method || options.method === 'GET')) {
        return jsonResponse({
          items: [{ id: 'gt1', title: 'Review PR', status: 'needsAction' }],
        });
      }
      if (url === 'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks' && options.method === 'POST') {
        return jsonResponse({ id: 'gt-created-1' });
      }
      if (url.startsWith('https://www.googleapis.com/drive/v3/files?spaces=appDataFolder')) {
        return jsonResponse({ files: driveStoredJson ? [{ id: 'drv-file-1', name: 'cortana-electron-settings.json' }] : [] });
      }
      if (url === 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart' && options.method === 'POST') {
        const parts = String(options.body).split('\r\n\r\n');
        driveStoredJson = JSON.parse(parts[2].split('\r\n--')[0]);
        return jsonResponse({ id: 'drv-file-1' });
      }
      if (url === 'https://www.googleapis.com/drive/v3/files/drv-file-1?alt=media') {
        return jsonResponse(driveStoredJson);
      }
      if (url.startsWith('https://oauth2.googleapis.com/revoke')) {
        revokedToken = new URL(url).searchParams.get('token');
        return jsonResponse({});
      }
      throw new Error(`Unexpected fetch: ${options.method || 'GET'} ${url}`);
    };

    const manager = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(true),
      fetchImpl: mockFetch,
      clientConfig: { google: { clientId: 'test-google-client-id', clientSecret: 'test-google-secret' } },
      openExternal: async authUrl => {
        const parsed = new URL(authUrl);
        assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
        const redirectUri = parsed.searchParams.get('redirect_uri');
        const state = parsed.searchParams.get('state');
        const cb = await httpGet(`${redirectUri}?code=test-auth-code&state=${encodeURIComponent(state)}`);
        assert.equal(cb.status, 200);
      },
    });

    await manager.load();
    const conn = await manager.connect('google', { calendar: true, tasks: true, cloudBackup: true });
    assert.equal(conn.success, true);
    assert.equal(conn.status.primary.firstName, 'Bluey');
    assert.ok(conn.status.primary.avatarDataUrl.startsWith('data:image/png;base64,'));
    // Public status must never contain tokens
    assert.equal(JSON.stringify(conn.status).includes('goog-access-123'), false);
    assert.equal(JSON.stringify(conn.status).includes('goog-refresh-456'), false);

    // Persisted file must store encrypted blobs, not raw tokens
    const onDisk = await fs.readFile(path.join(dir, 'accounts.enc.json'), 'utf8');
    assert.equal(onDisk.includes('goog-access-123'), false);
    assert.equal(onDisk.includes('goog-refresh-456'), false);

    // Calendar read & create
    const cal = await manager.getCalendarEvents({ days: 1, refresh: true });
    assert.equal(cal.connected, true);
    assert.equal(cal.events.length, 1);
    assert.equal(cal.events[0].title, 'Standup');

    const created = await manager.createCalendarEvent({ title: 'Doctor', dateTime: '2026-12-29T18:00:00.000Z' });
    assert.equal(created.success, true);
    assert.equal(created.provider, 'google');
    assert.equal(createdEvents.length, 1);

    // Tasks sync
    let localTodos = [{ id: 'loc1', text: 'Ship Phase 4', done: false }];
    const synced = await manager.syncNow({
      provider: 'google',
      getLocalTodos: () => localTodos,
      saveLocalTodos: async next => { localTodos = next; },
    });
    assert.equal(synced.success, true);
    assert.equal(localTodos.some(t => t.text === 'Review PR'), true);

    // Cloud settings backup & restore
    const payload = buildCloudBackup({ themeColor: '#c50f1f', openaiApiKey: 'secret' }, { profile: { name: 'Bluey', weatherCity: 'Brisbane' } });
    const uploaded = await manager.uploadSettingsBackup('google', payload);
    assert.equal(uploaded.success, true);
    const downloaded = await manager.downloadSettingsBackup('google');
    assert.equal(downloaded.success, true);
    assert.equal(downloaded.backup.settings.themeColor, '#c50f1f');
    assert.equal('openaiApiKey' in downloaded.backup.settings, false);

    // Reload from disk in a fresh manager instance
    const reloaded = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(true),
      fetchImpl: mockFetch,
      clientConfig: { google: { clientId: 'test-google-client-id', clientSecret: 'test-google-secret' } },
      openExternal: async () => {},
    });
    const statusAfterReload = await reloaded.load();
    assert.equal(statusAfterReload.primary.firstName, 'Bluey');
    assert.equal(statusAfterReload.providers.google.connected, true);

    // Disconnect revokes token and removes file
    const disc = await reloaded.disconnect('google');
    assert.equal(disc.success, true);
    assert.equal(disc.status.primary, null);
    assert.equal(revokedToken, 'goog-refresh-456');
    await assert.rejects(() => fs.access(path.join(dir, 'accounts.enc.json')));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('createAccountManager refuses to connect when OS credential encryption is unavailable', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-account-noenc-'));
  try {
    const manager = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(false),
      clientConfig: { google: { clientId: 'google-client-id', clientSecret: 'google-secret' } },
      openExternal: async () => { throw new Error('should not open browser'); },
    });
    await manager.load();
    const res = await manager.connect('google', { calendar: true, tasks: false, cloudBackup: false });
    assert.equal(res.success, false);
    assert.match(res.error, /credential storage is unavailable/i);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('multi-list Google Tasks sync imports all task lists and collects dueTasks', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-account-multilist-'));
  try {
    const mockFetch = async (rawUrl, options = {}) => {
      const url = String(rawUrl);
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResponse({
          access_token: 'tok',
          refresh_token: 'ref',
          expires_in: 3600,
          scope: 'openid profile email https://www.googleapis.com/auth/tasks https://www.googleapis.com/auth/calendar.events',
        });
      }
      if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
        return jsonResponse({ name: 'Bluey', given_name: 'Bluey', email: 'bluey@example.com' });
      }
      if (url.startsWith('https://tasks.googleapis.com/tasks/v1/users/@me/lists')) {
        return jsonResponse({
          items: [
            { id: 'list-main', title: 'My Tasks' },
            { id: 'list-shop', title: 'Groceries' },
          ],
        });
      }
      if (url.startsWith('https://tasks.googleapis.com/tasks/v1/lists/list-main/tasks') && (!options.method || options.method === 'GET')) {
        return jsonResponse({
          items: [{ id: 't1', title: 'Pay electric bill', status: 'needsAction', due: '2026-12-30T00:00:00.000Z' }],
        });
      }
      if (url.startsWith('https://tasks.googleapis.com/tasks/v1/lists/list-shop/tasks') && (!options.method || options.method === 'GET')) {
        return jsonResponse({
          items: [{ id: 't2', title: 'Oat milk', status: 'needsAction' }],
        });
      }
      if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events')) {
        return jsonResponse({ items: [] });
      }
      throw new Error(`Unexpected fetch: ${options.method || 'GET'} ${url}`);
    };

    const manager = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(true),
      fetchImpl: mockFetch,
      clientConfig: { google: { clientId: 'cid', clientSecret: 'sec' } },
      openExternal: async authUrl => {
        const parsed = new URL(authUrl);
        await httpGet(`${parsed.searchParams.get('redirect_uri')}?code=c&state=${encodeURIComponent(parsed.searchParams.get('state'))}`);
      },
    });
    await manager.load();
    assert.equal((await manager.connect('google', { calendar: true, tasks: true, cloudBackup: false })).success, true);

    let nb = { notes: '', todos: [], lists: [], collections: [], introduced: true, profile: { name: '', home: '', work: '', weatherCity: '' } };
    const syncRes = await manager.syncNow({
      getNotebook: () => nb,
      saveNotebook: async next => { nb = next; },
    });
    assert.equal(syncRes.success, true);
    assert.equal(nb.todos.some(t => t.text === 'Pay electric bill'), true);
    assert.equal(nb.lists.length, 1);
    assert.equal(nb.lists[0].name, 'Groceries');
    assert.equal(nb.lists[0].items.some(i => i.text === 'Oat milk'), true);

    const cal = await manager.getCalendarEvents({ days: 7, refresh: false });
    assert.equal(cal.dueTasks.length, 1);
    assert.equal(cal.dueTasks[0].title, 'Pay electric bill');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('two-way separate named list sync creates and deletes Google Task lists and filters completed task calendar blocks', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-account-twoway-lists-'));
  try {
    const remoteLists = [{ id: 'list-main', title: 'My Tasks' }];
    const remoteTasksByList = {
      'list-main': [{ id: 't-done', title: 'TEST', status: 'completed', due: '2026-12-30T00:00:00.000Z' }],
    };
    const deletedListIds = [];
    let nextRemoteListNum = 1;
    let nextRemoteTaskNum = 1;

    const mockFetch = async (rawUrl, options = {}) => {
      const url = String(rawUrl);
      const method = (options.method || 'GET').toUpperCase();
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResponse({
          access_token: 'tok',
          refresh_token: 'ref',
          expires_in: 3600,
          scope: 'openid profile email https://www.googleapis.com/auth/tasks https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/drive.appdata',
        });
      }
      if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
        return jsonResponse({ name: 'Bluey', given_name: 'Bluey', email: 'bluey@example.com' });
      }
      if (url.startsWith('https://tasks.googleapis.com/tasks/v1/users/@me/lists') && method === 'GET') {
        return jsonResponse({ items: remoteLists });
      }
      if (url === 'https://tasks.googleapis.com/tasks/v1/users/@me/lists' && method === 'POST') {
        const body = JSON.parse(options.body);
        const created = { id: `list-created-${nextRemoteListNum++}`, title: body.title };
        remoteLists.push(created);
        remoteTasksByList[created.id] = [];
        return jsonResponse(created);
      }
      const delListMatch = url.match(/^https:\/\/tasks\.googleapis\.com\/tasks\/v1\/users\/@me\/lists\/([^?]+)$/);
      if (delListMatch && method === 'DELETE') {
        const id = decodeURIComponent(delListMatch[1]);
        deletedListIds.push(id);
        const idx = remoteLists.findIndex(l => l.id === id);
        if (idx >= 0) remoteLists.splice(idx, 1);
        delete remoteTasksByList[id];
        return jsonResponse({});
      }
      const listTasksMatch = url.match(/^https:\/\/tasks\.googleapis\.com\/tasks\/v1\/lists\/([^/]+)\/tasks/);
      if (listTasksMatch) {
        const listId = decodeURIComponent(listTasksMatch[1]);
        remoteTasksByList[listId] = remoteTasksByList[listId] || [];
        if (method === 'GET') return jsonResponse({ items: remoteTasksByList[listId] });
        if (method === 'POST') {
          const body = JSON.parse(options.body);
          const created = { id: `rt-${nextRemoteTaskNum++}`, title: body.title, status: body.status || 'needsAction' };
          remoteTasksByList[listId].push(created);
          return jsonResponse(created);
        }
        return jsonResponse({});
      }
      if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events')) {
        return jsonResponse({
          items: [
            { id: 'ev-real', summary: 'Team sync', start: { dateTime: '2026-12-30T15:00:00Z' }, end: { dateTime: '2026-12-30T16:00:00Z' } },
            { id: 'ev-task-type', eventType: 'task', summary: 'Timed task', start: { dateTime: '2026-12-30T17:00:00Z' }, end: { dateTime: '2026-12-30T17:30:00Z' } },
            { id: 'ev-task-block', summary: 'TEST', start: { dateTime: '2026-12-30T18:00:00Z' }, end: { dateTime: '2026-12-30T18:30:00Z' } },
          ],
        });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    };

    const manager = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(true),
      fetchImpl: mockFetch,
      clientConfig: { google: { clientId: 'cid', clientSecret: 'sec' } },
      openExternal: async authUrl => {
        const parsed = new URL(authUrl);
        await httpGet(`${parsed.searchParams.get('redirect_uri')}?code=c&state=${encodeURIComponent(parsed.searchParams.get('state'))}`);
      },
    });
    await manager.load();
    assert.equal((await manager.connect('google', { calendar: true, tasks: true, autoSync: true, cloudBackup: false, collectionsBackup: false })).success, true);

    // 1. Push a newly created local named list to Google Tasks
    let nb = {
      notes: '',
      todos: [],
      lists: [{ id: 'loc-shop', name: 'Shopping', items: [{ id: 'item-1', text: 'Milk', done: false }] }],
      collections: [],
      introduced: true,
      profile: { name: '', home: '', work: '', weatherCity: '' },
    };
    await manager.syncNow({ getNotebook: () => nb, saveNotebook: async next => { nb = next; } });
    assert.equal(remoteLists.some(l => l.title === 'Shopping'), true);
    const createdList = remoteLists.find(l => l.title === 'Shopping');
    assert.equal(remoteTasksByList[createdList.id].some(t => t.title === 'Milk'), true);

    // Completed Google Task 30-min block and eventType === 'task' are filtered out of calendar events
    const cal = await manager.getCalendarEvents({ days: 7, refresh: true });
    assert.deepEqual(cal.events.map(e => e.title), ['Team sync']);

    // 2. Delete the local named list -> propagates DELETE to Google Tasks
    nb = { ...nb, lists: [] };
    await manager.syncNow({ getNotebook: () => nb, saveNotebook: async next => { nb = next; } });
    assert.deepEqual(deletedListIds, [createdList.id]);
    assert.equal(remoteLists.some(l => l.id === createdList.id), false);

    // 3. Collections backup is rejected when toggle is OFF
    const blocked = await manager.uploadCollectionsBackup('google', buildCollectionsBackup({ collections: [] }));
    assert.equal(blocked.success, false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('collections backup uploads and restores private Drive appDataFolder JSON when enabled', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-account-colbackup-'));
  try {
    let storedCollections = null;
    const mockFetch = async (rawUrl, options = {}) => {
      const url = String(rawUrl);
      const method = (options.method || 'GET').toUpperCase();
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResponse({
          access_token: 'tok',
          refresh_token: 'ref',
          expires_in: 3600,
          scope: 'openid profile email https://www.googleapis.com/auth/drive.appdata',
        });
      }
      if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
        return jsonResponse({ name: 'Bluey', given_name: 'Bluey', email: 'bluey@example.com' });
      }
      if (url.startsWith('https://www.googleapis.com/drive/v3/files?spaces=appDataFolder')) {
        return jsonResponse({
          files: storedCollections ? [{ id: 'col-file-1', name: 'cortana-electron-collections.json' }] : [],
        });
      }
      if (url === 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart' && method === 'POST') {
        const parts = String(options.body).split('\r\n\r\n');
        storedCollections = JSON.parse(parts[2].split('\r\n--')[0]);
        return jsonResponse({ id: 'col-file-1' });
      }
      if (url === 'https://www.googleapis.com/drive/v3/files/col-file-1?alt=media') {
        return jsonResponse(storedCollections);
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    };

    const manager = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(true),
      fetchImpl: mockFetch,
      clientConfig: { google: { clientId: 'cid', clientSecret: 'sec' } },
      openExternal: async authUrl => {
        const parsed = new URL(authUrl);
        await httpGet(`${parsed.searchParams.get('redirect_uri')}?code=c&state=${encodeURIComponent(parsed.searchParams.get('state'))}`);
      },
    });
    await manager.load();
    assert.equal((await manager.connect('google', { calendar: false, tasks: false, autoSync: true, cloudBackup: false, collectionsBackup: true })).success, true);

    const payload = buildCollectionsBackup({
      collections: [
        { id: 'c1', name: 'Trips', category: 'places', items: [{ id: 'i1', title: 'Brisbane', note: 'Parks' }] },
      ],
    });
    const up = await manager.uploadCollectionsBackup('google', payload);
    assert.equal(up.success, true);

    const down = await manager.downloadCollectionsBackup('google');
    assert.equal(down.success, true);
    assert.equal(down.backup.collections.length, 1);
    assert.equal(down.backup.collections[0].name, 'Trips');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('cancelConnect immediately aborts a pending browser sign-in or permission prompt', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-account-cancel-'));
  try {
    let browserOpenedResolve;
    const browserOpened = new Promise(resolve => { browserOpenedResolve = resolve; });

    const manager = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(true),
      clientConfig: { google: { clientId: 'cid', clientSecret: 'sec' } },
      openExternal: async () => {
        // Simulate the user closing the browser tab without completing OAuth
        browserOpenedResolve();
      },
    });
    await manager.load();

    const started = Date.now();
    const pending = manager.connect('google', { calendar: true, tasks: true, cloudBackup: true });
    await browserOpened;
    manager.cancelConnect();
    const res = await pending;
    const elapsedMs = Date.now() - started;

    assert.equal(res.success, false);
    assert.match(res.error, /cancelled/i);
    assert.ok(elapsedMs < 5000, `expected fast cancel, took ${elapsedMs}ms`);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('updateFeatures never re-auths when turning options off or toggling already-granted permissions', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-account-features-'));
  try {
    const mockFetch = async rawUrl => {
      const url = String(rawUrl);
      if (url === 'https://oauth2.googleapis.com/token') {
        // Real Google token responses expand "profile" and "email" into full userinfo URLs
        return jsonResponse({
          access_token: 'tok',
          refresh_token: 'ref',
          expires_in: 3600,
          scope: 'openid https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/tasks',
        });
      }
      if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
        return jsonResponse({ name: 'Bluey', given_name: 'Bluey', email: 'bluey@example.com' });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const manager = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(true),
      fetchImpl: mockFetch,
      clientConfig: { google: { clientId: 'cid', clientSecret: 'sec' } },
      openExternal: async authUrl => {
        const parsed = new URL(authUrl);
        await httpGet(`${parsed.searchParams.get('redirect_uri')}?code=c&state=${encodeURIComponent(parsed.searchParams.get('state'))}`);
      },
    });
    await manager.load();
    assert.equal((await manager.connect('google', { calendar: true, tasks: true, autoSync: true, cloudBackup: false, collectionsBackup: false })).success, true);

    // Turning calendar and autoSync OFF must succeed immediately without reauth
    const offRes = await manager.updateFeatures('google', { calendar: false, tasks: true, autoSync: false, cloudBackup: false, collectionsBackup: false });
    assert.equal(offRes.success, true);
    assert.equal(offRes.needsReauth, undefined);
    assert.equal(offRes.status.providers.google.features.calendar, false);
    assert.equal(offRes.status.providers.google.features.autoSync, false);

    // Turning already-granted calendar back ON and autoSync back ON must succeed without reauth
    const onRes = await manager.updateFeatures('google', { calendar: true, tasks: true, autoSync: true, cloudBackup: false, collectionsBackup: false });
    assert.equal(onRes.success, true);
    assert.equal(onRes.needsReauth, undefined);

    // Turning ungranted cloudBackup ON must ask for drive.appdata reauth
    const needDrive = await manager.updateFeatures('google', { calendar: true, tasks: true, autoSync: true, cloudBackup: true, collectionsBackup: false });
    assert.equal(needDrive.success, false);
    assert.equal(needDrive.needsReauth, true);
    assert.deepEqual(needDrive.missingScopes, ['https://www.googleapis.com/auth/drive.appdata']);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('concurrent 401 token refreshes deduplicate to one request and retry cleanly', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-account-refresh-'));
  try {
    let tokenCalls = 0;
    let currentAccess = 'stale-token';
    const mockFetch = async (rawUrl, options = {}) => {
      const url = String(rawUrl);
      if (url === 'https://oauth2.googleapis.com/token') {
        tokenCalls++;
        if (tokenCalls === 1) {
          return jsonResponse({
            access_token: 'stale-token',
            refresh_token: 'ref',
            expires_in: 3600,
            scope: 'openid profile email https://www.googleapis.com/auth/calendar.events',
          });
        }
        await new Promise(r => setTimeout(r, 25));
        currentAccess = 'fresh-token';
        return jsonResponse({ access_token: 'fresh-token', expires_in: 3600 });
      }
      if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
        return jsonResponse({ name: 'Bluey', given_name: 'Bluey', email: 'bluey@example.com' });
      }
      if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events')) {
        if (options.headers?.Authorization !== `Bearer ${currentAccess}` || currentAccess === 'stale-token') {
          return jsonResponse({ error: { message: 'Invalid Credentials' } }, 401);
        }
        return jsonResponse({ items: [{ id: 'ev1', summary: 'Standup', start: { dateTime: '2026-12-30T10:00:00Z' }, end: { dateTime: '2026-12-30T10:30:00Z' } }] });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const manager = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(true),
      fetchImpl: mockFetch,
      clientConfig: { google: { clientId: 'cid', clientSecret: 'sec' } },
      openExternal: async authUrl => {
        const parsed = new URL(authUrl);
        await httpGet(`${parsed.searchParams.get('redirect_uri')}?code=c&state=${encodeURIComponent(parsed.searchParams.get('state'))}`);
      },
    });
    await manager.load();
    assert.equal((await manager.connect('google', { calendar: true, tasks: false, autoSync: true, cloudBackup: false, collectionsBackup: false })).success, true);

    const [a, b] = await Promise.all([
      manager.getCalendarEvents({ days: 7, refresh: true }),
      manager.getCalendarEvents({ days: 7, refresh: true }),
    ]);
    assert.equal(tokenCalls, 2); // 1 initial code exchange + 1 coalesced refresh
    assert.equal(a.events.length, 1);
    assert.equal(b.events.length, 1);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('concurrent syncNow calls coalesce so local tasks are not duplicated on Google Tasks', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-account-sync-coalesce-'));
  try {
    let postTaskCalls = 0;
    const mockFetch = async (rawUrl, options = {}) => {
      const url = String(rawUrl);
      const method = (options.method || 'GET').toUpperCase();
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResponse({
          access_token: 'tok',
          refresh_token: 'ref',
          expires_in: 3600,
          scope: 'openid profile email https://www.googleapis.com/auth/tasks',
        });
      }
      if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
        return jsonResponse({ name: 'Bluey', given_name: 'Bluey', email: 'bluey@example.com' });
      }
      if (url.startsWith('https://tasks.googleapis.com/tasks/v1/users/@me/lists')) {
        return jsonResponse({ items: [{ id: 'list-main', title: 'My Tasks' }] });
      }
      if (url.startsWith('https://tasks.googleapis.com/tasks/v1/lists/list-main/tasks') && method === 'GET') {
        await new Promise(r => setTimeout(r, 25));
        return jsonResponse({ items: [] });
      }
      if (url.startsWith('https://tasks.googleapis.com/tasks/v1/lists/list-main/tasks') && method === 'POST') {
        postTaskCalls++;
        return jsonResponse({ id: `rt-${postTaskCalls}` });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    };

    const manager = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(true),
      fetchImpl: mockFetch,
      clientConfig: { google: { clientId: 'cid', clientSecret: 'sec' } },
      openExternal: async authUrl => {
        const parsed = new URL(authUrl);
        await httpGet(`${parsed.searchParams.get('redirect_uri')}?code=c&state=${encodeURIComponent(parsed.searchParams.get('state'))}`);
      },
    });
    await manager.load();
    assert.equal((await manager.connect('google', { calendar: false, tasks: true, autoSync: true, cloudBackup: false, collectionsBackup: false })).success, true);

    let nb = { notes: '', todos: [{ id: 't1', text: 'Buy bread', done: false }], lists: [], collections: [], introduced: true, profile: { name: '', home: '', work: '', weatherCity: '' } };
    const [r1, r2] = await Promise.all([
      manager.syncNow({ getNotebook: () => nb, saveNotebook: async next => { nb = next; } }),
      manager.syncNow({ getNotebook: () => nb, saveNotebook: async next => { nb = next; } }),
    ]);
    assert.equal(r1.success, true);
    assert.equal(r2.success, true);
    assert.equal(postTaskCalls, 1);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('completedTaskTitles persists across reload so completed task calendar blocks stay hidden', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-account-completed-persist-'));
  try {
    const mockFetch = async (rawUrl, options = {}) => {
      const url = String(rawUrl);
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResponse({
          access_token: 'tok',
          refresh_token: 'ref',
          expires_in: 3600,
          scope: 'openid profile email https://www.googleapis.com/auth/tasks https://www.googleapis.com/auth/calendar.events',
        });
      }
      if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
        return jsonResponse({ name: 'Bluey', given_name: 'Bluey', email: 'bluey@example.com' });
      }
      if (url.startsWith('https://tasks.googleapis.com/tasks/v1/users/@me/lists')) {
        return jsonResponse({ items: [{ id: 'list-main', title: 'My Tasks' }] });
      }
      if (url.startsWith('https://tasks.googleapis.com/tasks/v1/lists/list-main/tasks')) {
        return jsonResponse({ items: [{ id: 't-done', title: 'Finished task', status: 'completed' }] });
      }
      if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events')) {
        return jsonResponse({
          items: [
            { id: 'ev-real', summary: 'Dentist', start: { dateTime: '2026-12-30T15:00:00Z' }, end: { dateTime: '2026-12-30T16:00:00Z' } },
            { id: 'ev-mirrored', summary: 'Finished task', start: { dateTime: '2026-12-30T18:00:00Z' }, end: { dateTime: '2026-12-30T18:30:00Z' } },
          ],
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const manager = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(true),
      fetchImpl: mockFetch,
      clientConfig: { google: { clientId: 'cid', clientSecret: 'sec' } },
      openExternal: async authUrl => {
        const parsed = new URL(authUrl);
        await httpGet(`${parsed.searchParams.get('redirect_uri')}?code=c&state=${encodeURIComponent(parsed.searchParams.get('state'))}`);
      },
    });
    await manager.load();
    assert.equal((await manager.connect('google', { calendar: true, tasks: true, autoSync: true, cloudBackup: false, collectionsBackup: false })).success, true);

    let nb = { notes: '', todos: [], lists: [], collections: [], introduced: true, profile: { name: '', home: '', work: '', weatherCity: '' } };
    await manager.syncNow({ getNotebook: () => nb, saveNotebook: async next => { nb = next; } });

    // Reload a brand-new manager from disk and fetch calendar WITHOUT running syncNow first
    const reloaded = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(true),
      fetchImpl: mockFetch,
      clientConfig: { google: { clientId: 'cid', clientSecret: 'sec' } },
      openExternal: async () => {},
    });
    await reloaded.load();
    const cal = await reloaded.getCalendarEvents({ days: 7, refresh: true });
    assert.deepEqual(cal.events.map(e => e.title), ['Dentist']);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Drive AppData backup selects newest file by modifiedTime desc and removes stale duplicates', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-account-drive-dedup-'));
  try {
    const deletedIds = [];
    let patchedId = null;
    let downloadedId = null;
    const files = [
      { id: 'col-new', name: 'cortana-electron-collections.json', modifiedTime: '2026-12-29T12:00:00Z' },
      { id: 'col-old', name: 'cortana-electron-collections.json', modifiedTime: '2026-12-29T10:00:00Z' },
    ];
    const mockFetch = async (rawUrl, options = {}) => {
      const url = String(rawUrl);
      const method = (options.method || 'GET').toUpperCase();
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResponse({
          access_token: 'tok',
          refresh_token: 'ref',
          expires_in: 3600,
          scope: 'openid profile email https://www.googleapis.com/auth/drive.appdata',
        });
      }
      if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
        return jsonResponse({ name: 'Bluey', given_name: 'Bluey', email: 'bluey@example.com' });
      }
      if (url.startsWith('https://www.googleapis.com/drive/v3/files?spaces=appDataFolder')) {
        assert.match(url, /orderBy=modifiedTime%20desc/);
        return jsonResponse({ files });
      }
      const patchMatch = url.match(/^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\/([^?]+)\?uploadType=media$/);
      if (patchMatch && method === 'PATCH') {
        patchedId = decodeURIComponent(patchMatch[1]);
        return jsonResponse({ id: patchedId });
      }
      const delMatch = url.match(/^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/([^?]+)$/);
      if (delMatch && method === 'DELETE') {
        deletedIds.push(decodeURIComponent(delMatch[1]));
        return jsonResponse({});
      }
      const dlMatch = url.match(/^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/([^?]+)\?alt=media$/);
      if (dlMatch && method === 'GET') {
        downloadedId = decodeURIComponent(dlMatch[1]);
        return jsonResponse({ version: 1, collections: [] });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    };

    const manager = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(true),
      fetchImpl: mockFetch,
      clientConfig: { google: { clientId: 'cid', clientSecret: 'sec' } },
      openExternal: async authUrl => {
        const parsed = new URL(authUrl);
        await httpGet(`${parsed.searchParams.get('redirect_uri')}?code=c&state=${encodeURIComponent(parsed.searchParams.get('state'))}`);
      },
    });
    await manager.load();
    assert.equal((await manager.connect('google', { calendar: false, tasks: false, autoSync: true, cloudBackup: false, collectionsBackup: true })).success, true);

    const up = await manager.uploadCollectionsBackup('google', buildCollectionsBackup({ collections: [] }));
    assert.equal(up.success, true);
    assert.equal(patchedId, 'col-new');
    assert.deepEqual(deletedIds, ['col-old']);

    const down = await manager.downloadCollectionsBackup('google');
    assert.equal(down.success, true);
    assert.equal(downloadedId, 'col-new');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('deleteCalendarEvent validates IDs, deletes on Google Calendar, handles 204/404, and updates cache', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-account-cal-delete-'));
  try {
    const deleted = [];
    const mockFetch = async (rawUrl, options = {}) => {
      const url = String(rawUrl);
      const method = (options.method || 'GET').toUpperCase();
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResponse({
          access_token: 'tok',
          refresh_token: 'ref',
          expires_in: 3600,
          scope: 'openid profile email https://www.googleapis.com/auth/calendar.events',
        });
      }
      if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
        return jsonResponse({ name: 'Bluey', given_name: 'Bluey', email: 'bluey@example.com' });
      }
      if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events') && method === 'GET') {
        return jsonResponse({
          items: [
            { id: 'ev-1', summary: 'Demo meeting', start: { dateTime: '2026-12-30T15:00:00Z' }, end: { dateTime: '2026-12-30T16:00:00Z' } },
            { id: 'ev-2', summary: 'Dentist', start: { dateTime: '2026-12-31T10:00:00Z' }, end: { dateTime: '2026-12-31T11:00:00Z' } },
          ],
        });
      }
      const delMatch = url.match(/^https:\/\/www\.googleapis\.com\/calendar\/v3\/calendars\/primary\/events\/([^?]+)$/);
      if (delMatch && method === 'DELETE') {
        const id = decodeURIComponent(delMatch[1]);
        deleted.push(id);
        return jsonResponse({}, id === 'ev-gone' ? 404 : 204);
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    };

    const manager = createAccountManager({
      userDataDir: dir,
      encryption: fakeEncryption(true),
      fetchImpl: mockFetch,
      clientConfig: { google: { clientId: 'cid', clientSecret: 'sec' } },
      openExternal: async authUrl => {
        const parsed = new URL(authUrl);
        await httpGet(`${parsed.searchParams.get('redirect_uri')}?code=c&state=${encodeURIComponent(parsed.searchParams.get('state'))}`);
      },
    });
    await manager.load();
    assert.equal((await manager.connect('google', { calendar: true, tasks: false, autoSync: true, cloudBackup: false, collectionsBackup: false })).success, true);

    await manager.getCalendarEvents({ days: 7, refresh: true });
    assert.equal((await manager.deleteCalendarEvent({ eventId: '../evil' })).success, false);
    assert.equal((await manager.deleteCalendarEvent({ eventId: '' })).success, false);

    const res1 = await manager.deleteCalendarEvent({ eventId: 'ev-1' });
    assert.equal(res1.success, true);
    assert.deepEqual(deleted, ['ev-1']);

    const cached = await manager.getCalendarEvents({ days: 7, refresh: false });
    assert.deepEqual(cached.events.map(e => e.id), ['ev-2']);

    // Already deleted remotely (404) is treated as success
    const resGone = await manager.deleteCalendarEvent({ eventId: 'ev-gone' });
    assert.equal(resGone.success, true);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('conversational scheduling, calendar, task, and Google sync requests route without rigid templates', () => {
  // Natural scheduling without needing the word "event" or "meeting"
  assert.equal(route('Schedule silly goober').name, 'calendar-event');
  assert.deepEqual(route('schedule silly goober tomorrow at 3 pm').args, { title: 'silly goober', when: '2026-10-10T15:00' });
  assert.deepEqual(route('schedule dentist tomorrow').args, { title: 'dentist', when: '2026-10-10T09:00' });
  assert.deepEqual(route('put lunch with mom on my calendar friday at 12 pm').args, { title: 'lunch with mom', when: '2026-10-16T12:00' });
  assert.equal(route('add silly goober to my calendar').name, 'calendar-event');
  assert.deepEqual(route('book a haircut for tomorrow at 4 pm').args, { title: 'haircut', when: '2026-10-10T16:00' });

  // Natural calendar queries
  for (const q of ['show my calendar', 'my calendar', 'upcoming events', "what's on my calendar tomorrow", "what's on my calendar this week", "what's my next meeting", 'when is my next event', 'do I have anything tomorrow']) {
    assert.equal(route(q).name, 'calendar-upcoming', q);
  }

  // Natural calendar removal (must not steal timers, lists, or collections)
  for (const q of ['cancel my dentist appointment', 'remove demo meeting from my calendar', 'delete lunch from my schedule', 'cancel calendar event standup']) {
    assert.equal(route(q).name, 'calendar-delete', q);
  }
  assert.notEqual(route('cancel egg timer').name, 'calendar-delete');
  assert.notEqual(route('remove milk from my shopping list').name, 'calendar-delete');
  assert.notEqual(route('remove banana bread from my recipes collection').name, 'calendar-delete');

  // Google sync & cloud backup
  for (const q of ['sync my google account', 'sync my calendar', 'sync tasks']) {
    assert.equal(route(q).name, 'google-sync', q);
  }
  for (const q of ['back up my settings', 'backup my settings', 'save my settings to google drive']) {
    assert.equal(route(q).name, 'google-backup', q);
  }

  // Natural task additions
  assert.deepEqual(route('add a task buy batteries'), { kind: 'priority', name: 'list:add', args: { list: 'tasks', item: 'buy batteries' } });
  assert.deepEqual(route('add milk to my google tasks'), { kind: 'priority', name: 'list:add', args: { list: 'tasks', item: 'milk' } });

  // Must not steal unrelated phrases or bare meeting
  assert.equal(route('book club').kind, 'none');
  assert.equal(route('schedule a meeting').kind, 'none');
});
