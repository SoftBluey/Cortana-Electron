const path = require('node:path');
const { randomBytes } = require('node:crypto');

const pad = value => String(value).padStart(2, '0');
const validLabel = label => typeof label === 'string' && label.length <= 128 && !/[\x00-\x1f\x7f]/.test(label);
const tag = id => ` [Cortana ${id}]`;
const spokenName = name => name.replace(/ \[Cortana [a-f0-9]{8}\]$/, '');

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
  if (!Number.isSafeInteger(ms) || ms <= 0 || !validLabel(label)) return 'failed';
  if (ms >= 86400000 || ms % 1000) return 'local';
  const time = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, ms / 1000 % 60].map(pad).join(':');
  const args = ['-Kind', 'Timer', '-Time', time];
  if (label.trim()) args.push('-EncodedLabel', Buffer.from(label.trim()).toString('base64'));
  return args;
}

function windowsClock(directory, execFile, platform = process.platform) {
  // Only the main process can claim a timer, and only after Clock confirms it.
  // Forget claims on restart. Clock can recycle automation IDs across cards.
  const timers = new Map();
  let editing = false;
  function run(script, args) {
    return new Promise(resolve => {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-File', path.join(directory, script), ...args],
      { windowsHide: true, timeout: 30000, maxBuffer: 4096 }, (error, stdout) => {
        resolve(error ? null : stdout.trim());
      });
    });
  }
  return {
    async create(item) {
      if (platform !== 'win32') return 'local';
      const args = creationArgs(item, new Date());
      if (!Array.isArray(args)) return args;
      if (editing) return 'busy';
      editing = true;
      try {
        const id = randomBytes(4).toString('hex');
        const track = item.kind === 'timer' && validLabel((item.label || '') + tag(id));
        if (track) args.push('-TimerId', id);
        const started = Date.now();
        const status = await run('create-clock-item.ps1', args);
        if (track && status?.startsWith('created:')) {
          const name = Buffer.from(status.slice(8), 'base64').toString();
          if (!validLabel(name) || !name.endsWith(tag(id))) return 'check';
          for (const [key, timer] of timers) if (timer.expires < started) timers.delete(key);
          timers.set(name, { id, time: args[3], due: started + item.ms, expires: started + item.ms + 3600000 });
          return 'created';
        }
        return ['created', 'missing', 'busy', 'duplicate', 'check'].includes(status) ? status : 'failed';
      } finally {
        editing = false;
      }
    },
    async ringingTimers() {
      if (platform !== 'win32') return [];
      const result = await run('dismiss-clock-alert.ps1', ['-ListTimers']);
      try {
        const labels = JSON.parse(result);
        return Array.isArray(labels) && labels.every(validLabel) ? labels.map(spokenName) : null;
      } catch { return null; }
    },
    async dismiss(kind, label) {
      if (platform !== 'win32') return 'unsupported';
      if (!['alarm', 'timer', 'either'].includes(kind)) return 'failed';
      const args = ['-Kind', kind];
      if (label !== undefined) {
        if (kind !== 'timer' || !validLabel(label) || !label.trim()) return 'failed';
        args.push('-EncodedLabel', Buffer.from(label.trim()).toString('base64'));
      }
      const result = await run('dismiss-clock-alert.ps1', [...args, '-ReportTimer']);
      if (kind !== 'alarm' && result?.startsWith('timer:')) {
        const name = Buffer.from(result.slice(6), 'base64').toString();
        const timer = timers.get(name);
        timers.delete(name);
        if (timer && !editing && Date.now() >= timer.due - 2000 && Date.now() < timer.expires) {
          // Dismissal already succeeded. Cleanup is best effort and must never
          // hold up the spoken confirmation.
          editing = true;
          void run('create-clock-item.ps1', ['-RemoveFinished', '-Kind', 'Timer', '-Time', timer.time,
            '-TimerId', timer.id, '-EncodedLabel', Buffer.from(name).toString('base64')])
            .catch(() => {}).finally(() => { editing = false; });
        }
        return 'timer';
      }
      if (kind === 'timer' && result === 'none' && !editing) {
        const now = Date.now();
        for (const [key, entry] of timers) if (entry.expires <= now) timers.delete(key);
        const wanted = label?.trim().toLowerCase();
        const matches = [...timers.entries()].filter(([name]) => !wanted || spokenName(name).toLowerCase() === wanted);
        if (matches.length === 1) {
          const [name, timer] = matches[0];
          const flag = now < timer.due ? '-RemoveActive' : '-RemoveFinished';
          editing = true;
          try {
            const removed = await run('create-clock-item.ps1', [flag, '-Kind', 'Timer', '-Time', timer.time,
              '-TimerId', timer.id, '-EncodedLabel', Buffer.from(name).toString('base64')]);
            if (removed === 'removed') {
              timers.delete(name);
              return flag === '-RemoveActive' ? 'cancelled' : 'timer';
            }
          } finally {
            editing = false;
          }
        }
      }
      const allowed = kind === 'either' ? ['alarm', 'timer', 'none'] : [kind, 'none'];
      return allowed.includes(result) ? result : 'failed';
    },
  };
}

module.exports = { windowsClock, creationArgs };
