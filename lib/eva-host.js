const { spawn } = require('node:child_process');
const { wave } = require('./eva-audio');

const MAX_LINE_BYTES = 32 * 1024 * 1024;
const DEFAULT_IDLE_MS = 15 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 15000;
const ABORT_DRAIN_MS = 1500;

function abortError() {
  const error = new Error('Eva synthesis cancelled');
  error.name = 'AbortError';
  return error;
}

// Reuses one warm Windows PowerShell SAPI host so EvaToken.cs is compiled and
// the model is loaded once per session instead of on every utterance.
function createEvaHost({
  script,
  spawnProcess = (args, options) => spawn('powershell.exe', args, options),
  idleMs = DEFAULT_IDLE_MS,
  startTimeoutMs = DEFAULT_TIMEOUT_MS,
  callTimeoutMs = DEFAULT_TIMEOUT_MS,
  abortDrainMs = ABORT_DRAIN_MS,
} = {}) {
  let child = null;
  let readyPromise = null;
  let readyResolve = null;
  let readyReject = null;
  let nextId = 1;
  let stdoutBuffer = '';
  let idleTimer = null;
  let disposed = false;
  let active = null;
  const queue = [];

  function clearIdleTimer() {
    if (!idleTimer) return;
    clearTimeout(idleTimer);
    idleTimer = null;
  }

  function scheduleIdleStop() {
    clearIdleTimer();
    if (!child || active || queue.length || disposed || !idleMs) return;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (child && !active && !queue.length) stopWorker(new Error('Eva host idle timeout'));
    }, idleMs);
    idleTimer.unref?.();
  }

  function finishActive(error, value) {
    const job = active;
    if (!job) return;
    active = null;
    clearTimeout(job.timer);
    if (job.onAbort && job.signal) job.signal.removeEventListener('abort', job.onAbort);
    if (!job.settled) {
      job.settled = true;
      if (error) job.reject(error);
      else job.resolve(value);
    }
    pump();
  }

  function failQueue(error) {
    while (queue.length) {
      const job = queue.shift();
      if (job.onAbort && job.signal) job.signal.removeEventListener('abort', job.onAbort);
      if (!job.settled) {
        job.settled = true;
        job.reject(error);
      }
    }
  }

  function stopWorker(error = new Error('Eva host stopped')) {
    clearIdleTimer();
    const current = child;
    child = null;
    stdoutBuffer = '';
    const rejectReady = readyReject;
    readyPromise = readyResolve = readyReject = null;
    if (rejectReady) rejectReady(error);
    if (current) {
      try { current.stdin?.end(); } catch {}
      try { current.kill(); } catch {}
    }
    finishActive(error);
    failQueue(error);
  }

  function handleLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message;
    try { message = JSON.parse(trimmed); } catch {
      stopWorker(new Error('Invalid Eva host response'));
      return;
    }
    if (message.ready === true && readyResolve) {
      const resolve = readyResolve;
      readyResolve = readyReject = null;
      resolve();
      pump();
      return;
    }
    if (!active || message.id !== active.id) return;
    if (!message.ok || typeof message.pcmBase64 !== 'string') {
      finishActive(new Error(typeof message.error === 'string' ? message.error : 'Eva synthesis failed'));
      return;
    }
    let pcm;
    try { pcm = Buffer.from(message.pcmBase64, 'base64'); } catch {
      finishActive(new Error('Invalid Eva audio buffer'));
      return;
    }
    if (!pcm.length || pcm.length % 2 !== 0) {
      finishActive(new Error('Invalid Eva audio buffer'));
      return;
    }
    finishActive(null, wave(pcm));
  }

  function ensureWorker() {
    if (disposed) return Promise.reject(abortError());
    if (readyPromise) return readyPromise;
    clearIdleTimer();
    const proc = spawnProcess(
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-EvaServer'],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    child = proc;
    stdoutBuffer = '';
    readyPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (child === proc && readyReject) stopWorker(new Error('Eva host startup timeout'));
      }, startTimeoutMs);
      timer.unref?.();
      readyResolve = () => { clearTimeout(timer); resolve(); };
      readyReject = error => { clearTimeout(timer); reject(error); };
    });
    // Prevent unhandled rejection during background warm-up or races.
    readyPromise.catch(() => {});

    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', chunk => {
      if (child !== proc) return;
      stdoutBuffer += chunk;
      if (stdoutBuffer.length > MAX_LINE_BYTES) {
        stopWorker(new Error('Eva host output exceeded limit'));
        return;
      }
      let index;
      while ((index = stdoutBuffer.indexOf('\n')) !== -1) {
        const line = stdoutBuffer.slice(0, index);
        stdoutBuffer = stdoutBuffer.slice(index + 1);
        handleLine(line);
        if (child !== proc) return;
      }
    });
    proc.stderr?.on('data', () => {}); // Never log speech or internal script text.
    proc.stdin?.on('error', () => {});
    proc.once('error', () => { if (child === proc) stopWorker(new Error('Eva host failed to start')); });
    proc.once('exit', () => { if (child === proc) stopWorker(new Error('Eva host exited')); });
    return readyPromise;
  }

  function pump() {
    if (active || disposed) return;
    while (queue.length && (queue[0].settled || queue[0].signal?.aborted)) {
      const skipped = queue.shift();
      if (skipped.onAbort && skipped.signal) skipped.signal.removeEventListener('abort', skipped.onAbort);
      if (!skipped.settled) {
        skipped.settled = true;
        skipped.reject(abortError());
      }
    }
    if (!queue.length) {
      scheduleIdleStop();
      return;
    }
    if (!child || readyResolve) return;
    clearIdleTimer();
    const job = queue.shift();
    active = job;
    job.timer = setTimeout(() => {
      if (active === job) stopWorker(new Error('Eva synthesis timeout'));
    }, callTimeoutMs);
    job.timer.unref?.();
    if (job.signal) {
      // Let a fast (~30 ms) aborted utterance finish so the warm host stays alive;
      // only recycle the worker if it fails to drain promptly.
      if (job.onAbort) job.signal.removeEventListener('abort', job.onAbort);
      job.onAbort = () => {
        if (active !== job || job.settled) return;
        job.settled = true;
        job.reject(abortError());
        clearTimeout(job.timer);
        job.timer = setTimeout(() => {
          if (active === job) stopWorker(abortError());
        }, abortDrainMs);
        job.timer.unref?.();
      };
      job.signal.addEventListener('abort', job.onAbort, { once: true });
    }
    try {
      child.stdin.write(JSON.stringify({ id: job.id, text: job.text, pitch: job.pitch }) + '\n', 'utf8');
    } catch {
      stopWorker(new Error('Eva host write failed'));
    }
  }

  async function warm() {
    if (disposed) return;
    try { await ensureWorker(); } catch {}
  }

  function synthesize(text, pitch, signal) {
    if (disposed || signal?.aborted) return Promise.reject(abortError());
    const id = nextId++;
    const job = { id, text: String(text), pitch: Number(pitch), signal, settled: false, timer: null, onAbort: null };
    const promise = new Promise((resolve, reject) => {
      job.resolve = resolve;
      job.reject = reject;
    });
    if (signal) {
      job.onAbort = () => {
        const idx = queue.indexOf(job);
        if (idx !== -1) queue.splice(idx, 1);
        if (!job.settled) {
          job.settled = true;
          job.reject(abortError());
        }
      };
      signal.addEventListener('abort', job.onAbort, { once: true });
    }
    queue.push(job);
    ensureWorker().then(() => pump(), error => {
      const idx = queue.indexOf(job);
      if (idx !== -1) queue.splice(idx, 1);
      if (job.onAbort && job.signal) job.signal.removeEventListener('abort', job.onAbort);
      if (!job.settled) {
        job.settled = true;
        job.reject(error);
      }
      scheduleIdleStop();
    });
    return promise;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopWorker(abortError());
    failQueue(abortError());
  }

  return { warm, synthesize, dispose, get running() { return Boolean(child); } };
}

module.exports = { createEvaHost };
