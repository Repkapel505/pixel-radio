import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createSleep } = require('../src/sleep.js');
const { createJournal } = require('../src/journal.js');

function setup(volume = 0.8) {
  const world = { time: 0, volume, playing: true, log: [] };
  const sleep = createSleep({
    playing: () => (world.playing ? { id: 'x', volume } : null),
    volume: (level) => { world.volume = level; world.log.push(level); },
    pause: () => { world.playing = false; },
  }, () => world.time);
  const run = (seconds) => { for (let i = 0; i < seconds; i++) { world.time += 1000; sleep.tick(); } };
  return { world, sleep, run };
}

test('звук затихает только в последнюю минуту, потом пауза и прежняя громкость', () => {
  const { world, sleep, run } = setup();
  sleep.set(15);
  run(14 * 60 - 1);
  assert.equal(world.log.length, 0);
  run(31);
  assert.ok(world.volume < 0.45 && world.volume > 0.35);
  assert.ok(world.playing);
  run(30);
  assert.equal(world.playing, false);
  assert.ok(world.volume < 0.05, 'громкость не возвращается раньше паузы');
  run(3);
  assert.equal(world.volume, 0.8);
  assert.equal(sleep.minutesLeft(), 0);
});
test('выключил таймер посреди затухания: громкость вернулась', () => {
  const { world, sleep, run } = setup();
  sleep.set(1);
  run(30);
  sleep.set(0);
  assert.equal(world.volume, 0.8);
  run(60);
  assert.ok(world.playing);
});
test('закрыл радио посреди затухания: громкость вернулась', () => {
  const { world, sleep, run } = setup();
  sleep.set(1);
  run(40);
  sleep.stop();
  assert.equal(world.volume, 0.8);
});
test('покрутил громкость сам: таймер отменён, твоя громкость не тронута', () => {
  const { world, sleep, run } = setup();
  sleep.set(1);
  run(30);
  assert.equal(sleep.touched(), true);
  world.volume = 0.6;
  run(60);
  assert.equal(world.volume, 0.6);
  assert.ok(world.playing);
});
test('музыки нет: таймер просто заканчивается', () => {
  const { world, sleep, run } = setup();
  world.playing = false;
  sleep.set(1);
  run(70);
  assert.equal(world.log.length, 0);
  assert.equal(sleep.minutesLeft(), 0);
});
test('дневник: свежие сверху, топ только за неделю', () => {
  const day = 24 * 3600 * 1000;
  const j = createJournal([]);
  for (let i = 0; i < 5; i++) j.add({ title: 'старый', artist: 'a' }, i);
  for (let i = 0; i < 25; i++) j.add({ title: i % 2 ? 'б' : `т${i}`, artist: 'a' }, 20 * day + i);
  const { recent, top } = j.view(20 * day + 100);
  assert.equal(recent.length, 20);
  assert.equal(recent[0].title, 'т24');
  assert.deepEqual([top[0].title, top[0].count], ['б', 12]);
  assert.ok(!top.some((row) => row.title === 'старый'));
});
