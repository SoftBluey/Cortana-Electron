const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {
  isSteamGameUri,
  steamAppIdFromUri,
  parseLibraryFoldersVdf,
  parseAppManifest,
  scanSteamGames,
  findSteamGameIcon,
} = require('../lib/steam-apps');
const { windowsIcon, linuxIcon } = require('../lib/application-icons');

test('Steam URI validation accepts only numeric rungameid URIs', () => {
  assert.equal(isSteamGameUri('steam://rungameid/620'), true);
  assert.equal(steamAppIdFromUri('steam://rungameid/620'), '620');
  for (const bad of [
    '',
    'steam://open/settings',
    'steam://rungameid/620/extra',
    'steam://rungameid/abc',
    'steam://rungameid/12345678901',
    'STEAM://rungameid/620',
    'steam://rungameid/620?arg=1',
    'C:\\Games\\game.exe',
  ]) {
    assert.equal(isSteamGameUri(bad), false, bad);
    assert.equal(steamAppIdFromUri(bad), '', bad);
  }
});

test('parseLibraryFoldersVdf reads both modern path keys and legacy numeric entries', () => {
  const modern = `
"libraryfolders"
{
\t"0"
\t{
\t\t"path"\t\t"C:\\\\Program Files (x86)\\\\Steam"
\t\t"label"\t\t""
\t}
\t"1"
\t{
\t\t"path"\t\t"D:\\\\SteamLibrary"
\t}
}
`;
  assert.deepEqual(parseLibraryFoldersVdf(modern), [
    'C:\\Program Files (x86)\\Steam',
    'D:\\SteamLibrary',
  ]);

  const legacy = `
"LibraryFolders"
{
\t"TimeNextStatsReport"\t\t"1700000000"
\t"1"\t\t"E:\\\\Games\\\\Steam"
}
`;
  assert.deepEqual(parseLibraryFoldersVdf(legacy), ['E:\\Games\\Steam']);
});

test('parseAppManifest keeps installed games and skips uninstalled entries and runtimes', () => {
  const portal = `
"AppState"
{
\t"appid"\t\t"620"
\t"name"\t\t"Portal 2"
\t"StateFlags"\t\t"4"
}
`;
  assert.deepEqual(parseAppManifest(portal), {
    appid: '620',
    name: 'Portal 2',
    uri: 'steam://rungameid/620',
  });

  const updating = `
"AppState"
{
\t"appid"\t\t"400"
\t"name"\t\t"Portal"
\t"StateFlags"\t\t"6"
}
`;
  assert.equal(parseAppManifest(updating)?.appid, '400');

  const uninstalled = `
"AppState"
{
\t"appid"\t\t"10"
\t"name"\t\t"Half-Life"
\t"StateFlags"\t\t"1026"
}
`;
  assert.equal(parseAppManifest(uninstalled), null);

  const redist = `
"AppState"
{
\t"appid"\t\t"228980"
\t"name"\t\t"Steamworks Common Redistributables"
\t"StateFlags"\t\t"4"
}
`;
  assert.equal(parseAppManifest(redist), null);

  const proton = `
"AppState"
{
\t"appid"\t\t"1493710"
\t"name"\t\t"Proton Experimental"
\t"StateFlags"\t\t"4"
}
`;
  assert.equal(parseAppManifest(proton), null);
});

test('scanSteamGames and findSteamGameIcon discover games across libraries and load cached artwork', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-steam-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const steamRoot = path.join(root, 'Steam');
  const secondLib = path.join(root, 'SteamLibrary');
  await fs.mkdir(path.join(steamRoot, 'steamapps'), { recursive: true });
  await fs.mkdir(path.join(secondLib, 'steamapps'), { recursive: true });
  await fs.mkdir(path.join(steamRoot, 'appcache', 'librarycache', '730'), { recursive: true });
  await fs.mkdir(path.join(steamRoot, 'appcache', 'librarycache', '400'), { recursive: true });

  const escapedLib = secondLib.replace(/\\/g, '\\\\');
  await fs.writeFile(
    path.join(steamRoot, 'steamapps', 'libraryfolders.vdf'),
    `"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"${steamRoot.replace(/\\/g, '\\\\')}"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"${escapedLib}"\n\t}\n}\n`,
  );
  await fs.writeFile(
    path.join(steamRoot, 'steamapps', 'appmanifest_620.acf'),
    '"AppState"\n{\n\t"appid"\t\t"620"\n\t"name"\t\t"Portal 2"\n\t"StateFlags"\t\t"4"\n}\n',
  );
  await fs.writeFile(
    path.join(secondLib, 'steamapps', 'appmanifest_730.acf'),
    '"AppState"\n{\n\t"appid"\t\t"730"\n\t"name"\t\t"Counter-Strike 2"\n\t"StateFlags"\t\t"4"\n}\n',
  );
  await fs.writeFile(
    path.join(secondLib, 'steamapps', 'appmanifest_228980.acf'),
    '"AppState"\n{\n\t"appid"\t\t"228980"\n\t"name"\t\t"Steamworks Common Redistributables"\n\t"StateFlags"\t\t"4"\n}\n',
  );

  // Classic flat icon, named subfolder icon, and modern Steam 40-char SHA1 hashed icon.
  const jpgBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  await fs.writeFile(path.join(steamRoot, 'appcache', 'librarycache', '620_icon.jpg'), jpgBytes);
  await fs.writeFile(path.join(steamRoot, 'appcache', 'librarycache', '730', 'abc_icon.png'), pngBytes);
  await fs.writeFile(path.join(steamRoot, 'appcache', 'librarycache', '400', 'header.jpg'), jpgBytes);
  await fs.writeFile(path.join(steamRoot, 'appcache', 'librarycache', '400', '6b0312cda02f5f777efa2f3318c307ff9acafbb5.jpg'), jpgBytes);
  await fs.writeFile(path.join(steamRoot, 'appcache', 'librarycache', '999_icon.jpg'), Buffer.from('not-an-image'));

  const result = await scanSteamGames({ roots: [steamRoot] });
  assert.deepEqual([...result.games.entries()], [
    ['Portal 2', 'steam://rungameid/620'],
    ['Counter-Strike 2', 'steam://rungameid/730'],
  ]);

  assert.match(await findSteamGameIcon('620', result.roots), /^data:image\/jpeg;base64,/);
  assert.match(await findSteamGameIcon('730', result.roots), /^data:image\/png;base64,/);
  assert.match(await findSteamGameIcon('400', result.roots), /^data:image\/jpeg;base64,/);
  assert.equal(await findSteamGameIcon('999', result.roots), null);
  assert.equal(await findSteamGameIcon('bad', result.roots), null);
  assert.equal(await windowsIcon('steam://rungameid/620', {}), null);
  assert.equal(await linuxIcon('steam://rungameid/620', []), null);
});

test('openDesktopPath launches only discovered Steam game URIs unless explicitly allowed', async () => {
  const mainSource = await fs.readFile(path.join(__dirname, '..', 'main.js'), 'utf8');
  const start = mainSource.indexOf('async function openDesktopPath(');
  const end = mainSource.indexOf('\nfunction closeApp()', start);
  const openedExternal = [];
  const openedPaths = [];
  const applicationCache = new Map([['Portal 2', 'steam://rungameid/620']]);
  const ctx = vm.createContext({
    isSteamGameUri,
    isLinux: false,
    path,
    applicationCache,
    linux: null,
    shell: {
      openExternal: async uri => { openedExternal.push(uri); },
      openPath: async p => { openedPaths.push(p); return ''; },
    },
  });
  vm.runInContext(mainSource.slice(start, end), ctx);

  assert.equal(await ctx.openDesktopPath('steam://rungameid/620'), '');
  assert.deepEqual(openedExternal, ['steam://rungameid/620']);

  // Undiscovered Steam game URI is blocked on normal open-path.
  assert.notEqual(await ctx.openDesktopPath('steam://rungameid/999'), '');
  assert.equal(openedExternal.length, 1);

  // Explicitly allowed (user-saved Custom Action) is permitted if valid numeric rungameid.
  assert.equal(await ctx.openDesktopPath('steam://rungameid/999', { allowSteamUri: true }), '');
  assert.deepEqual(openedExternal, ['steam://rungameid/620', 'steam://rungameid/999']);
  assert.deepEqual(openedPaths, []);
});
