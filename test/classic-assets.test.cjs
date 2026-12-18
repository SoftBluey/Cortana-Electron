const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { files, install, readVerified } = require('../lib/classic-assets');

test('the desktop packager includes the complete verified 1607 set in a fresh install', async t => {
  const appOutDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-package-'));
  t.after(() => fs.rm(appOutDir, { recursive: true, force: true }));
  const hook = require('../package.json').build.afterPack;
  await require(path.join(__dirname, '..', hook))({ appOutDir });
  const directory = path.join(appOutDir, 'resources', 'Cortana-1607');
  assert.equal(files.length, 12);
  assert.deepEqual((await fs.readdir(directory)).sort(), files.map(([name]) => name).sort());
  for (const entry of files) await readVerified(directory, entry);
});

test('missing, truncated and same-size substitute resources leave bundled icons in place', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cortana-icons-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const attempts = [];
  const doc = { documentElement: {
    classList: { add: name => attempts.push(name) },
    style: { setProperty: name => attempts.push(name) },
  } };
  class Face {
    constructor(name) { attempts.push(name); }
  }
  await install(dir, doc, Face, { useInstalled: false });
  await fs.writeFile(path.join(dir, 'CortMDL2.ttf'), Buffer.alloc(41644));
  await fs.writeFile(path.join(dir, 'segmdl2.ttf'), 'truncated');
  await fs.writeFile(path.join(dir, 'Folder.ico'), Buffer.alloc(51902));
  await fs.mkdir(path.join(dir, 'MusicRecoPlaceholder.png'));
  await install(dir, doc, Face, { useInstalled: false });
  assert.deepEqual(attempts, []);
});

test('installed fonts use the named legacy faces and fall back if a face is absent', async () => {
  const classes = [], loaded = [], requested = [];
  const doc = { documentElement: { classList: { add: name => classes.push(name) } },
    fonts: { add: face => loaded.push(face.name) } };
  class Face {
    constructor(name, source) {
      this.name = name;
      this.source = source;
      requested.push(source);
    }
    async load() {
      if (this.source !== 'local("Segoe MDL2 Assets")') throw Error('Face is not installed');
      return this;
    }
  }
  await install('', doc, Face);
  assert.deepEqual(requested.sort(), [
    'local("Cortana MDL2 Assets")', 'local("Segoe MDL2 Assets")', 'local("Segoe UI Soundlines")',
  ]);
  assert.deepEqual(loaded, ['Segoe 1607']);
  assert.deepEqual(classes, ['classic-symbols']);
});
