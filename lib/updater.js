const https = require('node:https');
const { releaseInfo } = require('./release');

const { windowsInstaller } = require('./windows-update');
const endpoint = 'https://api.github.com/repos/SoftBluey/Cortana-Electron/releases/latest';
const interval = 6 * 60 * 60 * 1000;
const firstRetry = 5 * 60 * 1000;

async function fetchLatestRelease(currentVersion, cache, client = https) {
  const headers = { 'User-Agent': 'Cortana-Electron-Update-Check', Accept: 'application/vnd.github+json' };
  if (cache?.etag) headers['If-None-Match'] = cache.etag;
  let deadline;
  try {
    return await new Promise((resolve, reject) => {
      const req = client.get(endpoint, { headers, timeout: 10000 }, res => {
        res.on('error', reject);
        res.on('aborted', () => reject(new Error('Interrupted update response')));
        if (res.statusCode === 304 && cache?.etag) {
          res.resume();
          resolve(cache);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          const error = new Error('GitHub HTTP ' + res.statusCode);
          if ([403, 429, 503].includes(res.statusCode)) {
            const seconds = Number(res.headers?.['retry-after']);
            const reset = Number(res.headers?.['x-ratelimit-reset']);
            if (seconds > 0) error.retryAfter = seconds * 1000;
            else if (reset && res.headers?.['x-ratelimit-remaining'] === '0') error.retryAfter = reset * 1000 - Date.now();
          }
          reject(error);
          return;
        }
        let data = '', bytes = 0;
        res.setEncoding('utf8');
        res.on('data', chunk => {
          bytes += Buffer.byteLength(chunk);
          if (bytes > 1024 * 1024) {
            const error = new Error('Oversized update response');
            reject(error);
            req.destroy(error);
            return;
          }
          data += chunk;
        });
        res.on('end', () => {
          try {
            const release = JSON.parse(data);
            const result = releaseInfo(release, currentVersion);
            resolve({ result, installer: windowsInstaller(release, currentVersion), etag: res.headers?.etag });
          } catch (error) { reject(error); }
        });
      });
      req.on('error', reject);
      const abort = () => req.destroy(new Error('Update check timed out'));
      req.setTimeout(10000, abort);
      // A socket timeout alone cannot bound DNS or a response trickling in forever.
      deadline = setTimeout(abort, 15000);
    });
  } finally { clearTimeout(deadline); }
}

function createUpdater(currentVersion, notify, fetchRelease = fetchLatestRelease) {
  let status = { currentVersion }, cache, pending, timer, stopped = false;
  let due = Infinity, retry = firstRetry, blockedUntil = 0;
  function schedule(delay) {
    if (stopped) return;
    clearTimeout(timer);
    due = Date.now() + delay;
    timer = setTimeout(() => {
      if (Date.now() < blockedUntil) schedule(blockedUntil - Date.now());
      else void check();
    }, delay);
  }
  async function refresh() {
    clearTimeout(timer);
    try {
      cache = await fetchRelease(currentVersion, cache);
      status = { ...cache.result, checkedAt: Date.now() };
      retry = firstRetry;
      schedule(interval);
    } catch (error) {
      // Never offer a link after an unsuccessful or unverified response.
      cache = undefined;
      const wait = Math.min(24 * 60 * 60 * 1000, Math.max(0, error.retryAfter || 0));
      blockedUntil = Date.now() + wait;
      const delay = Math.max(wait, retry);
      retry = Math.min(interval, retry * 2);
      schedule(delay);
      status = { available: false, currentVersion, error: 'Could not check for updates.', retryAt: due };
    }
    if (!stopped) notify(status);
    return status;
  }
  function check() {
    if (stopped || Date.now() < blockedUntil) return Promise.resolve(status);
    if (!pending) pending = refresh().finally(() => { pending = null; });
    return pending;
  }
  return {
    start: () => schedule(5000),
    resume: () => { if (Date.now() >= due && !pending) schedule(1000); },
    stop: () => { stopped = true; clearTimeout(timer); },
    check,
    get status() { return status; },
    get installer() { return status.available ? cache?.installer : null; },
    get releaseUrl() { return status.available ? status.releaseUrl : null; },
  };
}

module.exports = { createUpdater, fetchLatestRelease };
