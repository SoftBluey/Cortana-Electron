(function(){
// Chromium's voice names differ between Windows installations. Prefer the
// regular Zira voice; keep Desktop as a last-resort alias rather than a default.
function defaultVoice(voices) {
  return voices.find(voice => /zira/i.test(voice.name) && !/desktop/i.test(voice.name)) ||
    voices.find(voice => /zira/i.test(voice.name)) || voices[0] || null;
}
const i18n = () => (typeof module === 'object' && module.exports ? require('./i18n') : globalThis.CortanaI18n);
// Outside English the shipped Zira default gives way to an installed voice for the
// app language; any other saved voice is the user's choice and is kept.
function languageVoice(voices, preferred, language = i18n().current()) {
  if (language === 'en' || (preferred && !/zira/i.test(preferred))) return null;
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
if(typeof module==='object'&&module.exports)module.exports = { defaultVoice, resolveVoice, languageVoice, edgeVoice, EDGE_LANGUAGE_VOICES, waitForVoices };

else globalThis.CortanaVoicePolicy = { defaultVoice, resolveVoice, languageVoice, edgeVoice, waitForVoices };
})();
