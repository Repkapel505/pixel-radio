import test from 'node:test';
import assert from 'node:assert/strict';
import { BREAK, FIX, createDamage } from '../ui/damage.js';

const beat = (damage, name, times) => Array.from({ length: times }, () => damage.hit(name, { on: 'front', x: 5, y: 5 }));

test('радио ломается, чинится кулаком и ломается снова', () => {
  const damage = createDamage();
  const first = beat(damage, 'tv', BREAK);
  assert.equal(first.at(-1), 'broken');
  assert.equal(first.filter((e) => e === 'warning').length, 1);
  assert.equal(first.indexOf('broken'), BREAK - 1);
  assert.equal(damage.of('tv').cracks.length, BREAK);
  const repair = beat(damage, 'tv', FIX);
  assert.deepEqual([...new Set(repair.slice(0, -1))], ['hit']);
  assert.equal(repair.at(-1), 'fixed');
  assert.deepEqual(damage.of('tv'), { hits: 0, broken: false, cracks: [] });
  assert.equal(beat(damage, 'tv', BREAK).at(-1), 'broken');
});
test('корпуса бьются отдельно, удар мимо стенки трещины не оставляет', () => {
  const damage = createDamage();
  beat(damage, 'tv', 5);
  damage.hit('tube', null);
  assert.equal(damage.of('tv').cracks.length, 5);
  assert.deepEqual(damage.of('tube'), { hits: 1, broken: false, cracks: [] });
});
