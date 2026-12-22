// Мостик между окном и программой на Rust. Окно умеет просить только то, что перечислено здесь и в src-tauri/src/commands.rs
const { core: { invoke }, event: { listen } } = window.__TAURI__;

const EVENTS = ['sessions', 'wallpaper', 'cover', 'progress', 'hotkey', 'sleep', 'settings', 'levels', 'visible', 'update'];
const handlers = {};
const early = []; // события, которые пришли раньше, чем окно успело подписаться
const ready = Promise.all(EVENTS.map((name) => listen(name, ({ payload }) => {
  if (handlers[name]) handlers[name](payload);
  else if (name !== 'levels') early.push([name, payload]);
})));

const on = (name) => (fn) => {
  handlers[name] = fn;
  const waiting = early.filter(([event]) => event === name);
  for (const item of waiting) early.splice(early.indexOf(item), 1);
  for (const [, payload] of waiting) fn(payload);
};

window.radio = {
  init: () => ready.then(() => invoke('init')),
  onSessions: on('sessions'),
  onWallpaper: on('wallpaper'),
  onCover: on('cover'),
  onProgress: on('progress'),
  onHotkey: on('hotkey'),
  onSleep: on('sleep'),
  onSettings: on('settings'),
  onLevels: on('levels'),
  onVisible: on('visible'),
  onUpdate: on('update'),
  openSettings: () => invoke('open_settings'),
  settings: () => ready.then(() => invoke('settings')),
  changeSettings: (patch) => invoke('change_settings', { patch }),
  pauseHotkeys: (paused) => invoke('pause_hotkeys', { paused }),
  pickFolder: () => invoke('pick_folder'),
  sleep: (minutes) => invoke('sleep', { minutes }),
  journal: () => invoke('journal'),
  copy: (text) => invoke('copy', { text }),
  photo: (data) => invoke('photo', { data }),
  act: (what) => invoke('act', { what }),
  signal: () => invoke('signal'),
  wear: (id) => invoke('wear', { id }),
  command: (name, id) => invoke('command', { name, id }),
  volume: (level, id) => invoke('volume', { level, id }),
  open: (source) => invoke('open', { source }),
  hold: (on) => invoke('hold', { on }),
  setMini: (on) => invoke('set_mini', { on }),
  togglePin: () => invoke('toggle_pin'),
  hide: () => invoke('hide'),
  quit: () => invoke('quit'),
};

// Это программа, а не страница: меню браузера по правой кнопке ни к чему
addEventListener('contextmenu', (event) => event.preventDefault());
