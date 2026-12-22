// Узкий мостик: окно видит только эти функции, а не весь Node.js.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('radio', {
  init: () => ipcRenderer.invoke('init'),
  onSessions: (fn) => ipcRenderer.on('sessions', (_event, data) => fn(data)),
  onWallpaper: (fn) => ipcRenderer.on('wallpaper', (_event, data) => fn(data)),
  onCover: (fn) => ipcRenderer.on('cover', (_event, data) => fn(data)),
  onProgress: (fn) => ipcRenderer.on('progress', (_event, data) => fn(data)),
  onHotkey: (fn) => ipcRenderer.on('hotkey', (_event, action) => fn(action)),
  onSleep: (fn) => ipcRenderer.on('sleep', (_event, minutes) => fn(minutes)),
  onModel: (fn) => ipcRenderer.on('model', (_event, model) => fn(model)),
  sleep: (minutes) => ipcRenderer.send('sleep', minutes),
  journal: () => ipcRenderer.invoke('journal'),
  copy: (text) => ipcRenderer.send('copy', text),
  signal: () => ipcRenderer.send('signal'),
  wear: (id) => ipcRenderer.send('wear', id),
  command: (command, id) => ipcRenderer.send('command', command, id),
  volume: (level, id) => ipcRenderer.send('volume', level, id),
  open: (source) => ipcRenderer.send('open', source),
  clickThrough: (on) => ipcRenderer.send('click-through', on),
  setMini: (on) => ipcRenderer.invoke('set-mini', on),
  togglePin: () => ipcRenderer.invoke('toggle-pin'),
  hide: () => ipcRenderer.send('hide'),
  quit: () => ipcRenderer.send('quit'),
});
