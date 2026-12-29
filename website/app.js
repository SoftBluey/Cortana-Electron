(() => {
  // Pure-JS GIF89a decoder matching Cortana Electron's lib/gif-decoder.js
  function decodeGifLzw(minCodeSize, data, pixelCount) {
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;

    const prefix = new Int32Array(4096);
    const suffix = new Uint8Array(4096);
    const stack = new Uint8Array(4096);
    const out = new Uint8Array(pixelCount);

    for (let i = 0; i < clearCode; i++) suffix[i] = i;

    let bitPos = 0;
    const totalBits = data.length * 8;
    const readCode = () => {
      let code = 0;
      for (let i = 0; i < codeSize; i++) {
        if (bitPos >= totalBits) return eoiCode;
        const byteIdx = bitPos >> 3;
        const bitIdx = bitPos & 7;
        if ((data[byteIdx] >> bitIdx) & 1) code |= 1 << i;
        bitPos++;
      }
      return code;
    };

    let outPos = 0;
    let prevCode = -1;
    let firstChar = 0;

    while (outPos < pixelCount) {
      const code = readCode();
      if (code === eoiCode) break;
      if (code === clearCode) {
        codeSize = minCodeSize + 1;
        nextCode = eoiCode + 1;
        prevCode = -1;
        continue;
      }
      if (prevCode === -1) {
        out[outPos++] = suffix[code];
        prevCode = code;
        firstChar = code;
        continue;
      }
      let cur = code;
      let sp = 0;
      if (cur >= nextCode) {
        stack[sp++] = firstChar;
        cur = prevCode;
      }
      while (cur >= clearCode) {
        stack[sp++] = suffix[cur];
        cur = prefix[cur];
      }
      firstChar = suffix[cur];
      stack[sp++] = firstChar;
      while (sp > 0 && outPos < pixelCount) {
        out[outPos++] = stack[--sp];
      }
      if (nextCode < 4096) {
        prefix[nextCode] = prevCode;
        suffix[nextCode] = firstChar;
        nextCode++;
        if (nextCode === (1 << codeSize) && codeSize < 12) codeSize++;
      }
      prevCode = code;
    }
    return out;
  }

  function decodeGif(buffer) {
    const bytes = new Uint8Array(buffer);
    let p = 6; // Skip GIF89a header
    const width = bytes[p] | (bytes[p + 1] << 8);
    const height = bytes[p + 2] | (bytes[p + 3] << 8);
    const packed = bytes[p + 4];
    p += 7;

    let globalTable = null;
    if (packed & 0x80) {
      const size = 1 << ((packed & 0x07) + 1);
      globalTable = bytes.subarray(p, p + size * 3);
      p += size * 3;
    }

    const readSubBlocks = () => {
      const chunks = [];
      let total = 0;
      while (p < bytes.length) {
        const len = bytes[p++];
        if (len === 0) break;
        chunks.push(bytes.subarray(p, p + len));
        total += len;
        p += len;
      }
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      return merged;
    };

    const frames = [];
    let previous = new Uint8Array(width * height);
    let prevDisposal = 0;
    let gce = { delay: 40, disposal: 0, transparent: -1 };

    while (p < bytes.length) {
      const block = bytes[p++];
      if (block === 0x3b) break; // Trailer
      if (block === 0x21) {
        const label = bytes[p++];
        if (label === 0xf9) {
          p++; // block size (4)
          const gPacked = bytes[p++];
          const delayCs = bytes[p] | (bytes[p + 1] << 8);
          p += 2;
          const transIdx = bytes[p++];
          p++; // terminator
          gce = {
            delay: Math.max(delayCs * 10, 20),
            disposal: (gPacked >> 2) & 0x07,
            transparent: (gPacked & 0x01) ? transIdx : -1,
          };
        } else {
          readSubBlocks();
        }
      } else if (block === 0x2c) {
        const left = bytes[p] | (bytes[p + 1] << 8);
        const top = bytes[p + 2] | (bytes[p + 3] << 8);
        const pw = bytes[p + 4] | (bytes[p + 5] << 8);
        const ph = bytes[p + 6] | (bytes[p + 7] << 8);
        const iPacked = bytes[p + 8];
        p += 9;

        let colorTable = globalTable;
        if (iPacked & 0x80) {
          const size = 1 << ((iPacked & 0x07) + 1);
          colorTable = bytes.subarray(p, p + size * 3);
          p += size * 3;
        }
        const minCodeSize = bytes[p++];
        const compressed = readSubBlocks();
        const indices = decodeGifLzw(minCodeSize, compressed, pw * ph);

        const frame = new Uint8Array(width * height);
        if (prevDisposal === 0 || prevDisposal === 1) frame.set(previous);

        const numColors = colorTable ? colorTable.length / 3 : 0;
        const lums = new Uint8Array(numColors);
        for (let i = 0; i < numColors; i++) {
          const r = colorTable[i * 3];
          const g = colorTable[i * 3 + 1];
          const b = colorTable[i * 3 + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          lums[i] = lum < 10 ? 0 : Math.round(lum);
        }

        const interlaced = Boolean(iPacked & 0x40);
        const passStarts = [0, 4, 2, 1];
        const passSteps = [8, 8, 4, 2];
        let srcRow = 0;
        const writeRow = dstY => {
          const rowOff = (top + dstY) * width + left;
          const srcOff = srcRow * pw;
          for (let x = 0; x < pw; x++) {
            const idx = indices[srcOff + x];
            if (idx === gce.transparent) continue;
            if (idx < numColors) frame[rowOff + x] = lums[idx];
          }
          srcRow++;
        };
        if (interlaced) {
          for (let pass = 0; pass < 4; pass++) {
            for (let y = passStarts[pass]; y < ph; y += passSteps[pass]) writeRow(y);
          }
        } else {
          for (let y = 0; y < ph; y++) writeRow(y);
        }

        frames.push({ data: frame, delay: gce.delay });
        previous = gce.disposal === 2 ? new Uint8Array(width * height) : frame;
        prevDisposal = gce.disposal;
        gce = { delay: 40, disposal: 0, transparent: -1 };
      } else {
        break;
      }
    }
    return { width, height, frames };
  }

  // Exact Cortana Electron GifRenderer + AnimationManager idle/hop state machine
  const FILES = {
    entrance: '/assets/circle_entrance.gif',
    transition_to_idle: '/assets/circle_transition_idle.gif',
    static: '/assets/circle_static.gif',
    idle_start: '/assets/circle_idle_start.gif',
    idle_mid: '/assets/circle_idle_mid.gif',
    idle_end: '/assets/circle_idle_end.gif',
    idle_start_to_hop: '/assets/circle_idle_start_to_hop.gif',
    idle_mid_to_hop: '/assets/circle_idle_mid_to_hop.gif',
    idle_end_to_hop: '/assets/circle_idle_end_to_hop.gif',
    hop: '/assets/circle_hop.gif',
  };
  const IDLE_SEQUENCE = ['idle_start', 'idle_mid', 'idle_end'];
  const IDLE_TO_HOP = ['idle_start_to_hop', 'idle_mid_to_hop', 'idle_end_to_hop'];
  const IDLE_RATES = { idle_start: 0.85, idle_mid: 0.72, idle_end: 0.72 };

  const decodedCache = new Map();
  function loadClip(name) {
    if (!decodedCache.has(name)) {
      const promise = fetch(FILES[name])
        .then(res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        })
        .then(decodeGif);
      decodedCache.set(name, promise);
      promise.catch(() => decodedCache.delete(name));
    }
    return decodedCache.get(name);
  }

  const canvas = document.getElementById('hero-orb-canvas');
  const orbBtn = document.getElementById('hero-orb-btn');
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (canvas) {
    const ctx = canvas.getContext('2d');
    const [R, G, B] = [224, 24, 42]; // Crimson red matching brand mark
    const palette = new Uint32Array(256);
    for (let v = 1; v < 256; v++) {
      const norm = v / 255;
      const alpha = Math.min(255, Math.round(Math.pow(norm, 0.85) * 255));
      const boost = 0.65 + 0.35 * norm;
      const rr = Math.min(255, Math.round(R * boost + (norm > 0.85 ? (norm - 0.85) * 180 : 0)));
      const gg = Math.min(255, Math.round(G * boost + (norm > 0.85 ? (norm - 0.85) * 90 : 0)));
      const bb = Math.min(255, Math.round(B * boost + (norm > 0.85 ? (norm - 0.85) * 95 : 0)));
      palette[v] = (alpha << 24) | (bb << 16) | (gg << 8) | rr;
    }

    let imageData = null;
    let currentClip = null;
    let frameIndex = 0;
    let playbackRate = 1;
    let timer = null;
    let nextFrameAt = null;
    let onFinish = null;
    let finishing = false;
    let generation = 0;
    let idlePlaying = false;
    let idleCycleIndex = 1;
    let paused = document.hidden;

    function drawFrame(clip, idx) {
      const frame = clip.frames[idx];
      if (!frame) return;
      if (canvas.width !== clip.width || canvas.height !== clip.height) {
        canvas.width = clip.width;
        canvas.height = clip.height;
        imageData = ctx.createImageData(clip.width, clip.height);
      }
      if (!imageData) imageData = ctx.createImageData(clip.width, clip.height);
      const rgba = new Uint32Array(imageData.data.buffer);
      const src = frame.data;
      for (let i = 0; i < src.length; i++) {
        const v = src[i];
        rgba[i] = v ? palette[v] : 0;
      }
      ctx.putImageData(imageData, 0, 0);
    }

    function stopPlayback() {
      clearTimeout(timer);
      timer = null;
      nextFrameAt = null;
      finishing = false;
      onFinish = null;
    }

    function tick() {
      if (paused || !currentClip) return;
      if (finishing) {
        const cb = onFinish;
        stopPlayback();
        if (cb) cb();
        return;
      }
      const now = performance.now();
      const delay = currentClip.frames[frameIndex].delay / (playbackRate || 1);
      if (nextFrameAt == null || now - nextFrameAt > delay) nextFrameAt = now;
      nextFrameAt += delay;
      drawFrame(currentClip, frameIndex);
      frameIndex++;
      if (frameIndex >= currentClip.frames.length) {
        finishing = true;
      }
      timer = setTimeout(tick, Math.max(0, nextFrameAt - performance.now()));
    }

    async function playOneShot(name, rate, cb) {
      const gen = ++generation;
      stopPlayback();
      const clip = await loadClip(name);
      if (gen !== generation) return;
      currentClip = clip;
      frameIndex = 0;
      playbackRate = rate || 1;
      onFinish = cb;
      finishing = false;
      nextFrameAt = null;
      if (paused) {
        drawFrame(clip, 0);
      } else {
        tick();
      }
    }

    function playIdleStep() {
      const gen = generation;
      if (!idlePlaying) return;
      const key = IDLE_SEQUENCE[idleCycleIndex];
      const nextKey = IDLE_SEQUENCE[(idleCycleIndex + 1) % IDLE_SEQUENCE.length];
      void loadClip(nextKey);
      void loadClip(IDLE_TO_HOP[idleCycleIndex]);
      void playOneShot(key, IDLE_RATES[key], () => {
        if (!idlePlaying) return;
        idleCycleIndex = (idleCycleIndex + 1) % IDLE_SEQUENCE.length;
        playIdleStep();
      });
    }

    function startIdleCycle() {
      idlePlaying = true;
      idleCycleIndex = 1; // Cortana Electron starts idle cycle on idle_mid
      playIdleStep();
    }

    function transitionToIdle() {
      void loadClip('idle_mid');
      void playOneShot('transition_to_idle', 1, () => startIdleCycle());
    }

    function triggerHop() {
      if (reducedMotion) return;
      const transition = idlePlaying ? IDLE_TO_HOP[idleCycleIndex] : null;
      idlePlaying = false;
      void loadClip('hop');
      void loadClip('transition_to_idle');
      if (transition) {
        void playOneShot(transition, 1, () => {
          void playOneShot('hop', 1, () => transitionToIdle());
        });
      } else {
        void playOneShot('hop', 1, () => transitionToIdle());
      }
    }

    if (orbBtn) {
      orbBtn.addEventListener('click', triggerHop);
    }

    document.addEventListener('visibilitychange', () => {
      paused = document.hidden;
      if (paused) {
        clearTimeout(timer);
        timer = null;
      } else if (currentClip && !reducedMotion) {
        nextFrameAt = null;
        tick();
      }
    });

    if (reducedMotion) {
      loadClip('static').then(clip => drawFrame(clip, 0)).catch(() => {});
    } else {
      void loadClip('transition_to_idle');
      void loadClip('idle_mid');
      void playOneShot('entrance', 1, () => transitionToIdle());
    }
  }

  // Live latest release version & Windows setup download link from GitHub
  const versionEl = document.getElementById('latest-version');
  const winBtn = document.getElementById('download-windows-btn');
  if (versionEl || winBtn) {
    fetch('https://api.github.com/repos/SoftBluey/Cortana-Electron/releases/latest', {
      headers: { Accept: 'application/vnd.github+json' },
    })
      .then(res => (res.ok ? res.json() : null))
      .then(release => {
        if (!release || !release.tag_name) return;
        if (versionEl) versionEl.textContent = release.tag_name;
        if (winBtn && Array.isArray(release.assets)) {
          const setup = release.assets.find(a => /^Cortana-Electron-Setup-.*\.exe$/i.test(a.name));
          if (setup && setup.browser_download_url) winBtn.href = setup.browser_download_url;
        }
      })
      .catch(() => {});
  }
})();
