// Рисует пиксельные иконки предметов из карт в items.json.
const COLORS = { Y: '#ffd84a', W: '#f4f4ec', R: '#e0452f', O: '#ff9a3c', G: '#7ddc5a', D: '#1a2022', M: '#9fb0b3', C: '#6fd6e8' };

// flat: один цвет на всю иконку, так выглядит закрытый предмет
export function drawIcon(ctx, icon, left = 0, top = 0, flat = null) {
  icon.forEach((row, y) => [...row].forEach((letter, x) => {
    if (letter === '.') return;
    ctx.fillStyle = flat ?? COLORS[letter];
    ctx.fillRect(left + x, top + y, 1, 1);
  }));
}

// Наклейка = иконка с тёмной каймой, холст 11×11
export function drawSticker(ctx, icon) {
  ctx.clearRect(0, 0, 11, 11);
  for (const [x, y] of [[0, 1], [2, 1], [1, 0], [1, 2]]) drawIcon(ctx, icon, x, y, COLORS.D);
  drawIcon(ctx, icon, 1, 1);
}
