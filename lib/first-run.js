(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CortanaFirstRun = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const i18n = () => (typeof module === 'object' && module.exports ? require('./i18n') : globalThis.CortanaI18n);
  function createTour({ host, createRenderer, load, getTheme, getOrbFile, getProfile, getOptions, getVoices, save, onVisibility, onFinished, animateContent }) {
    const title = host.querySelector('#first-run-title');
    const features = host.querySelector('#first-run-features');
    const personal = host.querySelector('#first-run-personal');
    const voice = host.querySelector('#tour-voice'), practice = host.querySelector('#tour-try');
    const repliesSelect = host.querySelector('#tour-replies');
    const voicePicker = host.querySelector('#tour-voice-picker');
    const voiceSelect = host.querySelector('#tour-voice-select');
    const controls = { ttsEngine: 'tour-replies', listeningSounds: 'tour-cues',
      ringUntilDismissed: 'tour-ring', showHomeSuggestions: 'tour-suggestions' };
    let pages, original, selectedVoice = '';
    const name = host.querySelector('#first-run-name'), city = host.querySelector('#first-run-weather');
    const back = host.querySelector('#first-run-back'), next = host.querySelector('#first-run-next');
    const error = host.querySelector('#first-run-error');
    const continueButton = host.querySelector('#first-run-continue');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let stage = 0, opened = false, active = false, saving = false;
    const records = [
      { canvas: host.querySelector('#first-run-orb'), file: getOrbFile(), wanted: true, header: true },
      ...Array.from(host.querySelectorAll('[data-tour-gif]'), canvas => ({ canvas, file: canvas.dataset.tourGif, wanted: false })),
    ];
    records.forEach(record => { record.renderer = createRenderer(record.canvas); record.renderer.active = false; });
    function pause(record) {
      record.renderer.active = false;
      clearTimeout(record.renderer.timer); record.renderer.timer = null; record.renderer._nextFrameAt = null;
    }
    function eligible(record) {
      return !host.hidden && active && (record.header || (record.wanted && !record.canvas.closest('.first-run-scroll').hidden));
    }
    async function prepare(record) {
      if (record.loaded) return;
      if (record.loading) return record.loading;
      record.loading = (async () => {
        await load(record.renderer, record.file, record.header ? 80 : 204);
        record.loaded = true;
        record.renderer.setThemeColor(getTheme());
        record.renderer._renderFrame(reduced.matches ? Math.floor(record.renderer.frames.length / 2) : 0);
      })().catch(failure => console.warn('Tour illustration could not be loaded:', record.file, failure.message))
        .finally(() => { record.loading = null; });
      return record.loading;
    }
    function sync(record) {
      if (!eligible(record)) { pause(record); return; }
      if (!record.loaded) { prepare(record).then(() => { if (record.loaded) sync(record); }); return; }
      if (reduced.matches) {
        pause(record);
        record.renderer._renderFrame(Math.floor(record.renderer.frames.length / 2));
        return;
      }
      record.renderer.active = true;
      if (!record.started) { record.started = true; record.renderer.start(true); }
      else if (record.renderer.running && !record.renderer.timer) record.renderer._tick();
    }
    function syncAll() { records.forEach(sync); }
    const observers = [features, personal].map(root => {
      const observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          const record = records.find(record => record.canvas === entry.target);
          record.wanted = entry.isIntersecting; sync(record);
        }
      }, { root, threshold: .01 });
      records.filter(record => !record.header && root.contains(record.canvas)).forEach(record => observer.observe(record.canvas));
      return observer;
    });
    function showStage(value, focus = true) {
      const previous = stage;
      stage = value;
      const page = pages[stage];
      pages.forEach(item => { item.hidden = item !== page; });
      const { localize } = i18n();
      title.textContent = page === voice ? localize('Choose how I sound.') :
        page === practice ? localize('Try asking me something.') :
        page === features ? localize('Here are some of the things I can do for you.') : localize('Let’s make this yours.');
      back.textContent = stage === 0 ? localize('Not interested') : localize('Back');
      next.textContent = stage < pages.length - 1 ? localize('Next') : localize('Get started');
      next.type = page !== personal ? 'button' : 'submit';
      next.setAttribute('form', 'first-run-personal');
      error.hidden = continueButton.hidden = true; syncAll();
      if (stage !== previous) {
        const back = stage < previous;
        animateContent(title, { back });
        animateContent(page, { back, delay: 33 });
      }
      if (focus) (page === personal ? name : page.querySelector('select, input') || next).focus({ preventScroll: true });
    }
    function suspend() {
      if (host.hidden) return;
      host.hidden = true; host.inert = true; syncAll(); onVisibility(false);
    }
    function syncVoicePicker() {
      if (!voicePicker || !voiceSelect || !repliesSelect) return;
      const list = (typeof getVoices === 'function' ? getVoices() : []) || [];
      const current = selectedVoice || original?.preferredVoice || '';
      voiceSelect.replaceChildren();
      for (const item of list) {
        const option = host.ownerDocument.createElement('option');
        option.value = item.name;
        option.textContent = item.lang ? `${item.name} (${item.lang})` : item.name;
        voiceSelect.appendChild(option);
      }
      if (current && list.some(item => item.name === current)) {
        voiceSelect.value = current;
      } else if (list.length) {
        voiceSelect.value = list[0].name;
      }
      voicePicker.hidden = repliesSelect.value !== 'system' || list.length === 0;
    }
    if (repliesSelect) repliesSelect.addEventListener('change', syncVoicePicker);
    if (voiceSelect) voiceSelect.addEventListener('change', () => { selectedVoice = voiceSelect.value; });
    async function finish(withProfile) {
      if (saving) return;
      if (withProfile && pages.includes(personal) && !personal.reportValidity()) return;
      saving = true; back.disabled = next.disabled = true; name.disabled = city.disabled = true;
      error.hidden = continueButton.hidden = true; host.setAttribute('aria-busy', 'true');
      try {
        const patch = {};
        if (withProfile) {
          for (const [key, id] of Object.entries(controls)) {
            const input = host.querySelector('#' + id);
            const value = input.type === 'checkbox' ? input.checked : input.value;
            if (value !== original[key]) patch[key] = value;
          }
          if (voiceSelect && repliesSelect?.value === 'system' && voiceSelect.value && voiceSelect.value !== original.preferredVoice) {
            patch.preferredVoice = voiceSelect.value;
          }
        }
        const result = await save(withProfile && pages.includes(personal) ?
          { name: name.value.trim(), weatherCity: city.value.trim() } : null, patch);
        if (!result.success) { error.textContent = result.error || i18n().localize('Could not save your setup. Please try again.'); error.hidden = continueButton.hidden = false; return; }
        suspend(); onFinished();
      } catch (_) { error.textContent = i18n().localize('Could not save your setup. Your entries are still here; try again.'); error.hidden = continueButton.hidden = false; }
      finally {
        saving = false; back.disabled = next.disabled = false; name.disabled = city.disabled = false;
        host.removeAttribute('aria-busy');
      }
    }
    back.onclick = () => stage === 0 ? finish(false) : showStage(stage - 1);
    continueButton.onclick = () => { if (!saving) { suspend(); onFinished(); } };
    next.onclick = event => { event.preventDefault(); stage < pages.length - 1 ? showStage(stage + 1) : void finish(true); };
    personal.onsubmit = event => { event.preventDefault(); void finish(true); };
    reduced.addEventListener('change', syncAll);
    return {
      get visible() { return !host.hidden; },
      get saving() { return saving; },
      async open({ resume = false, focus = true, additional = false } = {}) {
        if (!resume || !opened) {
          const profile = getProfile(); name.value = profile.name || ''; city.value = profile.weatherCity || '';
          original = getOptions();
          selectedVoice = original.preferredVoice || '';
          for (const [key, id] of Object.entries(controls)) {
            const input = host.querySelector('#' + id);
            if (input.type === 'checkbox') input.checked = original[key];
            else input.value = original[key];
          }
          syncVoicePicker();
          host.querySelector('#tour-answer').textContent = '';
          pages = additional ? [voice, practice] : [features, voice, practice, personal];
          for (const page of [features, voice, practice, personal]) { page.hidden = true; page.scrollTop = 0; }
          stage = 0;
        } else {
          syncVoicePicker();
        }
        const header = records[0];
        const file = getOrbFile();
        if (header.file !== file) {
          await header.loading;
          header.renderer.stop();
          header.file = file;
          header.started = header.loaded = false;
        }
        opened = true; const wasHidden = host.hidden; host.hidden = false; host.inert = false; onVisibility(true); showStage(stage, focus);
        if (wasHidden && animateContent) { animateContent(title); animateContent(pages[stage], { delay: 33 }); }
        await Promise.all([prepare(records[0]), prepare(records[1])]); syncAll();
      },
      suspend,
      syncVoices: syncVoicePicker,
      setActivity(value) { active = value; syncAll(); },
      setThemeColor(color) {
        const rgb = color.slice(1).match(/.{2}/g).map(value => parseInt(value, 16));
        host.style.setProperty('--first-run-button-text', .299 * rgb[0] + .587 * rgb[1] + .114 * rgb[2] > 128 ? '#000' : '#fff');
        records.forEach(record => { record.renderer.setThemeColor(color); if (record.loaded && reduced.matches) record.renderer._renderFrame(Math.floor(record.renderer.frames.length / 2)); });
      },
      destroy() { observers.forEach(observer => observer.disconnect()); reduced.removeEventListener('change', syncAll); records.forEach(record => record.renderer.stop()); },
    };
  }
  return { createTour };
});
