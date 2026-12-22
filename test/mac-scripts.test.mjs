import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const script = (name) => fs.readFileSync(new URL(`../src-tauri/src/mac/${name}.js`, import.meta.url), 'utf8');

// Мака под рукой нет, поэтому подсовываем скриптам поддельный плеер
test('скрипты для мака: опрос и команды', () => {
  const calls = [];
  const players = {
    'com.spotify.client': {
      running: () => true, playerState: () => 'playing', playerPosition: () => 12, soundVolume: () => 60, pause: () => calls.push('pause'),
      currentTrack: { name: () => 'Ёж', artist: () => 'Кино', duration: () => 200000, artworkUrl: () => 'https://x/y', album: () => 'DJ', trackNumber: () => 0 },
      shuffling: () => true, repeating: () => false,
    },
  };
  const Application = (id) => { if (!players[id]) throw new Error('нет'); return players[id]; };
  const list = JSON.parse(new Function('Application', `${script('poll')}; return run();`)(Application));
  assert.deepEqual(list, [{ id: 'Spotify', title: 'Ёж', artist: 'Кино', playing: true, position: 12, duration: 200, volume: 0.6, cover: 'https://x/y', album: 'DJ', number: 0, shuffle: true, repeat: 'off' }]);
  const command = new Function('Application', `${script('command')}; return run;`)(Application);
  command(['pause', 'Spotify']);
  command(['volume:0.25', 'Spotify']);
  command(['pause', 'Чужой']);
  command(['shuffle:off', 'Spotify']);
  command(['repeat:list', 'Spotify']);
  assert.deepEqual(calls, ['pause']);
  assert.equal(players['com.spotify.client'].soundVolume, 25);
  assert.equal(players['com.spotify.client'].shuffling, false);
  assert.equal(players['com.spotify.client'].repeating, true);
});
