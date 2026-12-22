import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { clean } = require('../src/settings.js');
const { parseLibraries } = require('../src/steam.js');
const { MAC_COMMAND, MAC_POLL } = require('../src/media-mac.js');

test('пустой и испорченный файл дают рабочие настройки', () => {
  const base = clean({});
  for (const junk of [null, 5, 'x', [], { sensitivity: 'много', noteEverySeconds: 3, night: [5], hotkeys: 7, model: 'toString' }]) assert.deepEqual(clean(junk), base);
});
test('числа зажаты в пределах, «от» не больше «до»', () => {
  const s = clean({ sensitivity: 99, hiss: -1, noteEverySeconds: [10, 2] });
  assert.equal(s.sensitivity, 4);
  assert.equal(s.hiss, 0);
  assert.deepEqual(s.noteEverySeconds, [10, 10]);
});
test('null выключает ночь, пустая строка выключает клавишу', () => {
  const s = clean({ night: null, hotkeys: { next: '' } });
  assert.equal(s.night, null);
  assert.equal(s.hotkeys.next, '');
  assert.equal(s.hotkeys.toggle, 'Control+Alt+P');
});
test('повторная проверка ничего не меняет', () => {
  const s = clean({ night: [22, 6], model: 'tube', calm: true });
  assert.deepEqual(clean(s), s);
});
test('библиотеки Steam на разных дисках', () => {
  const vdf = '"libraryfolders"\n{\n"0"\n{\n"path"\t\t"C:\\\\Program Files (x86)\\\\Steam"\n}\n"1"\n{\n"path"\t\t"D:\\\\Игры\\\\Steam"\n}\n}';
  assert.deepEqual(parseLibraries(vdf), ['C:\\Program Files (x86)\\Steam', 'D:\\Игры\\Steam']);
});
// Мака под рукой нет, поэтому подсовываем скрипту поддельный плеер
test('скрипты для мака: опрос и команды', () => {
  const calls = [];
  const players = {
    'com.spotify.client': {
      running: () => true, playerState: () => 'playing', playerPosition: () => 12, soundVolume: () => 60, pause: () => calls.push('pause'),
      currentTrack: { name: () => 'Ёж', artist: () => 'Кино', duration: () => 200000, artworkUrl: () => 'https://x/y' },
    },
  };
  const Application = (id) => { if (!players[id]) throw new Error('нет'); return players[id]; };
  const list = JSON.parse(new Function('Application', `${MAC_POLL}; return run();`)(Application));
  assert.deepEqual(list, [{ id: 'Spotify', title: 'Ёж', artist: 'Кино', playing: true, position: 12, duration: 200, volume: 0.6, cover: 'https://x/y' }]);
  const command = new Function('Application', `${MAC_COMMAND}; return run;`)(Application);
  command(['pause', 'Spotify']);
  command(['volume:0.25', 'Spotify']);
  command(['pause', 'Чужой']);
  assert.deepEqual(calls, ['pause']);
  assert.equal(players['com.spotify.client'].soundVolume, 25);
});
