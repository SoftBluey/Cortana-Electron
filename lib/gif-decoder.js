const fs = require('node:fs/promises');
const { parseGIF } = require('gifuct-js');

const MAX_LZW_STACK = 4096;
const lzwPrefix = new Int32Array(MAX_LZW_STACK);
const lzwSuffix = new Uint8Array(MAX_LZW_STACK);
const lzwStack = new Uint8Array(MAX_LZW_STACK + 1);
let lzwScratch = new Uint8Array(0);

// Typed-array GIF LZW decoder matching gifuct-js semantics without boxed Array churn.
function decodeLzw(minCodeSize, data, pixelCount) {
  if (lzwScratch.length < pixelCount) lzwScratch = new Uint8Array(pixelCount);
  const dst = lzwScratch;
  const prefix = lzwPrefix;
  const suffix = lzwSuffix;
  const stack = lzwStack;
  const dataLen = data.length;
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  let available = clear + 2;
  let oldCode = -1;
  let codeSize = minCodeSize + 1;
  let codeMask = (1 << codeSize) - 1;

  for (let c = 0; c < clear; c++) {
    prefix[c] = 0;
    suffix[c] = c;
  }

  let datum = 0, bits = 0, first = 0, top = 0, bi = 0, pi = 0;
  while (pi < pixelCount) {
    while (bits < codeSize && bi < dataLen) {
      datum += data[bi++] << bits;
      bits += 8;
    }
    if (bits < codeSize) break;
    let code = datum & codeMask;
    datum >>= codeSize;
    bits -= codeSize;
    if (code > available || code === eoi) break;
    if (code === clear) {
      codeSize = minCodeSize + 1;
      codeMask = (1 << codeSize) - 1;
      available = clear + 2;
      oldCode = -1;
      continue;
    }
    if (oldCode === -1) {
      dst[pi++] = suffix[code];
      oldCode = code;
      first = code;
      continue;
    }
    const inCode = code;
    if (code === available) {
      stack[top++] = first;
      code = oldCode;
    }
    while (code > clear) {
      stack[top++] = suffix[code];
      code = prefix[code];
    }
    first = suffix[code] & 0xff;
    stack[top++] = first;
    if (available < MAX_LZW_STACK) {
      prefix[available] = oldCode;
      suffix[available] = first;
      available++;
      if ((available & codeMask) === 0 && available < MAX_LZW_STACK) {
        codeSize++;
        codeMask += available;
      }
    }
    oldCode = inCode;
    while (top > 0 && pi < pixelCount) {
      dst[pi++] = stack[--top];
    }
  }
  if (pi < pixelCount) dst.fill(0, pi, pixelCount);
  return dst;
}

function deinterlace(pixels, width, height) {
  const out = new Uint8Array(width * height);
  const offsets = [0, 4, 2, 1];
  const steps = [8, 8, 4, 2];
  let fromRow = 0;
  for (let pass = 0; pass < 4; pass++) {
    for (let toRow = offsets[pass]; toRow < height; toRow += steps[pass]) {
      const srcOffset = fromRow * width;
      out.set(pixels.subarray(srcOffset, srcOffset + width), toRow * width);
      fromRow++;
    }
  }
  return out;
}

const resizePlanCache = new Map();
const RESIZE_PLAN_MAX = 16;

function getResizePlan(width, height, targetWidth, targetHeight) {
  const key = `${width}x${height}->${targetWidth}x${targetHeight}`;
  let plan = resizePlanCache.get(key);
  if (plan) return plan;

  const scaleX = width / targetWidth;
  const scaleY = height / targetHeight;
  const area = scaleX * scaleY;

  const xStarts = new Int32Array(targetWidth);
  const xEnds = new Int32Array(targetWidth);
  const xOffsets = new Int32Array(targetWidth);
  let totalX = 0;
  for (let x = 0; x < targetWidth; x++) {
    const sx0 = Math.floor(x * scaleX);
    const sx1 = Math.min(width, Math.ceil((x + 1) * scaleX));
    xStarts[x] = sx0;
    xEnds[x] = sx1;
    xOffsets[x] = totalX;
    totalX += Math.max(0, sx1 - sx0);
  }
  const xWeights = new Float64Array(totalX);
  for (let x = 0; x < targetWidth; x++) {
    const left = x * scaleX, right = (x + 1) * scaleX;
    const sx0 = xStarts[x], sx1 = xEnds[x];
    let pos = xOffsets[x];
    for (let sx = sx0; sx < sx1; sx++) {
      xWeights[pos++] = Math.min(right, sx + 1) - Math.max(left, sx);
    }
  }

  const yStarts = new Int32Array(targetHeight);
  const yEnds = new Int32Array(targetHeight);
  const yOffsets = new Int32Array(targetHeight);
  let totalY = 0;
  for (let y = 0; y < targetHeight; y++) {
    const sy0 = Math.floor(y * scaleY);
    const sy1 = Math.min(height, Math.ceil((y + 1) * scaleY));
    yStarts[y] = sy0;
    yEnds[y] = sy1;
    yOffsets[y] = totalY;
    totalY += Math.max(0, sy1 - sy0);
  }
  const yWeights = new Float64Array(totalY);
  for (let y = 0; y < targetHeight; y++) {
    const top = y * scaleY, bottom = (y + 1) * scaleY;
    const sy0 = yStarts[y], sy1 = yEnds[y];
    let pos = yOffsets[y];
    for (let sy = sy0; sy < sy1; sy++) {
      yWeights[pos++] = Math.min(bottom, sy + 1) - Math.max(top, sy);
    }
  }

  plan = { scaleX, scaleY, invScaleX: 1 / scaleX, invScaleY: 1 / scaleY, area, xStarts, xEnds, xOffsets, xWeights, yStarts, yEnds, yOffsets, yWeights };
  if (resizePlanCache.size >= RESIZE_PLAN_MAX) {
    resizePlanCache.delete(resizePlanCache.keys().next().value);
  }
  resizePlanCache.set(key, plan);
  return plan;
}

function scanRowBounds(source, width, rowMin, rowMax, yStart, yEnd) {
  for (let sy = yStart; sy < yEnd; sy++) {
    const rowStart = sy * width;
    const rowEnd = rowStart + width;
    let left = rowStart;
    while (left < rowEnd && source[left] === 0) left++;
    if (left === rowEnd) {
      rowMin[sy] = width;
      rowMax[sy] = -1;
    } else {
      let right = rowEnd - 1;
      while (right > left && source[right] === 0) right--;
      rowMin[sy] = left - rowStart;
      rowMax[sy] = right - rowStart;
    }
  }
}

let rowMinScratch = new Int32Array(0);
let rowMaxScratch = new Int32Array(0);

function resizeRect(source, width, targetWidth, plan, rowMin, rowMax, data, alpha, txMin, txMax, tyMin, tyMax) {
  const { invScaleX, area, xStarts, xEnds, xOffsets, xWeights, yStarts, yEnds, yOffsets, yWeights } = plan;

  for (let y = tyMin; y <= tyMax; y++) {
    const sy0 = yStarts[y];
    const sy1 = yEnds[y];
    let bandMin = width;
    let bandMax = -1;
    for (let sy = sy0; sy < sy1; sy++) {
      if (rowMin[sy] < bandMin) bandMin = rowMin[sy];
      if (rowMax[sy] > bandMax) bandMax = rowMax[sy];
    }
    const dstRow = y * targetWidth;
    if (bandMin > bandMax) {
      data.fill(0, dstRow + txMin, dstRow + txMax + 1);
      alpha.fill(0, dstRow + txMin, dstRow + txMax + 1);
      continue;
    }

    const activeMin = Math.max(txMin, Math.floor(bandMin * invScaleX) - 1);
    const activeMax = Math.min(txMax, Math.ceil((bandMax + 1) * invScaleX));
    if (activeMin > txMin) {
      data.fill(0, dstRow + txMin, dstRow + activeMin);
      alpha.fill(0, dstRow + txMin, dstRow + activeMin);
    }
    if (activeMax < txMax) {
      data.fill(0, dstRow + activeMax + 1, dstRow + txMax + 1);
      alpha.fill(0, dstRow + activeMax + 1, dstRow + txMax + 1);
    }

    const yOff = yOffsets[y];
    for (let x = activeMin; x <= activeMax; x++) {
      const sx0 = xStarts[x];
      const sx1 = xEnds[x];
      const xOff = xOffsets[x];
      let sum = 0, coverage = 0;
      for (let sy = sy0, yw = yOff; sy < sy1; sy++, yw++) {
        if (rowMin[sy] > sx1 - 1 || rowMax[sy] < sx0) continue;
        const weightY = yWeights[yw];
        const srcRow = sy * width;
        for (let sx = sx0, xw = xOff; sx < sx1; sx++, xw++) {
          const value = source[srcRow + sx];
          if (!value) continue;
          const weight = weightY * xWeights[xw];
          sum += value * weight;
          coverage += weight;
        }
      }
      const index = dstRow + x;
      if (coverage) {
        data[index] = Math.round(sum / coverage);
        alpha[index] = Math.round(255 * coverage / area);
      } else {
        data[index] = 0;
        alpha[index] = 0;
      }
    }
  }
}

// Average covered pixels separately from transparency, preserving soft edges when scaled.
function resizeFrame(source, width, height, targetWidth, targetHeight) {
  const data = new Uint8Array(targetWidth * targetHeight);
  const alpha = new Uint8Array(data.length);
  const plan = getResizePlan(width, height, targetWidth, targetHeight);
  if (rowMinScratch.length < height) {
    rowMinScratch = new Int32Array(height);
    rowMaxScratch = new Int32Array(height);
  }
  scanRowBounds(source, width, rowMinScratch, rowMaxScratch, 0, height);
  resizeRect(source, width, targetWidth, plan, rowMinScratch, rowMaxScratch, data, alpha, 0, targetWidth - 1, 0, targetHeight - 1);
  return { data, alpha };
}

function buildLuminancePalette(colorTable) {
  const lut = new Uint8Array(256);
  const len = Math.min(colorTable.length, 256);
  for (let i = 0; i < len; i++) {
    const color = colorTable[i];
    const luminance = 0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2];
    lut[i] = luminance < 10 ? 0 : Math.round(luminance);
  }
  return lut;
}

async function decodeAnimation(filename, maxHeight = Infinity) {
  const gif = parseGIF(await fs.readFile(filename));
  const width = gif.lsd.width, height = gif.lsd.height;
  const gifHeight = Math.min(height, Math.max(1, Math.round(maxHeight)));
  const gifWidth = Math.max(1, Math.round(width * gifHeight / height));
  const fullSize = width * height;
  const resized = gifHeight !== height;
  const frames = [];

  const gct = gif.gct;
  const gctLut = gct ? buildLuminancePalette(gct) : null;
  const gctLen = gct ? gct.length : 0;

  const plan = resized ? getResizePlan(width, height, gifWidth, gifHeight) : null;
  const rowMin = resized ? new Int32Array(height).fill(width) : null;
  const rowMax = resized ? new Int32Array(height).fill(-1) : null;

  let canvas = new Uint8Array(fullSize);
  let previousDisposal = 0;
  let prevResized = null;

  for (const rawFrame of gif.frames) {
    const image = rawFrame.image;
    if (!image) continue;
    const desc = image.descriptor;
    const left = desc.left, top = desc.top, patchWidth = desc.width, patchHeight = desc.height;
    const interlaced = !!(desc.lct && desc.lct.interlaced);
    const useLct = !!(desc.lct && desc.lct.exists && image.lct);
    const palette = useLct ? buildLuminancePalette(image.lct) : gctLut;
    const paletteLen = useLct ? image.lct.length : gctLen;

    const keepPrevious = previousDisposal === 0 || previousDisposal === 1;
    let frame;
    if (resized) {
      frame = canvas;
      if (!keepPrevious) {
        frame.fill(0);
        rowMin.fill(width);
        rowMax.fill(-1);
        prevResized = null;
      }
    } else {
      frame = new Uint8Array(fullSize);
      if (keepPrevious) frame.set(canvas);
    }

    if (palette) {
      let pixels = decodeLzw(image.data.minCodeSize, image.data.blocks, patchWidth * patchHeight);
      if (interlaced) pixels = deinterlace(pixels, patchWidth, patchHeight);
      if (paletteLen >= 256) {
        for (let y = 0; y < patchHeight; y++) {
          const dstOff = (top + y) * width + left;
          const srcOff = y * patchWidth;
          for (let x = 0; x < patchWidth; x++) frame[dstOff + x] = palette[pixels[srcOff + x]];
        }
      } else {
        for (let y = 0; y < patchHeight; y++) {
          const dstOff = (top + y) * width + left;
          const srcOff = y * patchWidth;
          for (let x = 0; x < patchWidth; x++) {
            const idx = pixels[srcOff + x];
            if (idx < paletteLen) frame[dstOff + x] = palette[idx];
          }
        }
      }
    }

    const rawDelay = rawFrame.gce ? (rawFrame.gce.delay || 10) * 10 : 100;
    const disposalType = rawFrame.gce ? rawFrame.gce.extras.disposal : 0;

    if (resized) {
      const yEnd = Math.min(height, top + patchHeight);
      scanRowBounds(frame, width, rowMin, rowMax, top, yEnd);
      const data = new Uint8Array(gifWidth * gifHeight);
      const alpha = new Uint8Array(data.length);
      let txMin = 0, txMax = gifWidth - 1, tyMin = 0, tyMax = gifHeight - 1;
      if (prevResized && keepPrevious) {
        data.set(prevResized.data);
        alpha.set(prevResized.alpha);
        txMin = Math.max(0, Math.floor(left * plan.invScaleX) - 1);
        txMax = Math.min(gifWidth - 1, Math.ceil((left + patchWidth) * plan.invScaleX));
        tyMin = Math.max(0, Math.floor(top * plan.invScaleY) - 1);
        tyMax = Math.min(gifHeight - 1, Math.ceil((top + patchHeight) * plan.invScaleY));
      }
      if (patchWidth > 0 && patchHeight > 0) {
        resizeRect(frame, width, gifWidth, plan, rowMin, rowMax, data, alpha, txMin, txMax, tyMin, tyMax);
      }
      const entry = { data, alpha, delay: Math.max(rawDelay, 20) };
      frames.push(entry);
      prevResized = disposalType === 2 ? null : entry;
      if (disposalType === 2) {
        frame.fill(0);
        rowMin.fill(width);
        rowMax.fill(-1);
      }
    } else {
      frames.push({ data: frame, delay: Math.max(rawDelay, 20) });
      canvas = disposalType === 2 ? new Uint8Array(fullSize) : frame;
    }
    previousDisposal = disposalType;
  }

  return { frames, gifWidth, gifHeight };
}

module.exports = { decodeAnimation, resizeFrame };
