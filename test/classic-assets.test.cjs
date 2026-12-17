const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { install } = require('../lib/classic-assets');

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
  await install(dir, doc, Face);
  await fs.writeFile(path.join(dir, 'CortMDL2.ttf'), Buffer.alloc(41644));
  await fs.writeFile(path.join(dir, 'segmdl2.ttf'), 'truncated');
  await fs.writeFile(path.join(dir, 'Folder.ico'), Buffer.alloc(51902));
  await fs.mkdir(path.join(dir, 'MusicRecoPlaceholder.png'));
  await install(dir, doc, Face);
  assert.deepEqual(attempts, []);
});
