const { loadClips } = require('./eva-bank');
const { promptParts } = require('./eva-prompts');

const samplesPerMs = 16;
function pcm(wav) {
  // The source WAVs use fmt(16). System.Speech writes fmt(18).
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 16) !== 'WAVEfmt ' ||
      wav.readUInt16LE(20) !== 1 || wav.readUInt16LE(22) !== 1 ||
      wav.readUInt32LE(24) !== 16000 || wav.readUInt16LE(34) !== 16) throw new Error('Expected 16 kHz mono PCM16');
  const offset = 20 + wav.readUInt32LE(16);
  const size = wav.readUInt32LE(offset + 4);
  if (wav.toString('ascii', offset, offset + 4) !== 'data' || !size || size % 2 ||
      offset + 8 + size > wav.length) throw new Error('Invalid PCM length');
  return wav.subarray(offset + 8, offset + 8 + size);
}

function wave(data) {
  const header = Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(data.length + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24);
  header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

function segment(wav, part) {
  const data = pcm(wav);
  let start = (part.start || 0) * samplesPerMs;
  let end = part.end ? part.end * samplesPerMs : data.length / 2;
  if (end * 2 > data.length) throw new Error('Cut outside Eva clip');
  // Preserve weak consonants and remove just the silence outside the phrase.
  const floor = start, ceiling = end;
  while (start < end && Math.abs(data.readInt16LE(start * 2)) < 260) start++;
  while (end > start && Math.abs(data.readInt16LE(end * 2 - 2)) < 260) end--;
  if (end - start < 20 * samplesPerMs) throw new Error('Empty Eva segment');
  const margin = 35 * samplesPerMs;
  const result = Buffer.from(data.subarray(Math.max(start - margin, floor) * 2, Math.min(end + margin, ceiling) * 2));
  // Fade only the outer 5 ms, including hard phone cuts.
  const fade = 5 * samplesPerMs;
  for (let i = 0; i < fade; i++) {
    for (const offset of [i * 2, result.length - 2 - i * 2]) {
      result.writeInt16LE(Math.round(result.readInt16LE(offset) * i / fade), offset);
    }
  }
  return result;
}

// A single playable file keeps one microphone hold, one output device and one
// completion callback. A failed part always falls back before playback starts.
async function renderEva(text, prompt, synthesize, signal, load = loadClips) {
  const parts = promptParts(text, prompt);
  if (!parts.length) return null;
  const files = await load(parts, signal);
  const recorded = parts.every(part => part.id);
  const chunks = [];
  const silence = ms => chunks.push(Buffer.alloc(ms * samplesPerMs * 2));
  // segment() already preserves up to 35 ms of onset margin, so a short lead-in
  // starts speech immediately without clipping weak consonants.
  silence(20);
  for (const [i, part] of parts.entries()) {
    signal.throwIfAborted();
    const wav = part.id ? files[i] : await synthesize(part.text);
    signal.throwIfAborted();
    // M1033Eva has a 750 ms sentence boundary. The traced connection pair
    // has an audible gap near 840 ms after rate adjustment and edge padding.
    if (i && !part.join) silence(recorded ? 825 : 680);
    chunks.push(segment(wav, part));
  }
  silence(160);
  return { wav: wave(Buffer.concat(chunks)), playbackRate: recorded ? 1.09 : 1, mode: recorded ? 'recorded' : 'mixed' };
}

module.exports = { renderEva, wave, pcm };
