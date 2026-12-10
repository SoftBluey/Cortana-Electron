const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
// WinRT speech and media bindings only exist on Windows; other platforms run without them.
if (process.platform !== 'win32') process.exit(0);
const root = path.resolve(__dirname, '..');
const pkg = require('../package.json');
// npm skips these optional Windows-only tools elsewhere. On Windows require the
// declared versions even when a previous generated binding happens to be cached.
for (const name of ['@microsoft/dynwinrt', '@microsoft/dynwinrt-codegen', '@microsoft/winappcli']) {
  const expected = pkg.optionalDependencies?.[name] ?? pkg.dependencies[name];
  let installed;
  try { installed = require(name + '/package.json').version; } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
  }
  if (installed !== expected) {
    console.error(`Windows bindings require ${name}@${expected} (found ${installed ?? 'nothing'}). Run npm ci --include=optional, then retry.`);
    process.exit(1);
  }
}
const inputs = JSON.stringify({ runtime: pkg.dependencies['@microsoft/dynwinrt'],
  generator: pkg.optionalDependencies['@microsoft/dynwinrt-codegen'], cli: pkg.optionalDependencies['@microsoft/winappcli'],
  bindings: pkg.winapp.jsBindings }) + fs.readFileSync(path.join(root, 'winapp.yaml'), 'utf8');
const signature = crypto.createHash('sha256').update(inputs).digest('hex');
const directory = path.join(root, '.winapp', 'bindings');
const stamp = path.join(directory, '.cortana-bindings.json');
let matches = false;
try { matches = JSON.parse(fs.readFileSync(stamp, 'utf8')).signature === signature && fs.existsSync(path.join(directory, 'index.js')); } catch (_) {}
if (process.argv.includes('--force') || !matches) {
  const cli = path.join(path.dirname(require.resolve('@microsoft/winappcli')), 'cli.js');
  execFileSync(process.execPath, [cli, 'restore'], { cwd: root, stdio: 'inherit' });
  fs.writeFileSync(stamp, JSON.stringify({ signature }));
} else console.log('WinRT bindings match the installed speech components.');
