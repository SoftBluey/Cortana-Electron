const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadCapture, inputConfig } = require('../lib/local-speech-worker');

const backend = devices => ({ convenience: {
  getDevices: () => { if (!devices) throw new Error('no sound server'); return devices; },
  getDefaultInputConfig: () => ({ channels: 2, sampleRate: 48000 }),
  getSupportedInputConfigs: () => [{ sampleFormat: 'f32', channels: 2, minSampleRate: 44100, maxSampleRate: 48000 }],
} });
const loader = pulse => name => name === 'node-cpal/backend-pulseaudio' ? backend(pulse) : { ...backend([{ deviceId: 'alsa:default' }]), plain: true };
const microphone = { deviceId: 'pulseaudio:alsa_input.usb-mic', isDefaultInput: true, supportsInput: true };

test('Linux lists microphones through the sound server, without output monitors and with a short buffer', () => {
  const capture = loadCapture(loader([{ deviceId: 'pulseaudio:alsa_output.speakers.monitor', supportsInput: true }, microphone]), 'linux');
  assert.deepEqual(capture.getDevices({ direction: 'input' }), [microphone]);
  assert.deepEqual(inputConfig(capture, microphone.deviceId).bufferSize, { type: 'fixed', frames: 960 });
});

test('capture falls back to the default backend without a sound server, and other systems always use it', () => {
  for (const [pulse, platform] of [[null, 'linux'], [[], 'linux'], [[microphone], 'win32']]) {
    const capture = loadCapture(name => ({ convenience: { ...loader(pulse)(name).convenience, name } }), platform);
    assert.equal(capture.name, 'node-cpal', `${platform} with ${JSON.stringify(pulse)}`);
    assert.deepEqual(inputConfig(capture, 'alsa:default').bufferSize, { type: 'default' });
  }
});
