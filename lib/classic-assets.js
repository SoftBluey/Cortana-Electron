// The build checks the same manifest before shipping. Keep the system and
// bundled icon fallbacks for missing or damaged files at runtime.
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const path = require('node:path');

const files = [
  ['TraySearchBox.png', 1415, '704a768c3af6fc10f4b8d311e65d437284d94abb73c0efa47eb1301bfdc22501', 'image/png'],
  ['SegoeUISoundlines.ttf', 4728, '01fd878e4d9acd16aaf255a57548453d42097dac54ecd1175bd86510e3283c9f', 'Soundlines 1607'],
  ['segoeui.ttf', 910052, '009295cb8d529bfa6920317997eb3ebe0325c5ce1d3d7385ce7b9fed3c2d41d5', 'UI 1607', '400'],
  ['segoeuil.ttf', 864272, '0d32f374426334e8fb53e8dfd44509a1162eb059ea70c01b4de22111c6fcb10d', 'UI 1607', '300'],
  ['segoeuisl.ttf', 802408, '96b08997a68f989aed2fb9bbc691fd81d3885bd85fb98b51f937cba3f9ca9dec', 'UI 1607', '350'],
  ['seguisb.ttf', 925716, 'c6e214d8a89324d5d814f6e3bd42bcece02ef96d1f497e7acd9d5245a3192293', 'UI 1607', '600'],
  ['segoeuib.ttf', 898328, 'c058fb5c59342f7d752977b294ebea5cbb3b886b7f81578712fe2e708e815c44', 'UI 1607', '700'],
  ['CortanaSearch.woff', 23476, '04f957606272b92266a3ce081add618b0c62e3f59b008dd8a0272266f5f4477a', 'Search 1607'],
  ['CortMDL2.ttf', 41644, '86ca9580583a1e3df2813e4d8aa85f509e362cc0b4f8ddef4674426b97928757', 'Cortana 1607'],
  ['segmdl2.ttf', 175280, 'e94fd7d497b2fdc55a5ab2065a0fe2b68114c4d954b829dfdb8b08e7087427a8', 'Segoe 1607'],
  ['Folder.ico', 51902, '75bd3b8f6c7e73feb6bff670ba267c562e12ffc04be33dcff901dea88ff80f67', 'image/x-icon'],
  ['MusicRecoPlaceholder.png', 2513, '6ce3d78b7a253a3e08996f393c2ed5a18260c126482eb7adcf0128dd45277d90', 'image/png'],
];

async function readVerified(directory, [name, size, digest]) {
  const file = path.join(directory, name);
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.size !== size) throw Error('Unexpected resource size for ' + name);
  const bytes = await fs.readFile(file);
  if (createHash('sha256').update(bytes).digest('hex') !== digest) throw Error('Unexpected resource hash for ' + name);
  return bytes;
}

const installedFaces = {
  'Soundlines 1607': 'Segoe UI Soundlines',
  'Cortana 1607': 'Cortana MDL2 Assets',
  'Segoe 1607': 'Segoe MDL2 Assets',
};

async function install(directory = '', doc, Face, { useInstalled = true } = {}) {
  const ready = doc.documentElement ? Promise.resolve() :
    new Promise(resolve => doc.addEventListener('DOMContentLoaded', resolve, { once: true }));
  await Promise.all(files.map(async entry => {
    const [name, , , type, weight] = entry;
    try {
      const bytes = path.isAbsolute(directory) ? await readVerified(directory, entry).catch(() => null) : null;
      const installed = useInstalled && installedFaces[type];
      if (!bytes && !installed) return;
      await ready;
      const root = doc.documentElement;
      if (type.startsWith('image/')) {
        const id = name === 'TraySearchBox.png' ? 'tray' : name === 'Folder.ico' ? 'folder' : 'music';
        root.style.setProperty('--classic-' + id, 'url(data:' + type + ';base64,' + bytes.toString('base64') + ')');
        root.classList.add('classic-' + id);
      } else {
        const source = bytes ? new Uint8Array(bytes) : 'local("' + installed + '")';
        const face = await new Face(type, source, weight ? { weight } : {}).load();
        doc.fonts.add(face);
        if (weight && weight !== '400') return;
        const names = { 'Soundlines 1607': 'classic-soundlines', 'UI 1607': 'classic-type', 'Cortana 1607': 'classic-rail', 'Search 1607': 'classic-search', 'Segoe 1607': 'classic-symbols' };
        root.classList.add(names[type]);
      }
    } catch {
      // Missing or unavailable reference files leave the bundled fallback intact.
    }
  }));
}

module.exports = { install, files, readVerified };
