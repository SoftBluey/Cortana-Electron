const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const linux = require('../lib/linux');
const { createMedia } = require('../lib/media');
const CortanaPhrases = require('../lib/command-phrases');

test('parseMprisMetadata extracts title, artists, album, and artUrl', () => {
  const sample = [
    'method return time=1700000000.0 sender=:1.42 -> destination=:1.99 serial=5 reply_serial=2',
    '   variant       array [',
    '         dict entry(',
    '            string "xesam:title"',
    '            variant                string "Midnight \\"City\\""',
    '         )',
    '         dict entry(',
    '            string "xesam:artist"',
    '            variant                array [',
    '                  string "M83"',
    '                  string "Guest"',
    '               ]',
    '         )',
    '         dict entry(',
    '            string "xesam:album"',
    '            variant                string "Hurry Up, We\'re Dreaming"',
    '         )',
    '         dict entry(',
    '            string "mpris:artUrl"',
    '            variant                string "https://example.com/cover.jpg"',
    '         )',
    '      ]',
  ].join('\n');

  assert.deepEqual(linux.parseMprisMetadata(sample), {
    title: 'Midnight "City"',
    artist: 'M83, Guest',
    albumTitle: "Hurry Up, We're Dreaming",
    artUrl: 'https://example.com/cover.jpg',
  });

  const singleArtist = [
    'dict entry(',
    '  string "xesam:artist"',
    '  variant string "Solo Artist"',
    ')',
  ].join('\n');
  assert.equal(linux.parseMprisMetadata(singleArtist).artist, 'Solo Artist');
});

test('resolveArtworkUrl handles https, file:// PNGs, and rejects unsafe or oversized art', async t => {
  assert.equal(await linux.resolveArtworkUrl('https://cdn.example.com/art.png'), 'https://cdn.example.com/art.png');
  assert.equal(await linux.resolveArtworkUrl('http://cdn.example.com/art.png'), null);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cortana-art-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const pngPath = path.join(dir, 'cover.png');
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  fs.writeFileSync(pngPath, pngBytes);
  const resolved = await linux.resolveArtworkUrl(pathToFileURL(pngPath).href);
  assert.equal(resolved, `data:image/png;base64,${pngBytes.toString('base64')}`);

  const hugeResult = await linux.resolveArtworkUrl(pathToFileURL(pngPath).href, async () => Buffer.alloc(2 * 1024 * 1024 + 1));
  assert.equal(hugeResult, null);
});

test('createMedia().nowPlaying() returns Linux MPRIS track metadata and artwork', async () => {
  const metadataReply = [
    'variant array [',
    '  dict entry( string "xesam:title" variant string "Starlight" )',
    '  dict entry( string "xesam:artist" variant array [ string "Muse" ] )',
    '  dict entry( string "xesam:album" variant string "Black Holes and Revelations" )',
    '  dict entry( string "mpris:artUrl" variant string "https://example.com/muse.jpg" )',
    ']',
  ].join('\n');

  const run = async (_file, args) => {
    const dest = args.find(arg => arg.startsWith('--dest=')).slice(7);
    if (dest === 'org.freedesktop.DBus') return 'string "org.mpris.MediaPlayer2.spotify"';
    if (args.includes('string:PlaybackStatus')) return 'variant string "Playing"';
    if (args.includes('string:Identity')) return 'variant string "Spotify Desktop"';
    if (args.includes('string:Metadata')) return metadataReply;
    return '';
  };

  const media = createMedia({
    getManager: () => linux.mediaManager(run),
    volume: async () => ({ success: true }),
  });

  assert.deepEqual(await media.nowPlaying(), {
    success: true,
    hasSession: true,
    player: 'spotify', playerName: 'Spotify Desktop',
    playbackStatus: 4,
    track: {
      title: 'Starlight',
      artist: 'Muse',
      album: 'Black Holes and Revelations',
      artwork: 'https://example.com/muse.jpg',
    },
  });

  const emptyMedia = createMedia({
    getManager: () => linux.mediaManager(async (_file, args) =>
      args.some(a => a.includes('ListNames')) ? '' : ''),
    volume: async () => ({ success: true }),
  });
  assert.deepEqual(await emptyMedia.nowPlaying(), {
    success: true,
    hasSession: false,
    player: null,
    playbackStatus: null,
    track: null,
  });
});

test('createMedia().nowPlaying() supports Windows provider and filters unsafe artwork', async () => {
  const media = createMedia({
    getManager: async () => null,
    volume: async () => ({ success: true }),
    nowPlaying: async () => ({
      success: true,
      hasSession: true,
      player: 'SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify',
      playbackStatus: 4,
      title: 'Resonance',
      artist: 'HOME',
      album: 'Odyssey',
      artwork: 'data:image/png;base64,AAAA',
    }),
  });
  assert.deepEqual(await media.nowPlaying(), {
    success: true,
    hasSession: true,
    player: 'SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify',
    playbackStatus: 4,
    track: {
      title: 'Resonance',
      artist: 'HOME',
      album: 'Odyssey',
      artwork: 'data:image/png;base64,AAAA',
    },
  });

  const failing = createMedia({
    getManager: async () => null,
    volume: async () => ({ success: true }),
    nowPlaying: async () => ({ success: false, error: 'Windows could not read the current media session.' }),
  });
  assert.deepEqual(await failing.nowPlaying(), {
    success: false,
    error: 'Windows could not read the current media session.',
  });
});

test('createMedia().nowPlaying() reads WinRT session properties and thumbnail with graceful fallback', async () => {
  const disposed = [];
  const thumbnail = { kind: 'thumbnail' };
  const props = {
    kind: 'props',
    title: 'Hardcore Disco',
    artist: 'Furries in a Blender',
    albumTitle: 'The Best! The Best!',
    thumbnail,
  };
  const info = { kind: 'info', playbackStatus: 4 };
  const session = {
    kind: 'session',
    sourceAppUserModelId: 'Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic',
    getPlaybackInfo: () => info,
    tryGetMediaPropertiesAsync: async () => props,
  };
  const manager = { kind: 'manager', getCurrentSession: () => session };

  const media = createMedia({
    getManager: async () => manager,
    volume: async () => ({ success: true }),
    readThumbnail: async value => {
      assert.equal(value, thumbnail);
      return 'data:image/png;base64,iVBORw0KGgo=';
    },
    dispose: value => { if (value?.kind) disposed.push(value.kind); },
  });

  assert.deepEqual(await media.nowPlaying(), {
    success: true,
    hasSession: true,
    player: 'Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic',
    playbackStatus: 4,
    track: {
      title: 'Hardcore Disco',
      artist: 'Furries in a Blender',
      album: 'The Best! The Best!',
      artwork: 'data:image/png;base64,iVBORw0KGgo=',
    },
  });
  assert.deepEqual(disposed, ['thumbnail', 'props', 'info', 'session', 'manager']);

  const fallbackMedia = createMedia({
    getManager: async () => manager,
    volume: async () => ({ success: true }),
    readThumbnail: async () => { throw new Error('stream failed'); },
  });
  assert.deepEqual(await fallbackMedia.nowPlaying(), {
    success: true,
    hasSession: true,
    player: 'Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic',
    playbackStatus: 4,
    track: {
      title: 'Hardcore Disco',
      artist: 'Furries in a Blender',
      album: 'The Best! The Best!',
      artwork: null,
    },
  });
});

test('CortanaPhrases normalizes skip-song and now-playing requests', () => {
  for (const phrase of [
    'skip this song',
    'skip songs',
    'can you skip the current song?',
    'play the next song',
    'skip forward',
  ]) {
    assert.equal(CortanaPhrases.normalize(phrase), 'next track', `expected "${phrase}" to normalize to "next track"`);
  }

  for (const phrase of [
    'what song is playing?',
    "what's playing",
    'what is playing right now?',
    'show the song that is playing',
    "show me what's playing",
    'now playing',
    'current song',
  ]) {
    assert.equal(CortanaPhrases.normalize(phrase), 'what song is playing', `expected "${phrase}" to normalize to "what song is playing"`);
  }
});

test('a playing session takes precedence over a paused default for both the card and controls', async () => {
  let paused = '';
  const session = (id, playbackStatus) => ({
    sourceAppUserModelId: id,
    getPlaybackInfo: () => ({ playbackStatus }),
    tryGetMediaPropertiesAsync: async () => ({ title: id }),
    tryPauseAsync: async () => { paused = id; return true; },
  });
  const media = createMedia({
    getManager: async () => ({
      getCurrentSession: () => session('other', 5),
      getSessions: () => ({ size: 1, getAt: () => session('active', 4) }),
    }),
    playerName: id => 'Player ' + id,
  });
  const state = await media.nowPlaying();
  assert.equal(state.playerName, 'Player active');
  assert.equal(state.track.title, 'active');
  await media.control('pause');
  assert.equal(paused, 'active');
});


test('legacy Windows Media Player fallback supplies nowPlaying, state, and controls only when SMTC has no session', async () => {
  const controlled = [];
  const legacyFallback = {
    nowPlaying: async () => ({
      hasSession: true,
      player: 'wmplayer.exe',
      playerName: 'Windows Media Player',
      playbackStatus: 4,
      title: 'Sleep Away',
      artist: 'Bob Acri',
      album: '',
    }),
    state: async () => ({ hasSession: true, player: 'wmplayer.exe', playbackStatus: 4 }),
    control: async action => {
      controlled.push(action);
      return { success: true, hasSession: true };
    },
  };

  const media = createMedia({
    getManager: async () => ({ getCurrentSession: () => null, getSessions: () => ({ size: 0 }) }),
    volume: async () => ({ success: true, volume: 50, muted: false }),
    legacyFallback,
  });

  assert.deepEqual(await media.nowPlaying(), {
    success: true,
    hasSession: true,
    player: 'wmplayer.exe',
    playerName: 'Windows Media Player',
    playbackStatus: 4,
    track: { title: 'Sleep Away', artist: 'Bob Acri', album: '', artwork: null },
  });
  const st = await media.state();
  assert.equal(st.player, 'wmplayer.exe');
  assert.equal(st.playbackStatus, 4);
  assert.deepEqual(await media.control('next'), { success: true });
  assert.deepEqual(controlled, ['next']);

  let fallbackCalled = false;
  const smtcSession = {
    sourceAppUserModelId: 'Spotify.exe',
    getPlaybackInfo: () => ({ playbackStatus: 4 }),
    tryGetMediaPropertiesAsync: async () => ({ title: 'Modern Track', artist: 'Artist' }),
    tryPauseAsync: async () => true,
  };
  const smtcMedia = createMedia({
    getManager: async () => ({ getCurrentSession: () => smtcSession, getSessions: () => ({ size: 1, getAt: () => smtcSession }) }),
    volume: async () => ({ success: true }),
    legacyFallback: {
      nowPlaying: async () => { fallbackCalled = true; return { hasSession: true }; },
      control: async () => { fallbackCalled = true; return { success: true, hasSession: true }; },
    },
  });
  const smtcNow = await smtcMedia.nowPlaying();
  assert.equal(smtcNow.track.title, 'Modern Track');
  await smtcMedia.control('pause');
  assert.equal(fallbackCalled, false);
});
