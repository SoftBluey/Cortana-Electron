const { execFileSync } = require('node:child_process');
const { createHash, randomBytes } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseArgs } = require('node:util');

const usage = 'node scripts/sync-linux.cjs --host SSH_ALIAS [--root HOME_RELATIVE_DIR] [--include UNTRACKED_FILE] [--run build|xvfb|desktop]';
const safeSegment = /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;
const privateNames = new Set(['.git', '.ssh', '.codex', '.aws', '.npmrc', 'node_modules', 'dist',
  '.verification', '.winapp', '.speech-models', '.appimage-tools']);
const isPrivate = filename => filename.toLowerCase().split('/').some(part =>
  privateNames.has(part) || /^\.env(?:\.|$)/.test(part) ||
  /^(?:secrets?|credentials?|id_rsa|id_ed25519)(?:\.|$)/.test(part) ||
  /\.(?:key|pem|p12|pfx)$/.test(part));

function sync() {
  const { values } = parseArgs({ options: {
    host: { type: 'string' }, root: { type: 'string' }, run: { type: 'string' },
    include: { type: 'string', multiple: true }, help: { type: 'boolean' },
  } });
  if (values.help) { console.log(usage); return; }

  const host = values.host ?? process.env.CORTANA_LINUX_HOST;
  const remoteRoot = values.root ?? process.env.CORTANA_LINUX_ROOT ?? 'cortana-validation';
  if (!host || !/^[A-Za-z0-9][A-Za-z0-9._-]*(?:@[A-Za-z0-9][A-Za-z0-9._-]*)?$/.test(host)) {
    throw new Error('Provide an SSH alias or user@host with --host or CORTANA_LINUX_HOST.');
  }
  if (!remoteRoot.split('/').every(part => safeSegment.test(part))) {
    throw new Error('The remote root must be a simple path relative to the SSH user’s home.');
  }
  if (values.run && !['build', 'xvfb', 'desktop'].includes(values.run)) throw new Error(usage);

  let cwd;
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', cwd: cwd ?? process.cwd(), maxBuffer: 8 * 1024 * 1024 });
  cwd = fs.realpathSync(git('rev-parse', '--show-toplevel').trim());
  const head = git('rev-parse', 'HEAD').trim();
  const tracked = git('ls-files', '--cached', '-z').split('\0').filter(Boolean);
  const includes = (values.include ?? []).map(name => name.replaceAll('\\', '/').replace(/^\.\//, ''));
  if (includes.length) {
    const untracked = new Set(git('ls-files', '--others', '--exclude-standard', '-z').split('\0'));
    for (const name of includes) if (!untracked.has(name)) throw new Error('Not an untracked, unignored source path: ' + name);
  }

  const archiveDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'cortana-source-'));
  const archive = path.join(archiveDirectory, 'snapshot.tar.gz');
  const label = new Date().toISOString().replace(/[-:.]/g, '') + '-' + head.slice(0, 12) + '-' + randomBytes(3).toString('hex');
  const target = remoteRoot + '/snapshots/' + label;
  const commandOptions = { stdio: 'inherit' };
  try {
    const staged = path.join(archiveDirectory, 'source');
    const checksums = [];
    for (const filename of [...new Set([...tracked, ...includes])].sort()) {
      if (isPrivate(filename) || filename.split('/').some(part => part === '' || part === '..' || part === '.') ||
          /[\\\x00-\x1f\x7f]/.test(filename)) throw new Error('Refusing to transfer this path: ' + filename);
      const from = path.join(cwd, filename);
      const info = fs.lstatSync(from, { throwIfNoEntry: false });
      if (!info) continue; // A tracked deletion belongs in this snapshot.
      const resolved = fs.realpathSync(from);
      if (!info.isFile() || info.isSymbolicLink() || !resolved.startsWith(cwd + path.sep)) {
        throw new Error('Expected a regular file within the checkout: ' + filename);
      }
      const bytes = fs.readFileSync(resolved);
      const to = path.join(staged, filename);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, bytes, { flag: 'wx', mode: info.mode });
      checksums.push(createHash('sha256').update(bytes).digest('hex') + '  source/' + filename);
    }
    const manifest = checksums.join('\n') + '\n';
    const digest = createHash('sha256').update(manifest).digest('hex');
    fs.writeFileSync(path.join(archiveDirectory, 'SHA256SUMS'), manifest);
    fs.writeFileSync(path.join(archiveDirectory, 'snapshot.json'), JSON.stringify({
      head, sourceManifestSha256: digest, files: checksums.length, includedUntracked: includes,
    }, null, 2) + '\n');

    execFileSync(process.platform === 'win32' ? 'tar.exe' : 'tar', [
      '-czf', archive, '-C', archiveDirectory, 'source', 'SHA256SUMS', 'snapshot.json',
    ], commandOptions);
    const ssh = command => execFileSync('ssh', ['-o', 'BatchMode=yes', host, command], commandOptions);
    ssh('set -eu; umask 077; mkdir -p "$HOME/' + remoteRoot + '/snapshots"; mkdir "$HOME/' + target + '"');
    execFileSync('scp', ['-q', '-o', 'BatchMode=yes', archive, host + ':' + target + '/snapshot.tar.gz'], commandOptions);
    ssh('set -eu; umask 077; cd "$HOME/' + target + '"; tar -xzf snapshot.tar.gz; ' +
      'printf "%s  %s\\n" ' + digest + ' SHA256SUMS | sha256sum --strict --check; ' +
      'sha256sum --strict --check --quiet SHA256SUMS; rm -- snapshot.tar.gz');
    console.log('Verified snapshot: ' + host + ':~/' + target + '/source');
    console.log('Git base: ' + head + '\nSource manifest SHA-256: ' + digest);
    if (values.run) ssh('cd "$HOME/' + target + '/source" && bash scripts/validate-linux.sh --' + values.run);
  } finally {
    fs.rmSync(archiveDirectory, { recursive: true, force: true });
  }
}

try { sync(); } catch (error) {
  console.error(error.message);
  process.exitCode = error.status || 1;
}
