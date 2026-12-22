// Снимает гифки для README: npm run gif (английская) и npm run gif -- ru
// Обои, обложки, треки и звук здесь придуманы, поэтому в кадр не попадает ничего чужого и личного.
const { app, nativeImage, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { GIFEncoder, quantize, applyPalette } = require('gifenc');

const [language = 'en', dir] = process.argv.slice(2);
const OUT = path.join(__dirname, '..', 'assets', language === 'ru' ? 'radio.ru.gif' : 'radio.gif');
const [W, H] = [640, 576];
const SPOT = { x: 256, y: 16 }; // где на обоях стоит радио
const FPS = 12;
const SECONDS = 3.5;

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const wave = (x, seed) => Math.sin(x * 0.031 + seed) * 0.5 + Math.sin(x * 0.083 + seed * 2.7) * 0.3 + Math.sin(x * 0.21 + seed * 5.1) * 0.2;

// Пиксельный пейзаж: небо полосами, светило и три гряды холмов
function landscape({ top, bottom, orb, hills, seed, trees }) {
  const data = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const px = Math.floor(x / 4);
    const py = Math.floor(y / 4);
    let color = mix(top, bottom, Math.min(1, Math.floor(py / 9) / 11));
    const far = Math.hypot(px - 34, py - 52);
    if (far < 20) color = orb;
    else if (far < 25) color = mix(color, orb, 0.35);
    hills.forEach((hill, i) => {
      const spike = trees ? Math.abs((px * (3 - i) + i * 5) % 14 - 7) * 1.6 : 0;
      if (py > 82 + i * 17 + wave(px * (2 + i), seed + i) * 9 + spike) color = hill;
    });
    data.set([color[2], color[1], color[0], 255], (y * W + x) * 4);
  }
  return data;
}

const say = (ru, en) => {
  const [title, artist, track] = language === 'ru' ? ru : en;
  return { title, artist, track };
};

const SCENES = [
  { model: 'boombox', ...say(['Закат', 'Кассетный Кот', 'Последний трамвай'], ['Sunset', 'Cassette Cat', 'The Last Tram']), seed: 1,
    top: [58, 28, 84], bottom: [244, 128, 84], orb: [255, 214, 120], hills: [[140, 62, 98], [88, 38, 80], [42, 20, 50]] },
  { model: 'tube', ...say(['Туманный лес', 'Лампа и Провод', 'Тёплый шум'], ['Misty Forest', 'Lamp & Wire', 'Warm Noise']), seed: 4, trees: true,
    top: [30, 62, 58], bottom: [156, 190, 142], orb: [232, 236, 190], hills: [[86, 130, 98], [44, 84, 66], [18, 42, 36]] },
  { model: 'walkie', ...say(['Полярная ночь', 'Станция 17', 'Приём, как слышно'], ['Polar Night', 'Station 17', 'Do You Copy']), seed: 7,
    top: [10, 16, 44], bottom: [54, 112, 160], orb: [226, 240, 255], hills: [[92, 140, 176], [48, 82, 124], [16, 28, 56]] },
].map((scene, i) => {
  const pixels = landscape(scene);
  const image = nativeImage.createFromBitmap(pixels, { width: W, height: H });
  const cover = image.crop({ x: 40, y: 110, width: 200, height: 200 }).resize({ width: 64 });
  return { ...scene, pixels, wallpaper: { key: `gif-${i}`, title: scene.title, image: image.toDataURL() }, cover: cover.toDataURL() };
});

const profile = fs.mkdtempSync(path.join(app.getPath('temp'), 'pixel-radio-gif-'));
const setup = { language, sensitivity: 2, noteEverySeconds: [1, 2.2], calm: true, night: null, model: SCENES[0].model, hotkeys: { toggle: '', next: '', prev: '', louder: '', quieter: '', show: '' } };
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify(setup));
fs.writeFileSync(path.join(profile, 'window.json'), JSON.stringify({ x: 40, y: 40, mini: false }));
app.setPath('userData', profile);
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.whenReady().then(() => session.defaultSession.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'gif-sound.js') }));

// Настоящие музыка и обои не нужны: подсовываем главному процессу свои
const fake = (name, exports) => {
  const id = require.resolve(`../src/${name}`);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};
let play;
let hang;
fake('media.js', { createMedia: ({ onSessions, onCover }) => {
  play = ({ artist, track, cover }) => {
    onSessions([{ id: 'Spotify.exe', title: track, artist, playing: true, position: 62, duration: 190, volume: 0.7, updated: Date.now() }]);
    onCover('Spotify.exe', cover);
  };
  return { start: () => play(SCENES[0]), send() {}, stop() {} };
} });
fake('wallpaper.js', { createWallpaper: (_settings, onChange) => {
  hang = (scene) => onChange(scene.wallpaper);
  return { start: () => hang(SCENES[0]), engine() {}, update() {}, folder: () => null };
} });

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// Кладёт снимок радио поверх обоев. На выходе RGBA
function compose(scene, shot) {
  const { width, height } = shot.getSize();
  const radio = shot.toBitmap(); // BGRA, цвет уже умножен на прозрачность
  const frame = Buffer.from(scene.pixels);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const from = (y * width + x) * 4;
    const to = ((y + SPOT.y) * W + x + SPOT.x) * 4;
    const keep = 1 - radio[from + 3] / 255;
    for (let c = 0; c < 3; c++) frame[to + c] = Math.min(255, radio[from + c] + frame[to + c] * keep);
  }
  for (let i = 0; i < frame.length; i += 4) [frame[i], frame[i + 2]] = [frame[i + 2], frame[i]];
  return frame;
}

app.on('browser-window-created', (_event, win) => win.webContents.on('did-finish-load', async () => {
  const gif = GIFEncoder();
  await pause(2500);
  for (const [i, scene] of SCENES.entries()) {
    if (i) {
      hang(scene);
      play(scene);
      await win.webContents.executeJavaScript(`radio.changeSettings({ model: '${scene.model}' })`);
      await pause(4500); // надпись про новые обои успевает смениться названием трека
    }
    const shots = [];
    for (let n = 0; n < SECONDS * FPS; n++) {
      const begin = Date.now();
      shots.push(await win.webContents.capturePage());
      await pause(Math.max(0, 1000 / FPS - (Date.now() - begin)));
    }
    const frames = shots.map((shot) => compose(scene, shot));
    // Одна палитра на сцену, последний цвет прозрачный: в кадр пишем только то, что изменилось
    const palette = quantize(Buffer.concat([frames[0], frames[frames.length >> 1]]), 127);
    const clear = palette.length;
    palette.push([0, 0, 0]);
    let before;
    for (const [n, frame] of frames.entries()) {
      const index = applyPalette(frame, palette.slice(0, clear));
      const changed = before ? index.map((color, p) => (color === before[p] ? clear : color)) : index;
      gif.writeFrame(changed, W, H, { palette, transparent: n > 0, transparentIndex: clear, delay: 1000 / FPS, dispose: 1 });
      before = index;
    }
    if (dir) fs.writeFileSync(path.join(dir, `gif-${i}.png`), nativeImage.createFromBitmap(swap(frames[20]), { width: W, height: H }).toPNG());
  }
  gif.finish();
  fs.writeFileSync(OUT, gif.bytes());
  console.log(`${OUT}: ${(gif.bytes().length / 1e6).toFixed(1)} МБ`);
  app.quit();
}));

function swap(rgba) {
  const bgra = Buffer.from(rgba);
  for (let i = 0; i < bgra.length; i += 4) [bgra[i], bgra[i + 2]] = [bgra[i + 2], bgra[i]];
  return bgra;
}

require('../src/main.js');
