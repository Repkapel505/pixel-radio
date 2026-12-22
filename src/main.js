// Главный процесс: окно, мост к музыке и слежка за обоями.
const { app, BrowserWindow, Menu, Tray, clipboard, dialog, globalShortcut, ipcMain, screen, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const items = require('./items.json');
const { createJournal } = require('./journal');
const { LANGUAGES, pickLanguage } = require('./lang');
const { createMedia } = require('./media');
const { createOnlyOne } = require('./only-one');
const { createProgress } = require('./progress');
const { createSleep } = require('./sleep');
const { MODELS, clean } = require('./settings');
const { createWallpaper } = require('./wallpaper');

// Те же размеры записаны в VIEWS (ui/scene.js)
const SIZES = { full: { width: 360, height: 544 }, mini: { width: 208, height: 268 } };
const MARGIN = 16;

const MAC = process.platform === 'darwin';
const asset = (name) => path.join(__dirname, '..', 'assets', name);

let win;
let tray; // держим снаружи функций, иначе сборщик мусора уберёт значок
let mini = false;
let busyKeys = [];
let settings;
let settingsWin;
let language; // 'ru' или 'en'
const t = (key) => LANGUAGES[language][key];
const systemLanguages = () => app.getPreferredSystemLanguages();
const state = { sessions: [], wallpaper: null, covers: {} }; // последнее известное: отдаём окну при загрузке

const send = (channel, data) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
};

const statePath = () => path.join(app.getPath('userData'), 'window.json');

const saveWindow = () => {
  const { x, y } = win.getBounds();
  fs.writeFileSync(statePath(), JSON.stringify({ x, y, mini }));
};

// Вернуть радио туда, где его оставили, если этот монитор ещё подключён
function startBounds() {
  try {
    const saved = JSON.parse(fs.readFileSync(statePath(), 'utf8'));
    mini = saved.mini === true;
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

const onlyOne = createOnlyOne((id) => media.send('pause', id));
const media = createMedia({
  onSessions(sessions) {
    state.sessions = sessions;
    send('sessions', sessions);
    onlyOne(sessions, settings.onlyOne);
    updateTray();
  },
  onCover(id, image) {
    state.covers[id] = image;
    send('cover', { id, image });
  },
  onEngine: (runs) => wallpaper.engine(runs),
});

const wallpaper = createWallpaper(() => settings, (next) => {
  state.wallpaper = next;
  send('wallpaper', next);
  settingsWin?.webContents.send('wallpaper', next);
  if (next) reward(progress.seeWallpaper(next.key));
});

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
  progress = createProgress(items, loadData('progress.json'), () => settings.night);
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

// ---------- Настройки ----------
const viewSettings = () => ({
  settings,
  language,
  texts: LANGUAGES[language],
  models: MODELS,
  busyKeys,
  platform: process.platform,
  engineFolder: wallpaper.folder(),
  wallpaper: state.wallpaper,
  packaged: app.isPackaged,
  login: app.isPackaged && app.getLoginItemSettings().openAtLogin,
});

function changeSettings({ login, ...patch } = {}) {
  if (typeof login === 'boolean' && app.isPackaged) app.setLoginItemSettings({ openAtLogin: login });
  const old = settings;
  settings = clean({ ...settings, ...patch });
  saveData('settings.json', settings);
  if (JSON.stringify(old.hotkeys) !== JSON.stringify(settings.hotkeys)) busyKeys = registerHotkeys();
  if (old.alwaysOnTop !== settings.alwaysOnTop) win.setAlwaysOnTop(settings.alwaysOnTop);
  if (old.model !== settings.model) drawMenu();
  if (old.language !== settings.language) changeLanguage();
  wallpaper.update();
  onlyOne(state.sessions, settings.onlyOne);
  send('settings', settings);
  settingsWin?.webContents.send('settings', settings);
}

// Проще загрузить окна заново, чем переписывать каждую надпись: всё состояние хранится здесь
function changeLanguage() {
  const next = pickLanguage(settings.language, systemLanguages());
  if (next === language) return;
  language = next;
  drawMenu();
  updateTray();
  setImmediate(() => { // сначала уйдёт ответ окну настроек
    win.reload();
    settingsWin?.reload();
  });
}

function openSettings() {
  if (settingsWin) {
    settingsWin.show();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 440,
    height: 720,
    minWidth: 380,
    minHeight: 320,
    title: t('settingsTitle'),
    icon: asset('icon.ico'),
    backgroundColor: '#18201f',
    autoHideMenuBar: true,
    alwaysOnTop: settings.alwaysOnTop, // иначе спрячется под радио
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  settingsWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  settingsWin.on('closed', () => {
    settingsWin = null;
    busyKeys = registerHotkeys(); // окно могли закрыть, пока оно ждало нажатие
  });
  settingsWin.loadFile(path.join(__dirname, 'ui', 'settings.html'));
}

// ---------- Таймер сна ----------
const setVolume = (level, id) => media.send(`volume:${Number(level).toFixed(2)}`, id);
const sleep = createSleep({
  playing: () => state.sessions.find((s) => s.playing) ?? null,
  volume: setVolume,
  pause: (id) => media.send('pause', id),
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
  globalShortcut.unregisterAll();
  const busy = [];
  for (const [action, keys] of Object.entries(settings.hotkeys)) {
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
    try { ok = globalShortcut.register(keys, run); } catch { /* такое сочетание система не понимает */ }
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
  tray = new Tray(asset(MAC ? 'tray.png' : 'icon.ico'));
  tray.on('click', toggleRadio);
  drawMenu();
  updateTray();
}

function drawMenu() {
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: t('trayShow'), click: showRadio },
    { label: t('trayHide'), click: () => win.hide() },
    {
      label: t('model'),
      submenu: MODELS.map((id) => ({
        label: t(`model.${id}`),
        type: 'radio',
        checked: id === settings.model,
        click: () => changeSettings({ model: id }),
      })),
    },
    { label: t('settings'), click: openSettings },
    { type: 'separator' },
    { label: t('quit'), click: () => app.quit() },
  ]));
}

// Подсказка при наведении: что сейчас играет
function updateTray() {
  const track = state.sessions.find((s) => s.playing);
  const text = track ? [track.title, track.artist].filter(Boolean).join(' · ') : t('traySilent');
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
    hasShadow: false,
    alwaysOnTop: settings.alwaysOnTop,
    title: 'Pixel Radio',
    icon: asset('icon.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.on('closed', () => settingsWin?.close()); // радио закрыли: настройкам жить незачем
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('moved', saveWindow);
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
}

ipcMain.handle('init', () => ({
  ...state,
  settings,
  language,
  texts: LANGUAGES[language],
  platform: process.platform,
  items,
  progress: progress.view(),
  busyKeys,
  sleep: sleep.minutesLeft(),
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
  if (known && ['toggle', 'next', 'prev'].includes(command)) media.send(command, id);
});
ipcMain.on('volume', (_event, level, id) => {
  const known = state.sessions.some((s) => s.id === id);
  if (!known || !(level >= 0 && level <= 1)) return;
  sleep.touched();
  setVolume(level, id);
});
ipcMain.on('open', (_event, source) => {
  const links = { spotify: 'spotify:', browser: MAC ? 'music://' : 'https://soundcloud.com/discover' };
  if (links[source]) shell.openExternal(links[source]);
});
// Над пустотой клики проваливаются в окно под радио
ipcMain.on('click-through', (_event, on) => win.setIgnoreMouseEvents(on === true, { forward: true }));
ipcMain.handle('toggle-pin', () => {
  changeSettings({ alwaysOnTop: !settings.alwaysOnTop });
  return settings.alwaysOnTop;
});
ipcMain.on('open-settings', openSettings);
ipcMain.handle('settings', viewSettings);
ipcMain.handle('change-settings', (_event, patch) => {
  changeSettings(patch);
  return viewSettings();
});
ipcMain.handle('pause-hotkeys', (_event, paused) => {
  if (paused) globalShortcut.unregisterAll();
  else busyKeys = registerHotkeys();
  return viewSettings();
});
ipcMain.handle('pick-folder', async () => {
  const { filePaths: [folder] } = await dialog.showOpenDialog(settingsWin, {
    title: t('pickTitle'),
    defaultPath: wallpaper.folder() ?? undefined,
    properties: ['openDirectory'],
  });
  if (folder) {
    if (fs.existsSync(path.join(folder, 'config.json'))) changeSettings({ wallpaperEnginePath: folder });
    else dialog.showMessageBox(settingsWin, { message: t('pickWrong'), detail: t('pickWrongDetail') });
  }
  return viewSettings();
});
ipcMain.on('hide', () => win.hide());
ipcMain.on('quit', () => app.quit());

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showRadio); // повторный клик по ярлыку достаёт спрятанное радио
  app.on('before-quit', () => { saveProgress(); sleep.stop(); media.stop(); });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => app.quit());
  if (MAC) app.dock?.hide(); // живём у часов, а не в доке
  app.whenReady().then(() => {
    // Отдаём окну звук колонок. Вместо экрана подсовываем картинку самого радио: экран нам не нужен
    session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
      callback(request.frame ? { video: request.frame, audio: 'loopback' } : null);
    });
    settings = clean(loadData('settings.json'));
    language = pickLanguage(settings.language, systemLanguages());
    loadProgress();
    busyKeys = registerHotkeys();
    createWindow();
    createTray();
    startCounting();
    startSleepClock();
    media.start();
    wallpaper.start();
  });
}
