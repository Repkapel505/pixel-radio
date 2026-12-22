import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { createOnlyOne } = createRequire(import.meta.url)('../src/only-one.js');
const list = (spotify, browser) => [{ id: 'spotify', playing: spotify }, { id: 'browser', playing: browser }];

function setup() {
  const paused = [];
  const check = createOnlyOne((id) => paused.push(id));
  return { paused, step: (spotify, browser, enabled = true) => check(list(spotify, browser), enabled) };
}

test('новый источник выключает прежний, в обе стороны', () => {
  const { paused, step } = setup();
  step(true, false);
  step(true, true);
  assert.deepEqual(paused, ['spotify']);
  step(true, true); // Spotify ещё не успел замолчать: не долбим его повторно
  step(false, true);
  step(true, true);
  assert.deepEqual(paused, ['spotify', 'browser']);
});
test('один источник никто не трогает, даже между треками', () => {
  const { paused, step } = setup();
  step(true, false);
  step(false, false);
  step(true, false);
  assert.deepEqual(paused, []);
});
test('звучали оба при запуске: остаётся первый', () => {
  const { paused, step } = setup();
  step(true, true);
  assert.deepEqual(paused, ['browser']);
});
test('выключено: не вмешиваемся, включили: наводим порядок', () => {
  const { paused, step } = setup();
  step(true, false, false);
  step(true, true, false);
  assert.deepEqual(paused, []);
  step(true, true);
  assert.deepEqual(paused, ['browser']);
});
