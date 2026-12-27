const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../renderer.js'), 'utf8');
const gifClass = source.slice(source.indexOf('class GifRenderer {'), source.indexOf('class AnimationManager {'));
function renderer() {
  const timers = [];
  let clock = 0;
  const context = vm.createContext({
    performance: { now: () => clock },
    getLuminance: (r, g, b) => .299 * r + .587 * g + .114 * b,
    visualsActive: true, setTimeout: (callback, delay) => { timers.push({ callback: () => { clock += delay; callback(); }, delay }); return timers.length; },
    clearTimeout() {}, parseHexColor: () => ({ r: 255, g: 128, b: 0 }),
  });
  vm.runInContext(gifClass + ';globalThis.GifRenderer = GifRenderer;', context);
  const canvas = { getContext: () => ({ putImageData: value => { canvas.rendered = [...value.data]; } }) };
  const result = new context.GifRenderer(canvas);
  result._imageData = { data: new Uint8ClampedArray(8) };
  result.frames = [{ data: new Uint8Array([0, 128]), delay: 90 }, { data: new Uint8Array([255, 10]), delay: 30 }];
  return { result, context, canvas, timers, advance: ms => { clock += ms; } };
}
test('hidden/unfocused animation schedules no timer and resumes its existing frame', () => {
  const { result, timers } = renderer(); result.active = false;
  result.start(true); assert.equal(timers.length, 0); assert.equal(result.currentIndex, 0);
  result.active = true; result._tick(); assert.equal(timers.length, 1); assert.equal(result.currentIndex, 1);
});
test('GIF timing uses the displayed frame delay, preserving animation speed', () => {
  const { result, timers } = renderer(); result.start(true); assert.equal(timers[0].delay, 90);
  timers[0].callback(); assert.equal(timers[1].delay, 30);
});
test('frame rendering time does not slow the authored GIF cadence', () => {
  const { result, timers, advance } = renderer();
  result._renderFrame = () => advance(12);
  result.start(true);
  assert.equal(timers[0].delay, 78);
  timers[0].callback(); assert.equal(timers[1].delay, 18);
});
test('monochrome palette retains tint and transparency', () => {
  const { result, canvas } = renderer(); result.setThemeColor('#ff8000'); result._renderFrame(0);
  assert.deepEqual(canvas.rendered, [0, 0, 0, 0, 128, 64, 0, 255]);
});
test('static single-frame GIF finishes without an endless idle loop', () => {
  const { result, timers } = renderer(); result.frames = [result.frames[0]];
  result.start(true); assert.equal(result.running, false); assert.equal(timers.length, 0);
});

test('one-shot holds its final frame and can resume after losing focus there', () => {
  const { result, timers } = renderer(); let completed = 0;
  result.playOneShot(() => completed++);
  timers[0].callback();
  assert.equal(completed, 0);
  assert.equal(timers[1].delay, 30);
  result.active = false; timers[1].callback();
  assert.equal(completed, 0);
  result.active = true; result._tick();
  assert.equal(completed, 1);
  assert.equal(result.running, false);
});

function manager() {
  const pending = [], playback = [];
  class FakeRenderer {
    load(file) { return new Promise(resolve => pending.push({ file, resolve })); }
    stop() {}
    start() { playback.push('loop'); }
    playOneShot(callback) { playback.push(callback); }
  }
  const definitions = source.slice(source.indexOf('const AnimationState ='), source.indexOf('function parseHexColor'));
  const managerClass = source.slice(source.indexOf('class AnimationManager {'), source.indexOf('// ===================== END ANIMATION'));
  const nextStates = source.slice(source.indexOf('const NEXT_ANIMATION_STATES ='), source.indexOf('class GifRenderer {'));
  const context = vm.createContext({ GifRenderer: FakeRenderer, path: require('node:path'), appRoot: '.', console, prefetchAnimation() {} });
  vm.runInContext(definitions + nextStates + managerClass + ';globalThis.Manager = AnimationManager; globalThis.states = AnimationState;', context);
  return { result: new context.Manager({}), states: context.states, pending, playback };
}

test('special animation cannot replace a newer request when its load finishes late', async () => {
  const { result, states, pending, playback } = manager();
  const special = result.playSpecial(0);
  const listening = result.goToState(states.LISTENING);
  pending[1].resolve(); await listening;
  pending[0].resolve(); await special;
  assert.deepEqual(playback, ['loop']);
  assert.equal(result.state, states.LISTENING);
});

test('stale special completion cannot start a loop after the state has changed', async () => {
  const { result, states, pending, playback } = manager();
  const special = result.playSpecial(0); pending[0].resolve(); await special;
  const complete = playback[0];
  const thinking = result.goToState(states.THINKING); pending[1].resolve(); await thinking;
  await complete();
  assert.equal(pending.length, 2);
  assert.equal(playback.length, 2);
});

test('repeated idle requests preserve the current GIF rather than restarting it', async () => {
  const { result, states, pending } = manager();
  const idle = result.goToState(states.IDLE); pending[0].resolve(); await idle;
  const generation = result._generation;
  await result.goToState(states.IDLE);
  assert.equal(result._generation, generation);
  assert.equal(pending.length, 1);
});

test('initial static GIF cannot overwrite an entrance already in progress', async () => {
  const { result, states, pending, playback } = manager();
  const initial = result.init(); const entrance = result.goToState(states.ENTRANCE);
  pending[1].resolve(); await entrance; pending[0].resolve(); await initial;
  assert.equal(result.state, states.ENTRANCE);
  assert.equal(playback.length, 1);
  assert.equal(typeof playback[0], 'function');
});
test('offline weather gives useful feedback without starting a network request', async () => {
  const weather = source.slice(source.indexOf('async function getWeather('), source.indexOf('function getWeatherDescription('));
  let requests = 0, message = '';
  await vm.runInNewContext(weather + ';getWeather("Chicago");', {
    assistantRequestGeneration: 0, localize: require('../lib/i18n').localize,
    navigator: { onLine: false }, fetch: () => { requests++; }, onActionFinished() {},
    displayAndSpeak: value => { message = value; },
  });
  assert.equal(requests, 0); assert.match(message, /internet connection/);
});

test('light surfaces tint with coverage instead of darkening the outside ring', () => {
  const { result, canvas } = renderer();
  result.lightSurface = true;
  result.themeColor = { r: 0, g: 120, b: 215 };
  result.frames[0].alpha = new Uint8Array([0, 128]);
  result._renderFrame(0);
  assert.deepEqual(canvas.rendered, [0, 0, 0, 0, 0, 120, 215, 64]);
  result.themeColor = { r: 255, g: 255, b: 255 };
  result._renderFrame(1);
  assert.deepEqual(canvas.rendered.slice(0, 4), [145, 145, 145, 255]);
});

test('Miantuan finishes listening and thinking before speaking, then returns to idle', async () => {
  const { result, states, pending, playback } = manager();
  result.setSkin('miantuan');
  async function expectFile(name) {
    const load = pending.shift();
    assert.equal(load.file, name === 'speaking_end' ? 'b40_g1_f29.gif' : 'miantuan_' + name + '.gif');
    load.resolve();
    await new Promise(resolve => setImmediate(resolve));
    return playback.shift();
  }
  result.goToState(states.LISTENING_BEGIN);
  assert.equal(await expectFile('listening'), 'loop');
  result.goToState(states.THINKING);
  (await expectFile('listening_end'))();
  assert.equal(await expectFile('thinking'), 'loop');
  result.goToState(states.SPEAKING_BEGIN);
  (await expectFile('finished_thinking'))();
  assert.equal(await expectFile('speaking'), 'loop');
  result.goToState(states.SPEAKING_END, { nextState: states.TRANSITION_TO_IDLE });
  (await expectFile('speaking_end'))();
  assert.equal(await expectFile('idle'), 'loop');
  result.goToState(states.ERROR, { nextState: states.TRANSITION_TO_IDLE });
  for (const part of ['start', 'mid', 'end']) (await expectFile('error_' + part))();
  assert.equal(await expectFile('idle'), 'loop');
});

test('a fast answer or cancellation redirects the same Miantuan listening exit', async () => {
  for (const cancelled of [false, true]) {
    const { result, states, pending, playback } = manager();
    result.setSkin('miantuan');
    const listening = result.goToState(states.LISTENING_BEGIN);
    pending[0].resolve(); await listening;
    const lookup = result.goToState(states.THINKING);
    assert.equal(pending[1].file, 'miantuan_listening_end.gif');
    // The answer can arrive even before the exit has finished decoding.
    await result.goToState(states.SPEAKING_BEGIN);
    pending[1].resolve(); await lookup;
    if (cancelled) await result.goToState(states.TRANSITION_TO_IDLE);
    assert.equal(pending.length, 2);
    playback[1]();
    assert.equal(pending[2].file, cancelled ? 'miantuan_idle.gif' : 'miantuan_speaking.gif');
    pending[2].resolve();
  }
});

test('Miantuan plays both audio parts on quick media checks and never revives finished speech', async () => {
  for (const short of [true, false]) {
    const { result, states, pending, playback } = manager();
    result.setSkin('miantuan');
    const audio = result.goToState(states.AUDIO);
    assert.equal(pending[0].file, 'b43_g0_f24.gif');
    await result.goToState(states.SPEAKING_BEGIN);
    pending[0].resolve(); await audio;
    playback[0]();
    assert.equal(pending[1].file, 'b43_g1_f31.gif');
    pending[1].resolve(); await new Promise(resolve => setImmediate(resolve));
    if (short) await result.goToState(states.SPEAKING_END);
    playback[1]();
    assert.equal(pending[2].file, short ? 'miantuan_idle.gif' : 'miantuan_speaking.gif');
    pending[2].resolve();
  }
});

test('Miantuan settles after working and a fresh listening request can interrupt it', async () => {
  const { result, states, pending, playback } = manager();
  result.setSkin('miantuan');
  const working = result.goToState(states.WORKING);
  pending[0].resolve(); await working;
  const settle = result.goToState(states.IDLE);
  assert.equal(pending[1].file, 'b30_g0_f40.gif');
  pending[1].resolve(); await settle;
  const listen = result.goToState(states.LISTENING_BEGIN);
  pending[2].resolve(); await listen;
  playback[1]();
  assert.equal(pending.length, 3);
  assert.equal(result.state, 'listening');
  const ring = manager();
  const lookup = ring.result.goToState(ring.states.AUDIO);
  assert.equal(ring.pending[0].file, 'circle_spin.gif');
  ring.pending[0].resolve(); await lookup;
});

test('an interrupted Miantuan exit cannot start a stale reply or leak into Cortana', async () => {
  const { result, states, pending, playback } = manager();
  result.setSkin('miantuan');
  const wait = result.goToState(states.THINKING);
  pending[0].resolve(); await wait;
  const reply = result.goToState(states.SPEAKING_BEGIN);
  pending[1].resolve(); await reply;
  const exit = playback[1];
  const change = result.setSkin('cortana');
  pending[2].resolve(); await change;
  exit();
  assert.equal(pending.length, 3);
  assert.equal(pending[2].file, 'circle_idle_mid.gif');
});

test('weather and air quality start thinking before the location lookup resolves', async () => {
  const lookup = source.slice(source.indexOf('async function findWeatherPlace('), source.indexOf('async function getAirQuality('));
  const events = [];
  const context = { assistantRequestGeneration: 1, AbortSignal, AnimationState: { THINKING: 'thinking' }, CortanaI18n: require('../lib/i18n'),
    anim: { goToState: state => events.push(state) },
    fetch: async () => { events.push('fetch'); context.assistantRequestGeneration++; return {}; } };
  await vm.runInNewContext(lookup + ';findWeatherPlace("London", 1)', context);
  assert.deepEqual(events, ['thinking', 'fetch']);
});

test('GifRenderer playbackRate scales frame delays without altering authored frames', () => {
  const { result, timers } = renderer();
  result.playbackRate = 0.5;
  result.start(true);
  assert.equal(timers[0].delay, 180);
  timers[0].callback();
  assert.equal(timers[1].delay, 60);
  assert.equal(result.frames[0].delay, 90);
  assert.equal(result.frames[1].delay, 30);
});

test('idle loop plays middle and end slower than the start', async () => {
  const { result, states, pending, playback } = manager();
  const rates = [];
  const origLoad = result.renderer.load.bind(result.renderer);
  result.renderer.load = file => origLoad(file);
  const idle = result.goToState(states.IDLE);
  for (let i = 0; i < 3; i++) {
    pending[i].resolve();
    await (i === 0 ? idle : new Promise(resolve => setImmediate(resolve)));
    rates.push({ file: pending[i].file, rate: result.renderer.playbackRate });
    playback[i]();
  }
  assert.equal(rates[0].file, 'circle_idle_mid.gif');
  assert.equal(rates[1].file, 'circle_idle_end.gif');
  assert.equal(rates[2].file, 'circle_idle_start.gif');
  assert.ok(rates[0].rate < 1 && rates[1].rate < 1 && rates[2].rate < 1);
  assert.ok(rates[0].rate < rates[2].rate, 'idle_mid should be slower than idle_start');
  assert.ok(rates[1].rate < rates[2].rate, 'idle_end should be slower than idle_start');
});

test('hop easter egg transitions from each idle phase through its matching b34 clip and back to idle', async () => {
  const cases = [
    { steps: 0, transition: 'circle_idle_mid_to_hop.gif' },
    { steps: 1, transition: 'circle_idle_end_to_hop.gif' },
    { steps: 2, transition: 'circle_idle_start_to_hop.gif' },
  ];
  for (const { steps, transition } of cases) {
    const { result, states, pending, playback } = manager();
    const idle = result.goToState(states.IDLE);
    pending[0].resolve(); await idle;
    for (let i = 0; i < steps; i++) {
      playback[i]();
      pending[i + 1].resolve();
      await new Promise(resolve => setImmediate(resolve));
    }
    const base = pending.length;
    const hop = result.goToState(states.HOP);
    assert.equal(pending[base].file, transition);
    pending[base].resolve(); await hop;
    playback[base]();
    assert.equal(pending[base + 1].file, 'circle_hop.gif');
    pending[base + 1].resolve(); await new Promise(resolve => setImmediate(resolve));
    playback[base + 1]();
    assert.equal(pending[base + 2].file, 'circle_transition_idle.gif');
    pending[base + 2].resolve(); await new Promise(resolve => setImmediate(resolve));
    playback[base + 2]();
    assert.equal(pending[base + 3].file, 'circle_idle_mid.gif');
    pending[base + 3].resolve();
  }
});

test('hop outside idle plays circle_hop directly and Miantuan stays on miantuan_hop', async () => {
  const ring = manager();
  const hop = ring.result.goToState(ring.states.HOP);
  assert.equal(ring.pending[0].file, 'circle_hop.gif');
  ring.pending[0].resolve(); await hop;
  ring.playback[0]();
  assert.equal(ring.pending[1].file, 'circle_transition_idle.gif');
  ring.pending[1].resolve(); await new Promise(resolve => setImmediate(resolve));

  const miantuan = manager();
  miantuan.result.setSkin('miantuan');
  const mHop = miantuan.result.goToState(miantuan.states.HOP);
  assert.equal(miantuan.pending[0].file, 'miantuan_hop.gif');
  miantuan.pending[0].resolve(); await mHop;
  miantuan.playback[0]();
  assert.equal(miantuan.pending[1].file, 'miantuan_idle.gif');
  miantuan.pending[1].resolve();
});

test('Miantuan plays mapped special animations for easter egg commands and returns to idle', async () => {
  const miantuan = manager();
  miantuan.result.setSkin('miantuan');
  const played = miantuan.result.playNamedSpecial('Clippy');
  assert.equal(miantuan.pending[0].file, 'miantuan_wink.gif');
  miantuan.pending[0].resolve();
  assert.equal(await played, true);
  miantuan.playback[0]();
  assert.equal(miantuan.pending[1].file, 'miantuan_idle.gif');
  miantuan.pending[1].resolve();

  const marriage = miantuan.result.playNamedSpecial('Marriage');
  assert.equal(miantuan.pending[2].file, 'miantuan_happy.gif');
  miantuan.pending[2].resolve();
  assert.equal(await marriage, true);

  const ring = manager();
  const clippy = ring.result.playNamedSpecial('Clippy');
  assert.equal(ring.pending[0].file, 'clippy_start.gif');
  ring.pending[0].resolve();
  assert.equal(await clippy, true);
});
