// Превращает превью обоев в цвета радио.
import { Color } from './vendor/three.module.js';

const SIZE = 48;
const BINS = 24;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
// Запятые обязательны: Three.js не понимает новую запись hsl() через пробелы
const hsl = (h, s, l) => `hsl(${Math.round(h * 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;

export async function loadImage(src) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

export function makePalette(image) {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, SIZE, SIZE);
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);

  // Круг оттенков режем на секторы: побеждает тот, где больше сочных пикселей
  const bins = Array.from({ length: BINS }, () => ({ weight: 0, x: 0, y: 0 }));
  const color = new Color();
  const px = {};
  let brightness = 0;
  let chromaSum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
    const max = Math.max(r, g, b);
    const chroma = max - Math.min(r, g, b);
    brightness += (r + g + b) / 3;
    chromaSum += chroma;
    if (chroma < 0.03) continue;
    color.setRGB(r, g, b).getHSL(px);
    const bin = bins[Math.floor(px.h * BINS) % BINS];
    bin.weight += chroma;
    bin.x += Math.cos(px.h * Math.PI * 2) * chroma;
    bin.y += Math.sin(px.h * Math.PI * 2) * chroma;
  }
  const count = SIZE * SIZE;
  brightness /= count;
  const vivid = clamp((chromaSum / count) * 3.5, 0, 1);

  const hueOf = (bin) => (Math.atan2(bin.y, bin.x) / (Math.PI * 2) + 1) % 1;
  const sorted = bins.filter((b) => b.weight > 0).sort((a, b) => b.weight - a.weight);
  const main = sorted[0] ? hueOf(sorted[0]) : 0.45;
  const distance = (h) => Math.min(Math.abs(h - main), 1 - Math.abs(h - main));
  const other = sorted.find((b) => b.weight > sorted[0].weight * 0.12 && distance(hueOf(b)) > 0.12);
  const second = other ? hueOf(other) : main;

  // Кислотные обои: плеер. Сочные: бумбокс. Тёмные и блёклые: рация. Тёмные с цветом: телевизор. Спокойные: ламповый приёмник
  const mood = vivid >= 0.75 ? 'player' : vivid >= 0.4 ? 'boombox' : brightness >= 0.35 ? 'tube' : vivid < 0.25 ? 'walkie' : 'tv';

  return {
    mood,
    body: hsl(main, 0.12 + vivid * 0.5, clamp(0.3 + brightness * 0.35, 0.3, 0.55)),
    bodyDark: hsl(main, 0.12 + vivid * 0.4, 0.15),
    accent: hsl(second, 0.45 + vivid * 0.45, 0.62),
    metal: hsl(main, 0.08, 0.66),
    ink: hsl(main, 0.15, 0.9),
    wear: clamp(1 - brightness * 1.6, 0.15, 1), // мрачные обои: радио потёртое, светлые: почти новое
    css: {
      '--ink': hsl(main, 0.15, 0.9),
      '--dim': hsl(main, 0.12, 0.64),
      '--accent': hsl(second, 0.45 + vivid * 0.45, 0.68),
      '--panel': hsl(main, 0.1 + vivid * 0.3, 0.13),
      '--deep': hsl(main, 0.1 + vivid * 0.3, 0.06),
      '--light-edge': hsl(main, 0.08 + vivid * 0.25, 0.38),
      '--dark-edge': hsl(main, 0.2, 0.03),
    },
  };
}
