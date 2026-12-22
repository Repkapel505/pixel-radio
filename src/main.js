// Главный процесс: окно, мост к музыке и слежка за обоями.
const { app, BrowserWindow, Menu, Tray, clipboard, globalShortcut, ipcMain, screen, session, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const items = require('./items.json');
const { createJournal } = require('./journal');
const { createProgress } = require('./progress');
const { createSleep } = require('./sleep');
const { watchWallpaper } = require('./wallpaper');

// Те же размеры записаны в VIEWS (ui/scene.js)
const SIZES = { full: { width: 360, height: 544 }, mini: { width: 208, height: 268 } };
const MARGIN = 16;

const config = {
  sensitivity: 1.5,
  noteEverySeconds: [1.5, 5],
  hiss: 0.02,
  night: [0, 6],
  signalOnceIn: 100,
  hotkeys: {},
  alwaysOnTop: true,
  wallpaperEnginePath: null,
  ...JSON.parse(fs.readFileSync(process.env.PIXEL_RADIO_CONFIG ?? path.join(__dirname, '..', 'config.json'), 'utf8')),
};

const ICON = path.join(__dirname, '..', 'assets', 'icon.ico');

let win;
let tray; // держим снаружи функций, иначе сборщик мусора уберёт значок
let media;
let quitting = false;
let mini = false;
let busyKeys = [];
const MODELS = { auto: 'Под обои', boombox: 'Бумбокс', tube: 'Ламповый приёмник', walkie: 'Рация' };
let model = 'auto';
const state = { sessions: [], wallpaper: null, covers: {} }; // последнее известное: отдаём окну при загрузке

const send = (channel, data) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
};

const statePath = () => path.join(app.getPath('userData'), 'window.json');

const saveWindow = () => {
  const { x, y } = win.getBounds();
  fs.writeFileSync(statePath(), JSON.stringify({ x, y, mini, model }));
};

// Вернуть радио туда, где его оставили, если этот монитор ещё подключён
function startBounds() {
  try {
    const saved = JSON.parse(fs.readFileSync(statePath(), 'utf8'));
    mini = saved.mini === true;
    if (MODELS[saved.model]) model = saved.model;
    const { x, y } = saved;
    const { width, height } = SIZES[mini ? 'mini' : 'full'];
    const visible = screen.getAllDisplays().some(({ workArea: a }) =>
      x + width / 2 > a.x && x + width / 2 < a.x + a.width && y + height / 2 > a.y && y + height / 2 < a.y + a.height);
    if (visible) return { x, y, width, height };
  } catch {}
  const size = SIZES[mini ? 'mini' : 'full'];
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  return { x: x + width - size.width - MARGIN, y: y + height - size.height - MARGIN, ...size };
}

// Меняем размер от того угла, который ближе к краю экрана: радио не уползает из своего места
function setMini(on) {
  if (on === mini) return;
  const old = win.getBounds();
  const { workArea: a } = screen.getDisplayMatching(old);
  mini = on;
  const { width, height } = SIZES[mini ? 'mini' : 'full'];
  const right = old.x + old.width / 2 > a.x + a.width / 2;
  const bottom = old.y + old.height / 2 > a.y + a.height / 2;
  const x = right ? old.x + old.width - width : old.x;
  const y = bottom ? old.y + old.height - height : old.y;
  win.setBounds({
    x: Math.min(Math.max(x, a.x), a.x + a.width - width),
    y: Math.min(Math.max(y, a.y), a.y + a.height - height),
    width,
    height,
  });
  saveWindow();
}

// Тип картинки узнаём по первым байтам: Windows его не всегда сообщает
const IMAGE_TYPES = { iVBOR: 'png', '/9j/': 'jpeg', UklGR: 'webp', R0lGO: 'gif', Qk: 'bmp' };
function setCover({ id, image }) {
  const start = Object.keys(IMAGE_TYPES).find((bytes) => image.startsWith(bytes));
  state.covers[id] = start ? `data:image/${IMAGE_TYPES[start]};base64,${image}` : null;
  send('cover', { id, image: state.covers[id] });
}

function startMedia() {
  media = spawn('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'media.ps1')],
    { windowsHide: true });
  media.stdin.on('error', () => {});
  media.stdout.setEncoding('utf8');
  let buffer = '';
  media.stdout.on('data', (chunk) => {
    const lines = (buffer + chunk).split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const message = JSON.parse(line);
      if (message.cover) {
        setCover(message.cover);
        continue;
      }
      state.sessions = message;
      send('sessions', state.sessions);
      updateTray();
    }
  });
  media.stderr.on('data', (text) => console.warn('media.ps1:', String(text)));
  media.on('exit', () => {
    if (quitting) return;
    state.sessions = [];
    send('sessions', state.sessions);
    updateTray();
    setTimeout(startMedia, 3000);
  });
}

// ---------- Инвентарь ----------
const TICK_MS = 5000;
let progress;
let journal;
const dataPath = (name) => path.join(app.getPath('userData'), name);

// Сначала пишем рядом, потом подменяем: если свет моргнёт посреди записи, файл уцелеет
function saveData(name, data) {
  fs.writeFileSync(`${dataPath(name)}.tmp`, JSON.stringify(data));
  fs.renameSync(`${dataPath(name)}.tmp`, dataPath(name));
}

function loadData(name) {
  try {
    return JSON.parse(fs.readFileSync(dataPath(name), 'utf8'));
  } catch (error) {
    // Файл испорчен: откладываем копию, а не затираем
    if (error.code !== 'ENOENT') fs.copyFileSync(dataPath(name), `${dataPath(name)}.broken`);
    return undefined;
  }
}

function saveProgress() {
  if (progress) saveData('progress.json', progress.data);
}

function loadProgress() {
  progress = createProgress(items, loadData('progress.json'), config.night);
  journal = createJournal(loadData('journal.json'));
}

function reward(fresh) {
  if (fresh.length) saveProgress();
  send('progress', { ...progress.view(), fresh });
}

function startCounting() {
  let previous = Date.now();
  let ticks = 0;
  setInterval(() => {
    const now = Date.now();
    const track = state.sessions.find((s) => s.playing);
    if (track) {
      const before = progress.data.tracks;
      reward(progress.listen(`${track.title}|${track.artist}`, (now - previous) / 1000));
      if (progress.data.tracks > before) {
        journal.add(track);
        saveData('journal.json', journal.entries);
      }
    }
    previous = now;
    if (++ticks % 12 === 0) saveProgress();
  }, TICK_MS);
}

// ---------- Таймер сна ----------
const setVolume = (level, id) => media.stdin.write(`volume:${Number(level).toFixed(2)} ${id}\n`);
const sleep = createSleep({
  playing: () => state.sessions.find((s) => s.playing) ?? null,
  volume: setVolume,
  pause: (id) => media.stdin.write(`pause ${id}\n`),
});
let sleepShown = 0;

function showSleep() {
  const minutes = sleep.minutesLeft();
  if (minutes === sleepShown) return;
  sleepShown = minutes;
  send('sleep', minutes);
}

function startSleepClock() {
  setInterval(() => { sleep.tick(); showSleep(); }, 1000);
}

// ---------- Горячие клавиши ----------
// Возвращает сочетания, которые уже заняла другая программа
function registerHotkeys() {
  const busy = [];
  for (const [action, keys] of Object.entries(config.hotkeys ?? {})) {
    if (!keys) continue;
    let last = 0;
    const run = () => {
      // Громкость при удержании едет дальше, остальное срабатывает один раз
      const held = Date.now() - last < 400;
      last = Date.now();
      if (held && !['louder', 'quieter'].includes(action)) return;
      if (action === 'show') toggleRadio();
      else send('hotkey', action);
    };
    let ok = false;
    try { ok = globalShortcut.register(keys, run); } catch { /* опечатка в config.json */ }
    if (!ok) busy.push(keys);
  }
  if (busy.length) console.warn('Клавиши не подключились:', busy.join(', '));
  return busy;
}

// ---------- Значок возле часов ----------
const toggleRadio = () => (win.isVisible() ? win.hide() : showRadio());

function showRadio() {
  win.show();
  win.focus();
}

function createTray() {
  tray = new Tray(ICON);
  tray.on('click', toggleRadio);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Показать радио', click: showRadio },
    { label: 'Спрятать', click: () => win.hide() },
    {
      label: 'Модель',
      submenu: Object.entries(MODELS).map(([id, label]) => ({
        label,
        type: 'radio',
        checked: id === model,
        click: () => { model = id; saveWindow(); send('model', id); },
      })),
    },
    { type: 'separator' },
    { label: 'Закрыть совсем', click: () => app.quit() },
  ]));
  updateTray();
}

// Подсказка при наведении: что сейчас играет
function updateTray() {
  const track = state.sessions.find((s) => s.playing);
  const text = track ? [track.title, track.artist].filter(Boolean).join(' · ') : 'Pixel Radio: тишина в эфире';
  tray?.setToolTip(text.slice(0, 120));
}

function createWindow() {
  win = new BrowserWindow({
    ...startBounds(),
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: config.alwaysOnTop,
    title: 'Pixel Radio',
    icon: ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('moved', saveWindow);
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
}

ipcMain.handle('init', () => ({
  ...state,
  noteEverySeconds: config.noteEverySeconds,
  sensitivity: Math.min(4, Math.max(0.3, Number(config.sensitivity) || 1.5)),
  hiss: Math.min(0.2, Math.max(0, Number(config.hiss) || 0)),
  night: config.night,
  items,
  progress: progress.view(),
  busyKeys,
  signalOnceIn: Math.max(0, Number(config.signalOnceIn) || 0),
  sleep: sleep.minutesLeft(),
  model,
  pinned: win.isAlwaysOnTop(),
  mini,
}));
ipcMain.on('sleep', (_event, minutes) => {
  if (!(minutes >= 0 && minutes <= 600)) return;
  sleep.set(minutes);
  showSleep();
});
ipcMain.handle('journal', () => journal.view());
ipcMain.on('copy', (_event, text) => clipboard.writeText(String(text).slice(0, 500)));
ipcMain.on('signal', () => {
  reward(progress.catchSignal());
  saveProgress();
});
ipcMain.on('wear', (_event, id) => {
  progress.toggle(id);
  saveProgress();
  reward([]);
});
ipcMain.handle('set-mini', (_event, on) => setMini(on === true));
ipcMain.on('command', (_event, command, id) => {
  const known = state.sessions.some((s) => s.id === id);
  if (known && ['toggle', 'next', 'prev'].includes(command)) media.stdin.write(`${command} ${id}\n`);
});
ipcMain.on('volume', (_event, level, id) => {
  const known = state.sessions.some((s) => s.id === id);
  if (!known || !(level >= 0 && level <= 1)) return;
  sleep.touched();
  setVolume(level, id);
});
ipcMain.on('open', (_event, source) => {
  const links = { spotify: 'spotify:', browser: 'https://soundcloud.com/discover' };
  if (links[source]) shell.openExternal(links[source]);
});
// Над пустотой клики проваливаются в окно под радио
ipcMain.on('click-through', (_event, on) => win.setIgnoreMouseEvents(on === true, { forward: true }));
ipcMain.handle('toggle-pin', () => {
  win.setAlwaysOnTop(!win.isAlwaysOnTop());
  return win.isAlwaysOnTop();
});
ipcMain.on('hide', () => win.hide());
ipcMain.on('quit', () => app.quit());

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showRadio); // повторный клик по ярлыку достаёт спрятанное радио
  app.on('before-quit', () => { quitting = true; saveProgress(); sleep.stop(); media?.stdin.end(); });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    // Отдаём окну звук колонок. Вместо экрана подсовываем картинку самого радио: экран нам не нужен
    session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
      callback(request.frame ? { video: request.frame, audio: 'loopback' } : null);
    });
    loadProgress();
    busyKeys = registerHotkeys();
    createWindow();
    createTray();
    startCounting();
    startSleepClock();
    startMedia();
    watchWallpaper(process.env.PIXEL_RADIO_WE ?? config.wallpaperEnginePath, (wallpaper) => {
      state.wallpaper = wallpaper;
      send('wallpaper', wallpaper);
      if (wallpaper) reward(progress.seeWallpaper(wallpaper.title));
    });
  });
}
