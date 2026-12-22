// Both desktop targets must carry the same verified resources as the renderer preview.
const fs = require('node:fs/promises');
const path = require('node:path');
const { files, readVerified } = require('../lib/classic-assets');

module.exports = async ({ appOutDir, electronPlatformName }) => {
  if (electronPlatformName === 'win32') {
    if (process.env.CORTANA_WITHOUT_EVA === '1') {
      console.log('Skipping packaged Eva verification (CORTANA_WITHOUT_EVA=1).');
    } else {
      const count = await require('../lib/eva-bank').verifyBank(path.join(appOutDir, 'resources', 'voice', 'eva'));
      console.log('Verified the packaged Eva model and ' + count + ' recordings.');
    }
  }
  const source = path.join(__dirname, '..', 'build', 'Cortana-1607');
  const destination = path.join(appOutDir, 'resources', 'Cortana-1607');
  await fs.mkdir(destination, { recursive: true });
  for (const entry of files) {
    const bytes = await readVerified(source, entry);
    await fs.writeFile(path.join(destination, entry[0]), bytes, { mode: 0o644 });
    await readVerified(destination, entry);
  }
  console.log('Packaged and verified all ' + files.length + ' Cortana 1607 resources.');
};
