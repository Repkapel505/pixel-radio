// Сколько радио вытерпит. Каждый корпус бьётся отдельно, после перезапуска все снова целые.
export const BREAK = 15; // столько ударов до поломки
export const FIX = 7; // и столько ещё, чтобы заработало

export function createDamage() {
  const states = {};
  const of = (name) => (states[name] ??= { hits: 0, broken: false, cracks: [] });
  return {
    of,
    // Удар. crack: куда попали, { on: 'front' | 'back' | 'tape', x, y } в пикселях текстуры, или null
    // Возвращает 'hit', 'warning' (на полпути), 'broken' или 'fixed'
    hit(name, crack = null) {
      const state = of(name);
      state.hits++;
      if (state.broken) {
        if (state.hits < FIX) return 'hit';
        Object.assign(state, { hits: 0, broken: false, cracks: [] });
        return 'fixed';
      }
      if (crack) state.cracks.push({ ...crack, seed: state.hits * 97 + Math.round(crack.x * 7 + crack.y * 13) });
      if (state.hits >= BREAK) {
        Object.assign(state, { hits: 0, broken: true });
        return 'broken';
      }
      return state.hits === Math.floor(BREAK / 2) ? 'warning' : 'hit';
    },
  };
}

// Трещина: ломаные лучи из точки удара. random() от 0 до 1
export function drawCrack(ctx, { x, y }, random, size = 1) {
  const rays = 4 + Math.floor(random() * 3);
  for (let i = 0; i < rays; i++) {
    let angle = ((i + random() * 0.7) / rays) * Math.PI * 2;
    let [px, py] = [x, y];
    const length = (4 + random() * 8) * size;
    for (let step = 0; step < length; step++) {
      if (random() < 0.3) angle += random() - 0.5;
      px += Math.cos(angle);
      py += Math.sin(angle);
      ctx.fillStyle = 'rgb(255 255 255 / .35)';
      ctx.fillRect(Math.floor(px) + 1, Math.floor(py) + 1, 1, 1);
      ctx.fillStyle = '#06090a';
      ctx.fillRect(Math.floor(px), Math.floor(py), 1, 1);
    }
  }
}
