// Превращает громкость трёх полос (бас, середина, верха) в движение радио.
// sensitivity: 1 обычная, больше = острее реакция на тихие детали.
const SILENCE = 0.0004; // тише этого считаем тишиной, иначе радио дёргалось бы от шума
const MIN_GAP = 0.17; // короче паузы между ударами не бывает даже в найткоре
const FALL = { bass: 9, mid: 10, high: 16 }; // как быстро успокаивается, в секунду

const ease = (dt, seconds) => 1 - Math.exp(-dt / seconds);

// Растягивает полосу на весь ход от 0 до 1: сравнивает с недавним максимумом и недавним минимумом
function createBand(fall, sensitivity) {
  let peak = 0;
  let floor = 0;
  let level = 0;
  return (value, dt) => {
    peak = Math.max(value, peak * Math.exp(-dt / 3));
    floor = Math.min(value, floor + (value - floor) * ease(dt, 1.5));
    if (peak < SILENCE) return (level = 0);
    // Ровный гул почти не меняется, раздувать его до полного хода нельзя
    const range = Math.max(peak - floor, peak * 0.4);
    const target = Math.min(1, (value - floor) / range) ** (1 / sensitivity);
    level = Math.max(target, level * Math.exp(-dt * fall));
    return level;
  };
}

export function createBeat(sensitivity = 1) {
  const bands = Object.entries(FALL).map(([name, fall]) => [name, createBand(fall, sensitivity)]);
  const jump = 1 + 0.2 / sensitivity; // во сколько раз удар громче среднего
  let average = 0;
  let previous = 0;
  let peak = 0;
  let since = 1;

  return (sound, dt) => {
    const levels = Object.fromEntries(bands.map(([name, band]) => [name, band(sound?.[name] ?? 0, dt)]));
    const bass = sound?.bass ?? 0;
    since += dt;
    peak = Math.max(bass, peak * Math.exp(-dt / 3));
    const hit = peak > SILENCE && since > MIN_GAP
      && bass > previous * 1.12 && bass > average * jump && bass > peak * (0.3 / sensitivity);
    if (hit) since = 0;
    average += (bass - average) * ease(dt, 0.6);
    previous = bass;
    return { ...levels, hit };
  };
}
