// Only fonts and the taskbar ring verified against the local 1607 reference may enter a build.
const path = require('node:path');
const fs = require('node:fs/promises');
const { files, readVerified } = require('../lib/classic-assets');

module.exports = async ({ appOutDir }) => {
  const source = path.join(__dirname, '..', 'Cortana-1607');
  const destination = path.join(appOutDir, 'resources', 'Cortana-1607');
  let count = 0;
  for (const entry of files) {
    if (entry[3].startsWith('image/') && entry[0] !== 'TraySearchBox.png') continue;
    const bytes = await readVerified(source, entry).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!bytes) continue;
    await fs.mkdir(destination, { recursive: true });
    await fs.writeFile(path.join(destination, entry[0]), bytes, { mode: 0o644 });
    if (entry[0] === 'TraySearchBox.png') console.log('Verified local taskbar ring packaged');
    else count++;
  }
  console.log('Verified local 1607 fonts packaged: ' + count);
};
