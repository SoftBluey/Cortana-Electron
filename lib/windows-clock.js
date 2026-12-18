const path = require('node:path');

const pad = value => String(value).padStart(2, '0');

// Clock's one-time alarms have a time picker but no calendar or seconds.
function creationArgs(item, now) {
  if (item?.kind === 'alarm') {
    const date = new Date(item.at);
    if (!Number.isSafeInteger(item.at) || !Number.isFinite(date.getTime()) || date <= now) return 'failed';
    const next = new Date(now);
    next.setHours(date.getHours(), date.getMinutes(), 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    if (next.getTime() !== item.at) return 'local';
    return ['-Kind', 'Alarm', '-Time', [date.getHours(), date.getMinutes()].map(pad).join(':'),
      '-Deadline', String(item.at)];
  }
  if (item?.kind !== 'timer') return 'failed';
  const { ms, label = '' } = item;
  if (!Number.isSafeInteger(ms) || ms <= 0 || typeof label !== 'string' ||
      label.length > 128 || /[\x00-\x1f\x7f]/.test(label)) return 'failed';
  if (ms >= 86400000 || ms % 1000) return 'local';
  const time = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, ms / 1000 % 60].map(pad).join(':');
  const args = ['-Kind', 'Timer', '-Time', time];
  if (label.trim()) args.push('-EncodedLabel', Buffer.from(label.trim()).toString('base64'));
  return args;
}

function windowsClock(directory, execFile, platform = process.platform) {
  let creating = false;
  function run(script, args, statuses) {
    return new Promise(resolve => {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-File', path.join(directory, script), ...args],
      { windowsHide: true, timeout: 30000, maxBuffer: 4096 }, (error, stdout) => {
        const status = stdout.trim();
        resolve(!error && statuses.includes(status) ? status : 'failed');
      });
    });
  }
  return {
    async create(item) {
      if (platform !== 'win32') return 'local';
      const args = creationArgs(item, new Date());
      if (!Array.isArray(args)) return args;
      if (creating) return 'busy';
      creating = true;
      try {
        return await run('create-clock-item.ps1', args, ['created', 'missing', 'busy', 'duplicate', 'check']);
      } finally {
        creating = false;
      }
    },
    dismiss(kind) {
      if (platform !== 'win32') return 'unsupported';
      if (!['alarm', 'timer', 'either'].includes(kind)) return 'failed';
      return run('dismiss-clock-alert.ps1', ['-Kind', kind], ['alarm', 'timer', 'none']);
    },
  };
}

module.exports = { windowsClock, creationArgs };
