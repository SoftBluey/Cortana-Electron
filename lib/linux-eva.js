// The Eva voice on Linux. Eva is a Windows voice, so nothing of it ships with the app: setup
// copies Windows' own speech engine and the voice from a Windows installation on this computer,
// or from a Windows ISO, into a private Wine prefix, and replies are spoken there through
// lib/linux-eva-say.c.
const fs = require('node:fs/promises');
const fssync = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');

const TOKEN = 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Speech_OneCore\\Voices\\Tokens\\MSTTS_V110_enUS_EvaM';
const ENGINE = 'System32/Speech_OneCore/Engines/TTS';
const COMMON = 'System32/Speech_OneCore/Common';
const VOICE = 'Speech_OneCore/Engines/TTS/en-US';
// [file in the Windows folder, where it goes in the prefix's Windows folder when that differs]
const FILES = [
  [`${ENGINE}/MSTTSEngine_OneCore.dll`], [`${ENGINE}/MSTTSLoc_OneCore.dll`], [`${COMMON}/sapi_onecore.dll`], [`${COMMON}/tokens.xml`],
  // Libraries the speech runtime needs and Wine lacks. They stay beside the runtime, out of Wine's own system32.
  ['System32/msvcp110_win.dll', `${COMMON}/msvcp110_win.dll`], ['System32/AudioSes.dll', `${COMMON}/AudioSes.dll`],
  ['System32/umpdc.dll', `${COMMON}/umpdc.dll`], ['System32/WinTypes.dll', `${COMMON}/wintypes_native.dll`],
];
const VOICE_FILES = /^(M1033Eva\.|MSTTSLocEnUS\.|enUS\.)/i;
// The speech runtime's classes that the engine uses: tokens, data keys, token lists and categories,
// phone converters, lexicons, the resource and task managers.
const RUNTIME_CLASSES = ['9FF65B15-F7B4-4858-BFE6-DB2083DEDF68', 'D6707039-94AB-490A-95D6-C268524D8B8F', '210DDC43-689C-46E3-BDC1-38C16C8F4C96',
  '461DED9E-81D5-494F-BC96-6432C8645733', '17383A17-6B93-4193-9B60-4D4F99C05163', 'C6FABB24-E332-46FB-BC91-FF331B2D51F0',
  '4F4DD15E-F431-4536-AEE8-AF20BA847A33', '67677441-3350-45B4-9455-4D7F4A50F4E4', 'D1915118-9D27-4C69-B82E-7955DAF57201',
  'D65B9994-6416-41ED-84EE-08733558C381', '0EEF5FBE-18F3-478A-BD28-4899C2E90323', '57B67A1A-2C81-4820-96EC-FA33567A9155'];
const classEntry = (clsid, library) => `[HKEY_LOCAL_MACHINE\\Software\\Classes\\CLSID\\{${clsid}}\\InprocServer32]
@="C:\\\\windows\\\\${library.replaceAll('/', '\\\\')}"
"ThreadingModel"="Both"
`;
// The classes, the voice token as Windows registers it, and the collection class the runtime asks Windows for.
const REGISTRY = `REGEDIT4

${[...RUNTIME_CLASSES.map(clsid => classEntry(clsid, `${COMMON}/sapi_onecore.dll`)), classEntry('179F3D56-1B0B-42B2-A962-59B7EF59FE1B', `${ENGINE}/MSTTSEngine_OneCore.dll`)].join('\n')}

[HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Speech_OneCore\\Voices\\Tokens\\MSTTS_V110_enUS_EvaM]
@="Microsoft Eva - English (United States)"
"409"="Microsoft Eva - English (United States)"
"CLSID"="{179F3D56-1B0B-42B2-A962-59B7EF59FE1B}"
"LangDataPath"="%windir%\\\\Speech_OneCore\\\\Engines\\\\TTS\\\\en-US\\\\MSTTSLocenUS.dat"
"VoicePath"="%windir%\\\\Speech_OneCore\\\\Engines\\\\TTS\\\\en-US\\\\M1033Eva"

[HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Speech_OneCore\\Voices\\Tokens\\MSTTS_V110_enUS_EvaM\\Attributes]
"Age"="Adult"
"DataVersion"="11.0.2013.1022"
"Gender"="Female"
"Language"="409"
"Name"="Microsoft Eva"
"SharedPronunciation"=""
"Vendor"="Microsoft"
"Version"="11.0"

[HKEY_LOCAL_MACHINE\\Software\\Microsoft\\WindowsRuntime\\ActivatableClassId\\Windows.Foundation.Collections.Detail.Vector]
"ActivationType"=dword:00000000
"DllPath"="C:\\\\windows\\\\System32\\\\Speech_OneCore\\\\Common\\\\wintypes_native.dll"
"Threading"=dword:00000000
"TrustLevel"=dword:00000000
`;

const advise = (message, advice) => Object.assign(new Error(message), { advice });
const NEEDED = { '7z': 'Install 7-Zip (7z) to read a Windows ISO.', winegcc: "Install Wine's development tools (winegcc)." };

// NTFS is case-sensitive when mounted on Linux, and folder case differs between Windows installations.
async function resolveCase(root, relative) {
  let current = root;
  for (const part of relative.split('/')) {
    const entries = await fs.readdir(current).catch(() => []);
    const match = entries.find(entry => entry.toLowerCase() === part.toLowerCase());
    if (!match) return null;
    current = path.join(current, match);
  }
  return current;
}

// The Windows folder of a mounted Windows installation that has the Eva voice.
async function findWindows(mountsFile = '/proc/mounts') {
  const mounts = (await fs.readFile(mountsFile, 'utf8').catch(() => '')).split('\n').map(line => line.split(' '))
    .filter(fields => /^(ntfs|ntfs3|ntfs-3g|fuseblk)$/.test(fields[2])).map(fields => fields[1].replace(/\\040/g, ' '));
  for (const mount of mounts) {
    const voice = await resolveCase(mount, `Windows/${VOICE}/M1033Eva.INI`);
    if (voice) return path.resolve(voice, '../../../../..');
  }
  return null;
}

// The voice's settings name prerecorded-phrase data that stock Windows installations do not have,
// and the engine refuses to load the voice without it. Declare no such data.
// shortcut: Cortana's prerecorded phrases are never used; copy NUSData and keep [Domain] if a Windows installation turns out to have them.
const withoutPhraseData = settings => settings.replace(/(\[Domain\]\s*\r?\n)(?:(?!\[)[^\r\n]*\r?\n)*/, '$1Number=0\r\n\r\n');

function create({ dataDir, source, env = process.env, spawn = childProcess.spawn, find = findWindows }) {
  const prefix = path.join(dataDir, 'prefix');
  // Packaged builds carry the helper as a Windows program beside its source. Without it, setup builds
  // one with winegcc, which names its result .exe.so.
  const prebuilt = source.replace(/\.c$/, '.exe');
  const helpers = [path.join(dataDir, 'eva-say.exe'), path.join(dataDir, 'eva-say.exe.so')];
  const helper = () => helpers.find(file => fssync.existsSync(file));
  const ready = path.join(dataDir, 'ready');
  // No display: nothing Wine starts may open a window. No debug output, no Mono or Gecko install prompts.
  const { DISPLAY, WAYLAND_DISPLAY, ...rest } = env;
  const wineEnv = { ...rest, WINEPREFIX: prefix, WINEDEBUG: '-all', WINEDLLOVERRIDES: 'mscoree,mshtml=' };
  let busy = false, error = null, started = false;

  // Output is ignored: Wine's background processes would hold a pipe open long after the command exits.
  const run = (file, args, { timeout = 120000, signal, cwd } = {}) => new Promise((resolve, reject) => {
    const child = spawn(file, args, { env: wineEnv, stdio: 'ignore', timeout, signal, cwd });
    child.once('error', failure => reject(failure.code === 'ENOENT'
      ? Object.assign(advise(`${file} is not installed.`, NEEDED[file] ?? 'Install Wine.'), { missing: true }) : failure));
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`${file} ${args[0] ?? ''} failed (${code ?? 'stopped'}).`)));
  });

  // Rate and pitch are multipliers around 1, as the settings sliders give them. They are mapped to the
  // Windows speech scale the way Chromium maps them for a Windows voice, so Eva responds as it does there.
  async function synthesize(text, outFile, { rate = 1, pitch = 1, signal } = {}) {
    started = true;
    // Keep Wine running for two minutes after a reply so the next one starts at once; fails harmlessly when it already runs.
    await run('wineserver', ['-p120']).catch(() => {});
    await run('wine', [helper(), TOKEN, 'Z:' + outFile.replaceAll('/', '\\'), text.replace(/\s+/g, ' ').trim(),
      String(Math.trunc(10 * Math.log10(rate))), String(Math.trunc(pitch * 10 - 10))], { timeout: 20000, signal });
    if ((await fs.stat(outFile)).size <= 44) throw new Error('The Eva voice produced no audio.');
    return outFile;
  }

  // Some distributions name 7-Zip's program 7zz.
  const sevenZip = (args, options) => run('7z', args, options).catch(failure => failure.missing
    ? run('7zz', args, options).catch(second => Promise.reject(second.missing ? failure : second)) : Promise.reject(failure));

  // Copies the speech files out of a Windows ISO, or out of its install.wim or install.esd, into a folder
  // laid out like a Windows installation. 7-Zip reads them directly, so nothing is mounted.
  // shortcut: the whole system image (about 6 GB) is first copied out of an ISO; read it from a mounted ISO if that is too much.
  async function unpack(file, work) {
    let image = file;
    if (/\.iso$/i.test(file)) {
      await sevenZip(['x', '-y', '-ssc-', '-o' + work, file, 'sources/install.wim', 'sources/install.esd'], { timeout: 3600000 });
      image = await resolveCase(work, 'sources/install.wim') ?? await resolveCase(work, 'sources/install.esd');
      if (!image) throw advise('This ISO holds no Windows system image.', 'Choose a Windows 10 or 11 installation ISO.');
    }
    const wanted = [VOICE, ...FILES.map(([from]) => from)];
    // An image holds several Windows editions in numbered folders; an image of one edition has no such folder.
    for (const edition of ['', ...Array.from({ length: 16 }, (_, index) => `${index + 1}/`)]) {
      await sevenZip(['x', '-y', '-ssc-', '-o' + path.join(work, 'tree'), image, ...wanted.map(item => `${edition}Windows/${item}`)], { timeout: 600000 });
      const voice = await resolveCase(work, `tree/${edition}Windows/${VOICE}/M1033Eva.INI`);
      if (voice) return path.resolve(voice, '../../../../..');
    }
    throw advise('This Windows image has no Eva voice.', 'Choose an English (United States) Windows 10 or 11 ISO.');
  }

  async function install(image) {
    await fs.mkdir(dataDir, { recursive: true });
    const work = path.join(dataDir, 'unpacked');
    await fs.rm(work, { recursive: true, force: true });
    try {
      const windows = image ? await unpack(image, work) : await find();
      if (!windows) throw advise('No Windows installation with the Eva voice was found.', 'Mount your Windows 10 or 11 partition, or choose a Windows ISO.');
      await installFrom(windows);
    } finally {
      await fs.rm(work, { recursive: true, force: true });
    }
  }

  async function installFrom(windows) {
    await fs.rm(ready, { force: true });
    await run('wine', ['wineboot', '-i'], { timeout: 300000 });
    // A new prefix keeps initialising in the background and stalls every program started meanwhile; let it finish.
    await run('wineserver', ['-w'], { timeout: 300000 });
    const target = path.join(prefix, 'drive_c', 'windows');
    const voiceDir = await resolveCase(windows, VOICE);
    const files = [...FILES, ...(await fs.readdir(voiceDir)).filter(name => VOICE_FILES.test(name)).map(name => [`${VOICE}/${name}`])];
    for (const [from, to = from] of files) {
      const file = await resolveCase(windows, from);
      if (!file) throw advise(`This Windows installation has no ${from}.`, 'Eva needs the speech files of Windows 10 or 11.');
      await fs.mkdir(path.dirname(path.join(target, to)), { recursive: true });
      await fs.copyFile(file, path.join(target, to));
      await fs.chmod(path.join(target, to), 0o644);
    }
    const settings = path.join(target, VOICE, 'M1033Eva.INI');
    await fs.writeFile(settings, withoutPhraseData(await fs.readFile(settings, 'latin1')), 'latin1');
    await fs.writeFile(path.join(dataDir, 'eva.reg'), REGISTRY);
    await run('wine', ['regedit', '/S', path.join(dataDir, 'eva.reg')]);
    for (const file of helpers) await fs.rm(file, { force: true });
    // The app may sit inside a read-only archive, so the helper, or its source, is copied out of it.
    if (fssync.existsSync(prebuilt)) await fs.writeFile(helpers[0], await fs.readFile(prebuilt));
    else {
      await fs.writeFile(path.join(dataDir, 'eva-say.c'), await fs.readFile(source));
      await run('winegcc', ['-municode', '-mconsole', '-o', 'eva-say', 'eva-say.c', '-lole32', '-luuid', '-ladvapi32'], { cwd: dataDir });
      // winegcc also writes a launcher script under the packaged helper's name; it is not a Windows program.
      await fs.rm(helpers[0], { force: true });
    }
    const sample = path.join(dataDir, 'sample.wav');
    await synthesize('Hello.', sample);
    await fs.rm(sample, { force: true });
    await fs.writeFile(ready, new Date().toISOString());
  }

  return {
    synthesize,
    async status() {
      const installed = fssync.existsSync(ready) && !!helper();
      return { installed, busy, error, source: installed || busy ? null : await find() };
    },
    // Runs in the background; status() reports progress and the outcome. Without an image file,
    // setup uses a mounted Windows installation.
    setup(image) {
      if (busy) return;
      busy = true; error = null; started = true;
      install(image).catch(failure => { error = [failure.message, failure.advice].filter(Boolean).join(' '); }).finally(() => { busy = false; });
    },
    // Ends this prefix's Wine processes when the app quits.
    shutdown() { if (started) spawn('wineserver', ['-k'], { env: wineEnv, stdio: 'ignore' }).once('error', () => {}); },
  };
}

module.exports = { create, findWindows, resolveCase, withoutPhraseData };
