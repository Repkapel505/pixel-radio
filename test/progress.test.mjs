import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createProgress, isNight } = require('../src/progress.js');
const items = require('../src/items.json');
const day = (d, h = 12) => new Date(2026, 11, d, h);
const listen = (p, key, seconds, now = day(1)) => {
  const fresh = [];
  for (let s = 0; s < seconds; s += 5) fresh.push(...p.listen(key, 5, now));
  return fresh;
};

test('трек засчитан после 30 секунд и только один раз', () => {
  const p = createProgress(items, {}, () => [0, 6]);
  listen(p, 'a', 25);
  assert.equal(p.data.tracks, 0);
  listen(p, 'a', 600);
  assert.equal(p.data.tracks, 1);
});
test('десятый трек даёт молнию, она сразу надета и снимается', () => {
  const p = createProgress(items, {}, () => [0, 6]);
  const fresh = [];
  for (let i = 0; i < 12; i++) fresh.push(...listen(p, `t${i}`, 40));
  assert.deepEqual(fresh, ['bolt']);
  assert.deepEqual(p.data.worn, ['bolt']);
  p.toggle('bolt');
  assert.deepEqual(p.data.worn, []);
  p.toggle('gold');
  assert.deepEqual(p.data.worn, [], 'закрытый предмет надеть нельзя');
});
test('сон компьютера не накручивает часы', () => {
  const p = createProgress(items, {}, () => [0, 6]);
  p.listen('a', 8 * 3600, day(1));
  assert.ok(p.data.seconds <= 10);
});
test('серия дней растёт, рвётся и помнит рекорд', () => {
  const p = createProgress(items, {}, () => [0, 6]);
  for (const d of [1, 2, 3, 3, 5]) p.listen('a', 5, day(d));
  assert.equal(p.data.streak, 1);
  assert.equal(p.data.bestStreak, 3);
});
test('серия переживает смену месяца', () => {
  const p = createProgress(items, {}, () => [0, 6]);
  p.listen('a', 5, new Date(2026, 10, 30));
  p.listen('a', 5, new Date(2026, 11, 1));
  assert.equal(p.data.streak, 2);
});
test('ночь: обычная, через полночь и выключенная', () => {
  assert.equal(isNight([0, 6], day(1, 3)), true);
  assert.equal(isNight([0, 6], day(1, 6)), false);
  assert.equal(isNight([22, 6], day(1, 23)), true);
  assert.equal(isNight([22, 6], day(1, 12)), false);
  assert.equal(isNight(null, day(1, 3)), false);
});
test('сохранение восстанавливается', () => {
  const p = createProgress(items, {}, () => [0, 6]);
  listen(p, 'a', 60);
  const again = createProgress(items, JSON.parse(JSON.stringify(p.data)), () => [0, 6]);
  assert.equal(again.data.seconds, 60);
});
test('иконки 9 на 9, id не повторяются', () => {
  for (const item of items) assert.ok(item.icon.length === 9 && item.icon.every((row) => row.length === 9), item.id);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
});
