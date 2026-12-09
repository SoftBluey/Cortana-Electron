const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { create, findWindows, resolveCase, withoutPhraseData } = require('../lib/linux-eva');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cortana-eva-test-'));
const write = (file, text = 'x') => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const settings = '[VoiceSetting]\r\nRateAdjustment=107\r\n\r\n[Domain]\r\nNumber=2\r\nDomain0=voiceAssistant\r\nNusData0=voiceAssistant.TNU\r\n\r\n[MSPromptMapping]\r\nplaces=voiceAssistant\r\n';

// A Windows folder with the files setup copies, in the mixed case real installations have.
function fakeWindows() {
  const root = temp(), windows = path.join(root, 'Windows');
  for (const file of ['System32/Speech_OneCore/Engines/TTS/MSTTSEngine_OneCore.dll', 'System32/Speech_OneCore/Engines/TTS/MSTTSLoc_OneCore.dll',
    'System32/Speech_OneCore/common/sapi_onecore.dll', 'System32/Speech_OneCore/common/tokens.xml', 'System32/msvcp110_win.dll',
    'System32/AudioSes.dll', 'System32/umpdc.dll', 'System32/WinTypes.dll', 'Speech_OneCore/Engines/TTS/en-US/M1033Eva.APM',
    'Speech_OneCore/Engines/TTS/en-US/MSTTSLocEnUS.dat', 'Speech_OneCore/Engines/TTS/en-US/enUS.Name.dat', 'Speech_OneCore/Engines/TTS/en-US/M1033Zira.APM']) write(path.join(windows, file));
  write(path.join(windows, 'Speech_OneCore/Engines/TTS/en-US/M1033Eva.INI'), settings);
  return { root, windows };
}

// Records every command; the helper "speaks" by writing a WAV where it was told to. 7-Zip "extracts"
// a system image from an ISO, and the given Windows folder from the image's one numbered edition.
function fakeSpawn(commands, { fail = [], image } = {}) {
  return (file, args, options) => {
    commands.push({ file, args, options });
    const child = new EventEmitter();
    setImmediate(() => {
      if ([].concat(fail).includes(file)) { child.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })); return; }
      if (/^7zz?$/.test(file)) {
        const out = args.find(arg => arg.startsWith('-o')).slice(2);
        if (args.at(-1) === 'sources/install.esd') write(path.join(out, 'sources/install.wim'));
        else if (args.at(-1).startsWith(`${image.edition}Windows/`)) fs.cpSync(image.windows, path.join(out, image.edition, 'Windows'), { recursive: true });
      }
      if (file === 'wine' && /eva-say\.exe(\.so)?$/.test(args[0])) fs.writeFileSync(args[2].slice(2).replaceAll('\\', '/'), Buffer.alloc(1044));
      if (file === 'winegcc') for (const name of ['eva-say.exe.so', 'eva-say.exe']) fs.writeFileSync(path.join(options.cwd, name), '');
      child.emit('exit', file === 'wineserver' && args[0] === '-p120' ? 2 : 0);
    });
    return child;
  };
}
const settle = async eva => { for (;;) { const status = await eva.status(); if (!status.busy) return status; await new Promise(resolve => setTimeout(resolve, 5)); } };

test('paths resolve without regard to case, and a mounted Windows with Eva is found', async () => {
  const { root, windows } = fakeWindows();
  assert.equal(await resolveCase(windows, 'system32/speech_onecore/COMMON/Tokens.XML'), path.join(windows, 'System32/Speech_OneCore/common/tokens.xml'));
  assert.equal(await resolveCase(windows, 'System32/missing.dll'), null);
  const mounts = path.join(temp(), 'mounts');
  fs.writeFileSync(mounts, `/dev/a / ext4 rw 0 0\n/dev/b ${temp()} fuseblk rw 0 0\n/dev/c ${root} fuseblk rw 0 0\n`);
  assert.equal(await findWindows(mounts), windows);
  fs.writeFileSync(mounts, `/dev/c ${root} ext4 rw 0 0\n`);
  assert.equal(await findWindows(mounts), null);
});

test('the voice settings lose only their prerecorded-phrase domains', () => {
  assert.equal(withoutPhraseData(settings), '[VoiceSetting]\r\nRateAdjustment=107\r\n\r\n[Domain]\r\nNumber=0\r\n\r\n[MSPromptMapping]\r\nplaces=voiceAssistant\r\n');
});

test('setup copies Eva into a private prefix, builds the helper and proves it speaks', async () => {
  const { windows } = fakeWindows(), dataDir = path.join(temp(), 'eva-voice'), commands = [];
  const source = path.join(temp(), 'eva-say.c'); fs.writeFileSync(source, 'int main;');
  const eva = create({ dataDir, source, spawn: fakeSpawn(commands), find: async () => windows, env: { PATH: '/usr/bin', DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0' } });
  assert.deepEqual(await eva.status(), { installed: false, busy: false, error: null, source: windows });
  eva.setup();
  assert.equal((await eva.status()).busy, true);
  assert.deepEqual(await settle(eva), { installed: true, busy: false, error: null, source: null });

  const prefix = path.join(dataDir, 'prefix'), target = path.join(prefix, 'drive_c/windows');
  assert.deepEqual(commands.map(command => [command.file, command.args[0]]), [['wine', 'wineboot'], ['wineserver', '-w'], ['wine', 'regedit'],
    ['winegcc', '-municode'], ['wineserver', '-p120'], ['wine', path.join(dataDir, 'eva-say.exe.so')]]);
  for (const command of commands) {
    assert.equal(command.options.env.WINEPREFIX, prefix, 'every command stays in the private prefix');
    assert.equal('DISPLAY' in command.options.env || 'WAYLAND_DISPLAY' in command.options.env, false, 'Wine gets no display');
    assert.equal(command.options.stdio, 'ignore');
  }
  for (const file of ['System32/Speech_OneCore/Common/sapi_onecore.dll', 'System32/Speech_OneCore/Common/wintypes_native.dll',
    'System32/Speech_OneCore/Engines/TTS/MSTTSEngine_OneCore.dll', 'Speech_OneCore/Engines/TTS/en-US/M1033Eva.APM',
    'Speech_OneCore/Engines/TTS/en-US/enUS.Name.dat']) assert.equal(fs.existsSync(path.join(target, file)), true, file);
  assert.equal(fs.existsSync(path.join(target, 'Speech_OneCore/Engines/TTS/en-US/M1033Zira.APM')), false, 'other voices stay behind');
  assert.match(fs.readFileSync(path.join(target, 'Speech_OneCore/Engines/TTS/en-US/M1033Eva.INI'), 'latin1'), /\[Domain\]\r\nNumber=0\r\n/);
  assert.equal(fs.readFileSync(path.join(windows, 'Speech_OneCore/Engines/TTS/en-US/M1033Eva.INI'), 'latin1'), settings, 'the Windows installation is not modified');
  assert.match(fs.readFileSync(path.join(dataDir, 'eva.reg'), 'utf8'), /Voices\\Tokens\\MSTTS_V110_enUS_EvaM\]/);
  assert.equal(fs.readFileSync(path.join(dataDir, 'eva-say.c'), 'utf8'), 'int main;');

  const out = path.join(dataDir, 'reply.wav');
  await eva.synthesize('  It costs $5\n"now" ', out, { rate: 2, pitch: 0.5 });
  assert.deepEqual(commands.at(-1).args.slice(1), ['HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Speech_OneCore\\Voices\\Tokens\\MSTTS_V110_enUS_EvaM',
    'Z:' + out.replaceAll('/', '\\'), 'It costs $5 "now"', '3', '-5']);
  eva.shutdown();
  assert.deepEqual([commands.at(-1).file, commands.at(-1).args, commands.at(-1).options.env.WINEPREFIX], ['wineserver', ['-k'], prefix]);
});

test('setup reads Eva out of a Windows ISO with 7-Zip and uses the packaged helper', async () => {
  const { windows } = fakeWindows(), dataDir = path.join(temp(), 'eva voice'), commands = [];
  const source = path.join(temp(), 'eva-say.c'); fs.writeFileSync(source, ''); fs.writeFileSync(source.replace(/c$/, 'exe'), 'MZ');
  // This computer calls 7-Zip 7zz, and the image keeps Windows in its second edition.
  const eva = create({ dataDir, source, spawn: fakeSpawn(commands, { fail: '7z', image: { windows, edition: '2/' } }), find: async () => null });
  eva.setup('/isos/Windows 10.iso');
  assert.deepEqual(await settle(eva), { installed: true, busy: false, error: null, source: null });

  const work = path.join(dataDir, 'unpacked'), extractions = commands.filter(command => command.file === '7zz').map(command => command.args);
  assert.deepEqual(extractions[0], ['x', '-y', '-ssc-', '-o' + work, '/isos/Windows 10.iso', 'sources/install.wim', 'sources/install.esd']);
  assert.deepEqual(extractions.slice(1).map(args => [args[3], args[4], args[5]]), ['', '1/', '2/'].map(edition =>
    ['-o' + path.join(work, 'tree'), path.join(work, 'sources/install.wim'), `${edition}Windows/Speech_OneCore/Engines/TTS/en-US`]));
  assert.equal(extractions[1].includes('Windows/System32/umpdc.dll'), true);
  assert.equal(fs.existsSync(work), false, 'the unpacked copy is removed');
  assert.equal(fs.existsSync(path.join(dataDir, 'prefix/drive_c/windows/Speech_OneCore/Engines/TTS/en-US/M1033Eva.APM')), true);
  assert.equal(commands.some(command => command.file === 'winegcc'), false, 'no compiler is needed');
  assert.equal(fs.readFileSync(path.join(dataDir, 'eva-say.exe'), 'utf8'), 'MZ');
  assert.equal(commands.at(-1).args[0], path.join(dataDir, 'eva-say.exe'));

  const noEva = create({ dataDir: temp(), source, spawn: fakeSpawn([], { image: { windows: temp(), edition: '1/' } }), find: async () => null });
  noEva.setup('/isos/install.esd');
  assert.match((await settle(noEva)).error, /This Windows image has no Eva voice\. Choose an English \(United States\)/);
  const noSevenZip = create({ dataDir: temp(), source, spawn: fakeSpawn([], { fail: ['7z', '7zz'] }), find: async () => null });
  noSevenZip.setup('/isos/Windows 10.iso');
  assert.match((await settle(noSevenZip)).error, /7z is not installed\. Install 7-Zip/);
});

test('setup explains a missing Windows installation, missing Wine and missing speech files', async () => {
  const source = path.join(temp(), 'eva-say.c'); fs.writeFileSync(source, '');
  const none = create({ dataDir: temp(), source, spawn: fakeSpawn([]), find: async () => null });
  none.setup();
  assert.match((await settle(none)).error, /No Windows installation with the Eva voice was found\. Mount your Windows/);

  const { windows } = fakeWindows();
  const noWine = create({ dataDir: temp(), source, spawn: fakeSpawn([], { fail: 'wine' }), find: async () => windows });
  noWine.setup();
  assert.match((await settle(noWine)).error, /wine is not installed\. Install Wine\./);
  const noCompiler = create({ dataDir: temp(), source, spawn: fakeSpawn([], { fail: 'winegcc' }), find: async () => windows });
  noCompiler.setup();
  assert.match((await settle(noCompiler)).error, /winegcc is not installed\. Install Wine's development tools/);

  fs.rmSync(path.join(windows, 'System32/umpdc.dll'));
  const partial = create({ dataDir: temp(), source, spawn: fakeSpawn([]), find: async () => windows });
  partial.setup();
  const status = await settle(partial);
  assert.match(status.error, /no System32\/umpdc\.dll/);
  assert.equal(status.installed, false);
});
