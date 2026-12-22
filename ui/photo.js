// Фото на память: радио на фоне обоев, под ним трек, обложка и надетые предметы. Всё крупным пикселем, 3×3.
import { drawIcon } from './icons.js';

const SIZE = 960;
const STAGE = 720;
const EDGE = 6;
const COVER = 168;
export const FRAME = { width: SIZE / 3, height: STAGE / 3 }; // 320×240, как у приставки

// Обрезать картинку по центру под нужные размеры
function drawCropped(ctx, image, x, y, width, height) {
  const scale = Math.min(image.width / width, image.height / height);
  const [w, h] = [width * scale, height * scale];
  ctx.drawImage(image, (image.width - w) / 2, (image.height - h) / 2, w, h, x, y, width, height);
}

// Сначала сжать, потом растянуть без сглаживания: получается крупный пиксель
function drawPixelated(ctx, image, x, y, width, height, pixel) {
  const small = new OffscreenCanvas(width / pixel, height / pixel);
  drawCropped(small.getContext('2d'), image, 0, 0, small.width, small.height);
  ctx.drawImage(small, x, y, width, height);
}

function shorten(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  const letters = [...text];
  while (letters.length && ctx.measureText(`${letters.join('').trimEnd()}…`).width > width) letters.pop();
  return `${letters.join('').trimEnd()}…`;
}

// frame: снимок сцены размером FRAME. colors: цвета окна из palette.css
export function drawPhoto({ frame, image, cover, colors, dark, title, artist, icons }) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = colors['--deep'];
  ctx.fillRect(0, 0, SIZE, STAGE);
  if (image) {
    ctx.globalAlpha = dark ? 0.2 : 0.4;
    drawPixelated(ctx, image, 0, 0, SIZE, STAGE, 12);
    ctx.globalAlpha = 1;
  }
  ctx.drawImage(frame, 0, 0, SIZE, STAGE);

  // Панель под радио с такой же рамкой, как у окна
  ctx.fillStyle = colors['--dark-edge'];
  ctx.fillRect(0, STAGE, SIZE, SIZE - STAGE);
  ctx.fillStyle = colors['--light-edge'];
  ctx.fillRect(0, STAGE + EDGE, SIZE - EDGE, SIZE - STAGE - EDGE * 2);
  ctx.fillStyle = colors['--panel'];
  ctx.fillRect(EDGE, STAGE + EDGE * 2, SIZE - EDGE * 2, SIZE - STAGE - EDGE * 3);

  const top = STAGE + 39;
  let left = 36;
  if (cover) {
    ctx.fillStyle = colors['--dark-edge'];
    ctx.fillRect(left - EDGE, top - EDGE, COVER + EDGE * 2, COVER + EDGE * 2);
    drawPixelated(ctx, cover, left, top, COVER, COVER, 3);
    left += COVER + 36;
  }
  const width = SIZE - left - 36;
  ctx.textBaseline = 'top';
  ctx.font = "60px 'Tiny5', sans-serif";
  ctx.fillStyle = colors['--ink'];
  ctx.fillText(shorten(ctx, title, width), left, top - 6);
  ctx.font = "30px 'Tiny5', sans-serif";
  ctx.fillStyle = colors['--accent'];
  ctx.fillText(shorten(ctx, artist, width), left, top + 63);

  const icon = new OffscreenCanvas(9, 9);
  const side = icons.length > 8 ? 27 : 45; // много вещей: рисуем мельче и в два ряда, чтобы не наехать на подпись
  icons.forEach((map, i) => {
    const small = icon.getContext('2d');
    small.clearRect(0, 0, 9, 9);
    drawIcon(small, map);
    ctx.drawImage(icon, left + (i % 9) * side * 1.2, top + COVER - side - Math.floor(i / 9) * side * 1.2, side, side);
  });
  ctx.fillStyle = colors['--dim'];
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('PS1 Style Radio', SIZE - 36, top + COVER);
  return canvas.toDataURL('image/png');
}
