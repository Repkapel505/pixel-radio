// Запуск: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBeat } from '../src/ui/beat.js';

const DT = 1 / 30;
function play(seconds, bassAt) {
  const beat = createBeat();
  const hits = [];
  let top = 0;
  for (let t = 0; t < seconds; t += DT) {
    const { bass: level, hit } = beat({ bass: bassAt(t), mid: 0, high: 0 }, DT);
    assert.ok(level >= 0 && level <= 1);
    if (hit) hits.push(t);
    top = Math.max(top, level);
  }
  return { hits, top };
}
const kick = (bpm, loud) => (t) => loud * (0.15 + Math.exp(-((t % (60 / bpm)) * 14)));

for (const [bpm, loud] of [[90, 0.3], [128, 0.3], [170, 0.3], [128, 0.004]]) {
  test(`${bpm} ударов в минуту, громкость ${loud}`, () => {
    const { hits } = play(20, kick(bpm, loud));
    const expected = (bpm / 60) * 20;
    assert.ok(Math.abs(hits.length - expected) <= 2, `поймано ${hits.length}, ждали ${expected}`);
  });
}
test('тишина и шум не качают', () => {
  const { hits, top } = play(10, () => Math.random() * 0.0002);
  assert.equal(hits.length, 0);
  assert.equal(top, 0);
});
test('ровный гул без ударов почти не ловится', () => {
  assert.ok(play(20, (t) => 0.2 + Math.sin(t) * 0.02).hits.length <= 1);
});
test('после громкой песни тихая снова качает', () => {
  const { hits } = play(40, (t) => kick(120, t < 10 ? 0.5 : 0.03)(t));
  assert.ok(hits.filter((t) => t > 28).length > 18);
});
