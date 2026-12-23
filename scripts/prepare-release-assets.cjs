#!/usr/bin/env node
'use strict';

// Assemble and checksum-verify the 10 release assets for a GitHub draft release.
// Never creates, replaces or publishes releases itself.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..');

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--allow-dirty') args.allowDirty = true;
    else if (token === '--allow-unpushed') args.allowUnpushed = true;
    else if (['--linux-dir', '--win-setup', '--third-party-dir', '--out', '--notes'].includes(token)) {
      const value = argv[++i];
      if (!value) fail(`Missing value for ${token}`);
      args[token.slice(2)] = path.resolve(value);
    } else if (token === '--help' || token === '-h') {
      console.log('Usage: node scripts/prepare-release-assets.cjs --linux-dir <dir> --win-setup <exe> --third-party-dir <dir> --out <dir> [--notes <file>] [--allow-dirty] [--allow-unpushed]');
      process.exit(0);
    } else {
      fail(`Unknown argument: ${token}`);
    }
  }
  for (const required of ['linux-dir', 'win-setup', 'third-party-dir', 'out']) {
    if (!args[required]) fail(`Missing required --${required}`);
  }
  return args;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function verifyChecksumFile(sumPath) {
  const dir = path.dirname(sumPath);
  const lines = fs.readFileSync(sumPath, 'utf8').split(/\r?\n/).filter(Boolean);
  if (lines.length === 0) fail(`Empty checksum file: ${sumPath}`);
  for (const line of lines) {
    const match = line.match(/^([0-9a-fA-F]{64}) [ *](.+)$/);
    if (!match) fail(`Invalid checksum line in ${sumPath}: ${line}`);
    const [, expected, relName] = match;
    if (relName !== path.basename(relName)) fail(`Refusing path outside directory in ${sumPath}: ${relName}`);
    const filePath = path.join(dir, relName);
    if (!fs.existsSync(filePath)) fail(`Missing file listed in ${sumPath}: ${relName}`);
    const actual = sha256File(filePath);
    if (actual !== expected.toLowerCase()) {
      fail(`SHA-256 mismatch for ${relName}: expected ${expected.toLowerCase()}, got ${actual}`);
    }
  }
}

function git(...gitArgs) {
  return execFileSync('git', gitArgs, { cwd: repoRoot, encoding: 'utf8' }).trim();
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  const version = pkg.version;
  const manifest = fs.readFileSync(path.join(repoRoot, 'Package.appxmanifest'), 'utf8');
  const manifestMatch = manifest.match(/<Identity[\s\S]*?Version="([^"]+)"/);
  if (!manifestMatch || manifestMatch[1] !== `${version}.0`) {
    fail(`Package.appxmanifest version (${manifestMatch ? manifestMatch[1] : 'missing'}) does not match package.json (${version}.0)`);
  }

  if (!args.allowDirty && git('status', '--short') !== '') {
    fail('Working tree is not clean. Commit or stash changes first (or pass --allow-dirty).');
  }
  const head = git('rev-parse', 'HEAD');
  if (!args.allowUnpushed) {
    const originMain = git('rev-parse', 'origin/main');
    if (head !== originMain) {
      fail(`HEAD (${head}) does not match origin/main (${originMain}). Pass --allow-unpushed to override.`);
    }
  }

  const expectedLinux = [
    `Cortana-Electron-${version}.AppImage`,
    `cortana-electron_${version}_amd64.deb`,
    `cortana-electron-${version}.x86_64.rpm`,
    `Cortana-Electron-${version}-AppImage-runtime-source-x64.tar.gz`,
    `Cortana-Electron-${version}-AppImage-runtime-source-x64.tar.gz.sha256`,
  ];
  const expectedThirdParty = [
    `Cortana-Electron-${version}-third-party-source.tar.gz`,
    `Cortana-Electron-${version}-third-party-source.tar.gz.sha256`,
  ];
  const expectedWinName = `Cortana-Electron-Setup-${version}.exe`;
  const sourceName = `Cortana-Electron-${version}-source.tar.gz`;

  verifyChecksumFile(path.join(args['linux-dir'], 'SHA256SUMS-linux.txt'));
  verifyChecksumFile(path.join(args['linux-dir'], `Cortana-Electron-${version}-AppImage-runtime-source-x64.tar.gz.sha256`));
  verifyChecksumFile(path.join(args['third-party-dir'], `Cortana-Electron-${version}-third-party-source.tar.gz.sha256`));
  if (path.basename(args['win-setup']) !== expectedWinName || !fs.existsSync(args['win-setup'])) {
    fail(`Windows installer must exist and be named ${expectedWinName}`);
  }

  fs.mkdirSync(args.out, { recursive: true });
  for (const name of expectedLinux) {
    fs.copyFileSync(path.join(args['linux-dir'], name), path.join(args.out, name));
  }
  for (const name of expectedThirdParty) {
    fs.copyFileSync(path.join(args['third-party-dir'], name), path.join(args.out, name));
  }
  fs.copyFileSync(args['win-setup'], path.join(args.out, expectedWinName));

  const sourcePath = path.join(args.out, sourceName);
  execFileSync('git', ['archive', '--format=tar.gz', `--prefix=Cortana-Electron-${version}/`, '-o', sourcePath, head], { cwd: repoRoot });

  const entries = [...expectedLinux, ...expectedThirdParty, expectedWinName, sourceName].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (entries.length !== 9) fail(`Expected 9 release files before SHA256SUMS.txt, got ${entries.length}`);

  const lines = entries.map(name => `${sha256File(path.join(args.out, name))}  ${name}`);
  const sumPath = path.join(args.out, 'SHA256SUMS.txt');
  fs.writeFileSync(sumPath, `${lines.join('\n')}\n`, 'utf8');
  verifyChecksumFile(sumPath);

  console.log(`Prepared and verified 10 release assets for v${version} (${head}) in ${args.out}`);
  console.log(lines.join('\n'));
  const notesFlag = args.notes ? ` --notes-file "${args.notes}"` : ' --notes-file <RELEASE_NOTES.md>';
  console.log(`\nSuggested draft command:\ngh release create v${version} --draft --target ${head} --title "Cortana Electron ${version}"${notesFlag} "${entries.concat('SHA256SUMS.txt').map(f => path.join(args.out, f)).join('" "')}"`);
}

main();
