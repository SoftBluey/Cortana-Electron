(function(){
// Chromium's voice names differ between Windows installations. Prefer the
// regular Zira voice; keep Desktop as a last-resort alias rather than a default.
function defaultVoice(voices) {
  return voices.find(voice => /zira/i.test(voice.name) && !/desktop/i.test(voice.name)) ||
    voices.find(voice => /zira/i.test(voice.name)) || voices[0] || null;
}
const i18n = () => (typeof module === 'object' && module.exports ? require('./i18n') : globalThis.CortanaI18n);
// Outside English the shipped English defaults give way to an installed voice for the
// app language; any other saved voice is the user's choice and is kept.
function languageVoice(voices, preferred, language = i18n().current()) {
  if (language === 'en' || (preferred && !/zira|^Microsoft Eva Mobile(?: - .+)?$/i.test(preferred))) return null;
  return voices.find(voice => String(voice.lang || '').toLowerCase().split(/[-_]/)[0] === language) || null;
}
function resolveVoice(voices, preferred) {
  return languageVoice(voices, preferred) || voices.find(voice => voice.name === preferred) || defaultVoice(voices);
}
// Edge voices from the live voice list; they replace only the shipped Jenny default.
const EDGE_LANGUAGE_VOICES = { es: 'es-ES-ElviraNeural', de: 'de-DE-TanjaNeural', fr: 'fr-FR-YvetteNeural', nl: 'nl-NL-FennaNeural', pl: 'pl-PL-ZofiaNeural' };
function edgeVoice(saved, language = i18n().current()) {
  return (!saved || saved === 'en-US-JennyNeural') && EDGE_LANGUAGE_VOICES[language] || saved;
}
function isEva(voice, language = i18n().current()) {
  return language === 'en' && /^en[-_]US$/i.test(voice?.lang) &&
    /^Microsoft Eva Mobile(?: - .+)?$/i.test(voice.name);
}

// Chromium only lists registered voices. A bundled entry is for our Windows
// helper exclusively and must never be passed to SpeechSynthesisUtterance.
function withEva(voices, platform, language = i18n().current(), available = true) {
  if (!available || platform !== 'win32' || language !== 'en' || voices.some(v => isEva(v, language))) return voices;
  return [...voices, { name: 'Microsoft Eva Mobile', lang: 'en-US', bundled: true }];
}

// Text equivalents for common en-US speech slots. Never interpret reply markup.
function evaPronunciation(text) {
  return text
    .replace(/\b(0?[1-9]|1[0-2]):([0-5]\d)\s*([ap])\.?m\b/gi, (_, hour, minute, half) => {
      const minutes = minute === '00' ? '' : ' ' + (minute.startsWith('0') ? 'oh ' : '') + Number(minute);
      return Number(hour) + minutes + ' ' + half.toUpperCase() + ' M';
    })
    .replace(/(-?\d+(?:\.\d+)?)\s*°([CF])\b/g, (_, value, unit) =>
      (value.startsWith('-') ? 'minus ' + value.slice(1) : value) +
      (Math.abs(Number(value)) === 1 ? ' degree ' : ' degrees ') + (unit === 'F' ? 'Fahrenheit' : 'Celsius'))
    .replace(/\bUS AQI\b/g, 'U S A Q I')
    .replace(/\b(\d+(?:\.\d+)?)\s*(mph|km\/h)\b/gi, (_, speed, units) =>
      speed + (units.toLowerCase() === 'mph' ? ' miles per hour' : ' kilometers per hour'))
    .replace(/\bWi-Fi\b/gi, 'Wi Fi');
}

function waitForVoices(synthesis, { signal, timeout = 2000 } = {}) {
  if (signal?.aborted) return Promise.resolve([]);
  const voices = synthesis.getVoices();
  if (voices.length) return Promise.resolve(voices);
  return new Promise(resolve => {
    const finish = voices => {
      clearTimeout(timer);
      synthesis.removeEventListener('voiceschanged', changed);
      signal?.removeEventListener('abort', aborted);
      resolve(voices);
    };
    const changed = () => { const voices = synthesis.getVoices(); if (voices.length) finish(voices); };
    const aborted = () => finish([]);
    const timer = setTimeout(() => finish(synthesis.getVoices()), timeout);
    synthesis.addEventListener('voiceschanged', changed);
    signal?.addEventListener('abort', aborted, { once: true });
    // Recheck after subscribing so readiness cannot fall between the two reads.
    if (signal?.aborted) aborted(); else changed();
  });
}
const policy = { defaultVoice, resolveVoice, languageVoice, edgeVoice, EDGE_LANGUAGE_VOICES, isEva, withEva, evaPronunciation, waitForVoices };
if (typeof module === 'object' && module.exports) module.exports = policy;
else globalThis.CortanaVoicePolicy = policy;
})();
